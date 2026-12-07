use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_core::ports::{PtyEventSink, PtySessionHandle, PtyTransportPort};
use qterminal_core::terminal::SpawnCommandSpec;
use qterminal_protocol::{
    read_frame, write_frame, AppError, AppErrorCode, AppResult, HelperRequest, HelperResponse,
    HelperSpawnSpec, PtyStreamEvent, HELPER_PROTOCOL_VERSION,
};

use crate::terminal::win_pipe_security::{
    create_restricted_named_pipe, disconnect_pipe, generate_pipe_name, launch_elevated_helper,
    verify_pipe_client, wait_for_pipe_client, OverlappedPipeIo, OwnedHandle,
};

const HELPER_EXE_NAME: &str = "qterminal-elevated-helper.exe";
const CONNECT_TIMEOUT_MS: u32 = 30_000;
const SPAWN_TIMEOUT: Duration = Duration::from_secs(15);

pub type DisconnectCallback = Arc<dyn Fn(String, Vec<String>) + Send + Sync>;
type HelperLauncher = Arc<dyn Fn(&str, u32) -> AppResult<()> + Send + Sync>;
type SpawnReplySender = mpsc::Sender<AppResult<(u64, u32)>>;
type PendingSpawnsMap = Arc<Mutex<HashMap<u64, SpawnReplySender>>>;

struct HelperConnection {
    pipe: Arc<OwnedHandle>,
    writer: Mutex<OverlappedPipeIo>,
    pending_spawns: PendingSpawnsMap,
    sessions: Arc<Mutex<HashMap<u64, PtyEventSink>>>,
    next_request_id: AtomicU64,
}

impl HelperConnection {
    fn send_request(&self, req: &HelperRequest) -> AppResult<()> {
        let mut writer = self.writer.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail("Helper pipe writer lock poisoned")
        })?;
        write_frame(&mut *writer, req).map_err(|e| {
            AppError::new(
                AppErrorCode::ElevatedHelperUnavailable,
                "error.elevatedHelperUnavailable",
            )
            .with_detail(format!("Failed writing to elevated helper pipe: {e}"))
        })
    }
}

struct ElevatedPtySessionHandle {
    connection: Arc<HelperConnection>,
    remote_session_id: u64,
    pid: u32,
}

impl PtySessionHandle for ElevatedPtySessionHandle {
    fn pid(&self) -> u32 {
        self.pid
    }

    fn write(&self, data: &[u8]) -> AppResult<()> {
        self.connection.send_request(&HelperRequest::Write {
            session_id: self.remote_session_id,
            data_base64: BASE64.encode(data),
        })
    }

    fn resize(&self, cols: u16, rows: u16) -> AppResult<()> {
        self.connection.send_request(&HelperRequest::Resize {
            session_id: self.remote_session_id,
            cols,
            rows,
        })
    }

    fn kill(&self) -> AppResult<()> {
        if let Ok(mut guard) = self.connection.sessions.lock() {
            guard.remove(&self.remote_session_id);
        }
        self.connection.send_request(&HelperRequest::Kill {
            session_id: self.remote_session_id,
        })
    }
}

/// Manages the lazy-spawned `qterminal-elevated-helper.exe` process over an ACL-protected
/// local Named Pipe and multiplexes elevated ConPTY sessions over it.
pub struct ElevatedPipeTransport {
    connection: Arc<Mutex<Option<Arc<HelperConnection>>>>,
    launcher: HelperLauncher,
    expected_exe_name: Option<String>,
    require_elevated: bool,
    on_disconnect: Option<DisconnectCallback>,
}

impl ElevatedPipeTransport {
    pub fn new(on_disconnect: Option<DisconnectCallback>) -> Self {
        let launcher: HelperLauncher = Arc::new(|pipe_name, parent_pid| {
            let helper_exe = resolve_helper_executable()?;
            launch_elevated_helper(&helper_exe, pipe_name, parent_pid)
        });
        Self {
            connection: Arc::new(Mutex::new(None)),
            launcher,
            expected_exe_name: Some(HELPER_EXE_NAME.to_string()),
            require_elevated: true,
            on_disconnect,
        }
    }

    /// Test-friendly constructor that uses a custom launcher and relaxes elevation/exe checks
    /// so Named Pipe framing and multiplexing can be verified without triggering a UAC prompt.
    pub fn with_custom_launcher(
        launcher: HelperLauncher,
        require_elevated: bool,
        on_disconnect: Option<DisconnectCallback>,
    ) -> Self {
        Self {
            connection: Arc::new(Mutex::new(None)),
            launcher,
            expected_exe_name: None,
            require_elevated,
            on_disconnect,
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.connection.lock() {
            if let Some(conn) = guard.take() {
                let _ = conn.send_request(&HelperRequest::Shutdown);
                conn.pipe.cancel_io();
                disconnect_pipe(&conn.pipe);
            }
        }
    }

    fn ensure_connection(&self) -> AppResult<Arc<HelperConnection>> {
        let mut guard = self.connection.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail("Elevated helper connection lock poisoned")
        })?;
        if let Some(existing) = guard.as_ref() {
            return Ok(Arc::clone(existing));
        }

        let pipe_name = generate_pipe_name()?;
        let pipe = Arc::new(create_restricted_named_pipe(
            &pipe_name,
            self.require_elevated,
        )?);
        let parent_pid = std::process::id();

        (self.launcher)(&pipe_name, parent_pid)?;
        wait_for_pipe_client(&pipe, CONNECT_TIMEOUT_MS)?;
        verify_pipe_client(
            &pipe,
            self.expected_exe_name.as_deref(),
            self.require_elevated,
        )?;

        let mut reader = OverlappedPipeIo::new(Arc::clone(&pipe)).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail(format!("Failed to create pipe reader: {e}"))
        })?;
        let mut writer = OverlappedPipeIo::new(Arc::clone(&pipe)).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail(format!("Failed to create pipe writer: {e}"))
        })?;

        // Security handshake: first frame must be AuthHello with matching version & parent PID.
        let hello: Option<HelperRequest> = read_frame(&mut reader).map_err(|e| {
            disconnect_pipe(&pipe);
            AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                .with_detail(format!("Failed reading AuthHello: {e}"))
        })?;

        let auth_ok = matches!(
            hello,
            Some(HelperRequest::AuthHello {
                protocol_version,
                parent_pid: claimed_pid,
            }) if protocol_version == HELPER_PROTOCOL_VERSION && claimed_pid == parent_pid
        );

        let _ = write_frame(&mut writer, &HelperResponse::AuthAck { ok: auth_ok });
        if !auth_ok {
            disconnect_pipe(&pipe);
            return Err(
                AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                    .with_detail("Elevated helper AuthHello handshake mismatch"),
            );
        }

        let pending_spawns = Arc::new(Mutex::new(HashMap::new()));
        let sessions = Arc::new(Mutex::new(HashMap::new()));
        let conn = Arc::new(HelperConnection {
            pipe,
            writer: Mutex::new(writer),
            pending_spawns: Arc::clone(&pending_spawns),
            sessions: Arc::clone(&sessions),
            next_request_id: AtomicU64::new(1),
        });

        let conn_slot = Arc::clone(&self.connection);
        let on_disconnect = self.on_disconnect.clone();
        thread::Builder::new()
            .name("qterminal-elevated-pipe-reader".to_string())
            .spawn(move || {
                run_reader_loop(reader, pending_spawns, sessions, conn_slot, on_disconnect);
            })
            .map_err(|e| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail(format!("Failed to spawn helper reader thread: {e}"))
            })?;

        *guard = Some(Arc::clone(&conn));
        Ok(conn)
    }
}

impl PtyTransportPort for ElevatedPipeTransport {
    fn spawn(
        &self,
        spec: SpawnCommandSpec,
        on_event: PtyEventSink,
    ) -> AppResult<Arc<dyn PtySessionHandle>> {
        let conn = self.ensure_connection()?;
        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();

        {
            let mut pending = conn.pending_spawns.lock().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail("Pending spawns lock poisoned")
            })?;
            pending.insert(request_id, tx);
        }

        let helper_spec = HelperSpawnSpec {
            executable: spec.executable,
            args: spec.args,
            cwd: spec.cwd.unwrap_or_default(),
            cols: spec.cols,
            rows: spec.rows,
            env: spec.env,
        };

        if let Err(err) = conn.send_request(&HelperRequest::Spawn {
            request_id,
            spec: helper_spec,
        }) {
            if let Ok(mut pending) = conn.pending_spawns.lock() {
                pending.remove(&request_id);
            }
            return Err(err);
        }

        let (remote_session_id, pid) = rx
            .recv_timeout(SPAWN_TIMEOUT)
            .map_err(|_| {
                if let Ok(mut pending) = conn.pending_spawns.lock() {
                    pending.remove(&request_id);
                }
                AppError::new(
                    AppErrorCode::ElevatedHelperUnavailable,
                    "error.elevatedHelperUnavailable",
                )
                .with_detail("Timed out waiting for elevated helper Spawned response")
            })??;

        {
            let mut sessions = conn.sessions.lock().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail("Helper sessions lock poisoned")
            })?;
            sessions.insert(remote_session_id, on_event);
        }

        Ok(Arc::new(ElevatedPtySessionHandle {
            connection: conn,
            remote_session_id,
            pid,
        }))
    }
}

fn run_reader_loop(
    mut reader: OverlappedPipeIo,
    pending_spawns: PendingSpawnsMap,
    sessions: Arc<Mutex<HashMap<u64, PtyEventSink>>>,
    conn_slot: Arc<Mutex<Option<Arc<HelperConnection>>>>,
    on_disconnect: Option<DisconnectCallback>,
) {
    let disconnect_reason = loop {
        match read_frame::<_, HelperResponse>(&mut reader) {
            Ok(Some(HelperResponse::Spawned {
                request_id,
                session_id,
                pid,
            })) => {
                if let Ok(mut pending) = pending_spawns.lock() {
                    if let Some(tx) = pending.remove(&request_id) {
                        let _ = tx.send(Ok((session_id, pid)));
                    }
                }
            }
            Ok(Some(HelperResponse::SpawnFailed { request_id, error })) => {
                if let Ok(mut pending) = pending_spawns.lock() {
                    if let Some(tx) = pending.remove(&request_id) {
                        let _ = tx.send(Err(error));
                    }
                }
            }
            Ok(Some(HelperResponse::Output {
                session_id,
                data_base64,
            })) => {
                let sink = sessions
                    .lock()
                    .ok()
                    .and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::Output { data_base64 });
                }
            }
            Ok(Some(HelperResponse::Exited {
                session_id,
                exit_code,
            })) => {
                let sink = sessions.lock().ok().and_then(|mut g| g.remove(&session_id));
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::Exited { exit_code });
                }
            }
            Ok(Some(HelperResponse::Pong | HelperResponse::AuthAck { .. })) => {}
            Ok(None) => break "Elevated helper disconnected".to_string(),
            Err(err) => break format!("Elevated helper pipe read error: {err}"),
        }
    };

    if let Ok(mut slot) = conn_slot.lock() {
        *slot = None;
    }

    if let Ok(mut pending) = pending_spawns.lock() {
        for (_, tx) in pending.drain() {
            let _ = tx.send(Err(AppError::new(
                AppErrorCode::ElevatedHelperUnavailable,
                "error.elevatedHelperUnavailable",
            )
            .with_detail(disconnect_reason.clone())));
        }
    }

    let affected: Vec<(u64, PtyEventSink)> = sessions
        .lock()
        .map(|mut g| g.drain().collect())
        .unwrap_or_default();

    let affected_ids: Vec<String> = affected
        .iter()
        .map(|(id, _)| format!("elevated-{id}"))
        .collect();

    for (_, sink) in affected {
        sink(PtyStreamEvent::Exited { exit_code: None });
    }

    if let Some(cb) = on_disconnect {
        if !affected_ids.is_empty() {
            cb(disconnect_reason, affected_ids);
        }
    }
}

fn resolve_helper_executable() -> AppResult<PathBuf> {
    let current = std::env::current_exe().map_err(|e| {
        AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail(format!("Failed to locate current executable: {e}"))
    })?;
    let exe_dir = current.parent().ok_or_else(|| {
        AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail("Current executable has no parent directory")
    })?;

    let direct = exe_dir.join(HELPER_EXE_NAME);
    if direct.exists() {
        return Ok(direct);
    }

    // Dev fallback: `target/debug/qterminal-elevated-helper.exe`
    if let Some(parent) = exe_dir.parent() {
        let candidate = parent.join(HELPER_EXE_NAME);
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    Err(AppError::new(
        AppErrorCode::ElevatedHelperUnavailable,
        "error.elevatedHelperUnavailable",
    )
    .with_detail(format!(
        "{HELPER_EXE_NAME} not found next to {}",
        current.display()
    )))
}
