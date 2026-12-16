#![allow(unsafe_code)]

use std::collections::HashMap;
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_core::ports::{
    AttachedPtySession, PersistentPtyTransportPort, PersistentSpawnMeta, PtyEventSink,
    PtySessionHandle,
};
use qterminal_core::terminal::SpawnCommandSpec;
use qterminal_protocol::{
    read_frame, write_frame, AppError, AppErrorCode, AppResult, BackgroundTerminalDto,
    DaemonRequest, DaemonResponse, DaemonSpawnSpec, PtyStreamEvent, TerminalNotificationEvent,
    TerminalSessionStatus, DAEMON_PROTOCOL_VERSION,
};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED};
use windows::Win32::System::Threading::{
    CreateProcessW, CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW,
    DETACHED_PROCESS, PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, STARTUPINFOW,
};

use crate::terminal::win_pipe_security::{connect_pipe_client, OverlappedPipeIo, OwnedHandle};

const DAEMON_EXE_NAME: &str = "qterminal-pty-daemon.exe";
const CONNECT_RETRY_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);

pub type SessionsChangedCallback = Arc<dyn Fn(Vec<BackgroundTerminalDto>) + Send + Sync>;
pub type DaemonNotificationCallback = Arc<dyn Fn(TerminalNotificationEvent) + Send + Sync>;
type DaemonLauncher = Arc<dyn Fn(&str, &Path, &str) -> AppResult<()> + Send + Sync>;

enum PendingReply {
    Spawn(mpsc::Sender<AppResult<BackgroundTerminalDto>>),
    List(mpsc::Sender<AppResult<Vec<BackgroundTerminalDto>>>),
    Attach(mpsc::Sender<AppResult<(BackgroundTerminalDto, String)>>),
    Kill(mpsc::Sender<AppResult<u32>>),
}

type PendingMap = Arc<Mutex<HashMap<u64, PendingReply>>>;
type SessionSinksMap = Arc<Mutex<HashMap<String, PtyEventSink>>>;

struct DaemonConnection {
    pipe: Arc<OwnedHandle>,
    writer: Mutex<OverlappedPipeIo>,
    pending: PendingMap,
    sinks: SessionSinksMap,
    next_request_id: AtomicU64,
}

impl DaemonConnection {
    fn send_request(&self, req: &DaemonRequest) -> AppResult<()> {
        let mut writer = self.writer.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("Daemon pipe writer lock poisoned")
        })?;
        write_frame(&mut *writer, req).map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail(format!("Failed writing to PTY daemon pipe: {e}"))
        })
    }
}

struct DaemonPtySessionHandle {
    connection: Arc<DaemonConnection>,
    session_id: String,
    pid: u32,
}

impl PtySessionHandle for DaemonPtySessionHandle {
    fn pid(&self) -> u32 {
        self.pid
    }

    fn write(&self, data: &[u8]) -> AppResult<()> {
        self.connection.send_request(&DaemonRequest::Write {
            session_id: self.session_id.clone(),
            data_base64: BASE64.encode(data),
        })
    }

    fn resize(&self, cols: u16, rows: u16) -> AppResult<()> {
        self.connection.send_request(&DaemonRequest::Resize {
            session_id: self.session_id.clone(),
            cols,
            rows,
        })
    }

    fn kill(&self) -> AppResult<()> {
        if let Ok(mut guard) = self.connection.sinks.lock() {
            guard.remove(&self.session_id);
        }
        let req_id = self
            .connection
            .next_request_id
            .fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut pending) = self.connection.pending.lock() {
            pending.insert(req_id, PendingReply::Kill(tx));
        }
        self.connection.send_request(&DaemonRequest::Kill {
            request_id: req_id,
            session_id: self.session_id.clone(),
        })?;
        let _ = rx.recv_timeout(Duration::from_secs(5));
        Ok(())
    }
}

/// Connects to or lazily spawns `qterminal-pty-daemon.exe` so normal ConPTY sessions
/// survive QTerminal UI exit/crash and remain tracked across restarts.
pub struct DaemonPipeTransport {
    data_dir: PathBuf,
    pipe_name: String,
    mutex_name: String,
    connection: Arc<Mutex<Option<Arc<DaemonConnection>>>>,
    launcher: DaemonLauncher,
    on_sessions_changed: Option<SessionsChangedCallback>,
    on_notification: Option<DaemonNotificationCallback>,
}

impl DaemonPipeTransport {
    pub fn new(data_dir: PathBuf, on_sessions_changed: Option<SessionsChangedCallback>) -> Self {
        let hash = fnv1a_64_hex(&data_dir.to_string_lossy().to_ascii_lowercase());
        let pipe_name = format!(r"\\.\pipe\qterminal-pty-daemon-v{DAEMON_PROTOCOL_VERSION}-{hash}");
        let mutex_name = format!(r"Local\QTerminalPtyDaemon-v{DAEMON_PROTOCOL_VERSION}-{hash}");
        let launcher: DaemonLauncher = Arc::new(|pipe, dir, mutex| {
            let exe = resolve_daemon_executable()?;
            spawn_detached_daemon(&exe, pipe, dir, mutex)
        });
        Self {
            data_dir,
            pipe_name,
            mutex_name,
            connection: Arc::new(Mutex::new(None)),
            launcher,
            on_sessions_changed,
            on_notification: None,
        }
    }

    pub fn with_notification_callback(mut self, cb: DaemonNotificationCallback) -> Self {
        self.on_notification = Some(cb);
        self
    }

    pub fn with_pipe_and_launcher(
        data_dir: PathBuf,
        pipe_name: String,
        mutex_name: String,
        launcher: DaemonLauncher,
        on_sessions_changed: Option<SessionsChangedCallback>,
    ) -> Self {
        Self {
            data_dir,
            pipe_name,
            mutex_name,
            connection: Arc::new(Mutex::new(None)),
            launcher,
            on_sessions_changed,
            on_notification: None,
        }
    }

    fn connect_existing_locked(
        &self,
        slot: &mut Option<Arc<DaemonConnection>>,
    ) -> AppResult<Option<Arc<DaemonConnection>>> {
        if let Some(existing) = slot.as_ref() {
            return Ok(Some(Arc::clone(existing)));
        }
        let Ok(pipe_handle) = connect_pipe_client(&self.pipe_name) else {
            return Ok(None);
        };
        let conn = self.handshake_and_start_reader(Arc::new(pipe_handle))?;
        *slot = Some(Arc::clone(&conn));
        Ok(Some(conn))
    }

    fn try_existing_connection(&self) -> AppResult<Option<Arc<DaemonConnection>>> {
        let mut guard = self.connection.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("Daemon connection lock poisoned")
        })?;
        self.connect_existing_locked(&mut guard)
    }

    fn ensure_connection(&self) -> AppResult<Arc<DaemonConnection>> {
        let mut guard = self.connection.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("Daemon connection lock poisoned")
        })?;
        if let Some(conn) = self.connect_existing_locked(&mut guard)? {
            return Ok(conn);
        }

        (self.launcher)(&self.pipe_name, &self.data_dir, &self.mutex_name)?;

        let deadline = Instant::now() + CONNECT_RETRY_TIMEOUT;
        while Instant::now() < deadline {
            if let Ok(pipe_handle) = connect_pipe_client(&self.pipe_name) {
                let conn = self.handshake_and_start_reader(Arc::new(pipe_handle))?;
                *guard = Some(Arc::clone(&conn));
                return Ok(conn);
            }
            thread::sleep(Duration::from_millis(40));
        }

        Err(
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail("Timed out connecting to qterminal-pty-daemon"),
        )
    }

    fn handshake_and_start_reader(
        &self,
        pipe: Arc<OwnedHandle>,
    ) -> AppResult<Arc<DaemonConnection>> {
        let mut reader = OverlappedPipeIo::new(Arc::clone(&pipe)).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("Failed creating daemon pipe reader: {e}"))
        })?;
        let mut writer = OverlappedPipeIo::new(Arc::clone(&pipe)).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("Failed creating daemon pipe writer: {e}"))
        })?;

        let hello = DaemonRequest::AuthHello {
            protocol_version: DAEMON_PROTOCOL_VERSION,
            client_pid: std::process::id(),
        };
        write_frame(&mut writer, &hello).map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail(format!("Daemon AuthHello write failed: {e}"))
        })?;

        let ack: Option<DaemonResponse> = read_frame(&mut reader).map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail(format!("Daemon AuthAck read failed: {e}"))
        })?;

        let ok = matches!(
            ack,
            Some(DaemonResponse::AuthAck {
                ok: true,
                protocol_version,
                ..
            }) if protocol_version == DAEMON_PROTOCOL_VERSION
        );
        if !ok {
            return Err(
                AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                    .with_detail("Daemon AuthAck handshake failed or protocol mismatch"),
            );
        }

        let pending: PendingMap = Arc::new(Mutex::new(HashMap::new()));
        let sinks: SessionSinksMap = Arc::new(Mutex::new(HashMap::new()));
        let conn = Arc::new(DaemonConnection {
            pipe,
            writer: Mutex::new(writer),
            pending: Arc::clone(&pending),
            sinks: Arc::clone(&sinks),
            next_request_id: AtomicU64::new(1),
        });

        let conn_slot = Arc::clone(&self.connection);
        let on_sessions_changed = self.on_sessions_changed.clone();
        let on_notification = self.on_notification.clone();
        thread::Builder::new()
            .name("qterminal-daemon-pipe-reader".to_string())
            .spawn(move || {
                run_reader_loop(
                    reader,
                    pending,
                    sinks,
                    conn_slot,
                    on_sessions_changed,
                    on_notification,
                );
            })
            .map_err(|e| {
                AppError::new(AppErrorCode::InternalError, "error.internalError")
                    .with_detail(format!("Failed spawning daemon reader thread: {e}"))
            })?;

        Ok(conn)
    }

    pub fn shutdown_daemon(&self) {
        if let Ok(Some(conn)) = self.try_existing_connection() {
            let _ = conn.send_request(&DaemonRequest::Shutdown);
            conn.pipe.cancel_io();
        }
    }
}

impl Drop for DaemonPipeTransport {
    fn drop(&mut self) {
        // Cancel client-side pipe I/O so the reader thread exits and closes the client handle
        // WITHOUT sending Shutdown — daemon keeps all running ConPTY sessions alive.
        if let Ok(mut guard) = self.connection.lock() {
            if let Some(conn) = guard.take() {
                conn.pipe.cancel_io();
            }
        }
    }
}

impl PersistentPtyTransportPort for DaemonPipeTransport {
    fn spawn_persistent(
        &self,
        spec: SpawnCommandSpec,
        meta: PersistentSpawnMeta,
        on_event: PtyEventSink,
    ) -> AppResult<AttachedPtySession> {
        let conn = self.ensure_connection()?;
        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();

        if let Ok(mut pending) = conn.pending.lock() {
            pending.insert(request_id, PendingReply::Spawn(tx));
        }

        let daemon_spec = DaemonSpawnSpec {
            executable: spec.executable,
            args: spec.args,
            cwd: spec.cwd.unwrap_or_default(),
            cols: spec.cols,
            rows: spec.rows,
            env: spec.env,
            shell_profile_id: meta.shell_profile_id,
            shell_kind: meta.shell_kind,
            wsl_distro: meta.wsl_distro,
            enable_osc_sync: meta.enable_osc_sync,
            pane_id: meta.pane_id,
            tab_id: meta.tab_id,
        };

        if let Err(err) = conn.send_request(&DaemonRequest::Spawn {
            request_id,
            spec: daemon_spec,
        }) {
            if let Ok(mut pending) = conn.pending.lock() {
                pending.remove(&request_id);
            }
            return Err(err);
        }

        let info = rx
            .recv_timeout(REQUEST_TIMEOUT)
            .map_err(|_| {
                if let Ok(mut pending) = conn.pending.lock() {
                    pending.remove(&request_id);
                }
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail("Timed out waiting for daemon Spawned response")
            })??;

        if let Ok(mut sinks) = conn.sinks.lock() {
            sinks.insert(info.session_id.clone(), on_event);
        }

        let handle = Arc::new(DaemonPtySessionHandle {
            connection: conn,
            session_id: info.session_id.clone(),
            pid: info.pid,
        });
        Ok(AttachedPtySession { handle, info })
    }

    fn list_sessions(&self) -> AppResult<Vec<BackgroundTerminalDto>> {
        let Some(conn) = self.try_existing_connection()? else {
            return Ok(Vec::new());
        };
        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut pending) = conn.pending.lock() {
            pending.insert(request_id, PendingReply::List(tx));
        }
        conn.send_request(&DaemonRequest::ListSessions { request_id })?;
        rx.recv_timeout(REQUEST_TIMEOUT).map_err(|_| {
            if let Ok(mut pending) = conn.pending.lock() {
                pending.remove(&request_id);
            }
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("Timed out waiting for daemon SessionList response")
        })?
    }

    fn attach(
        &self,
        session_id: &str,
        on_event: PtyEventSink,
    ) -> AppResult<AttachedPtySession> {
        let Some(conn) = self.try_existing_connection()? else {
            return Err(
                AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                    .with_param("sessionId", session_id),
            );
        };

        // Pre-register sink so live output arriving right after Attach is not lost.
        if let Ok(mut sinks) = conn.sinks.lock() {
            sinks.insert(session_id.to_string(), Arc::clone(&on_event));
        }

        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut pending) = conn.pending.lock() {
            pending.insert(request_id, PendingReply::Attach(tx));
        }
        if let Err(err) = conn.send_request(&DaemonRequest::Attach {
            request_id,
            session_id: session_id.to_string(),
        }) {
            if let Ok(mut sinks) = conn.sinks.lock() {
                sinks.remove(session_id);
            }
            return Err(err);
        }

        let (info, replay_base64) = match rx.recv_timeout(REQUEST_TIMEOUT) {
            Ok(Ok(res)) => res,
            Ok(Err(err)) => {
                if let Ok(mut sinks) = conn.sinks.lock() {
                    sinks.remove(session_id);
                }
                return Err(err);
            }
            Err(_) => {
                if let Ok(mut pending) = conn.pending.lock() {
                    pending.remove(&request_id);
                }
                if let Ok(mut sinks) = conn.sinks.lock() {
                    sinks.remove(session_id);
                }
                return Err(AppError::new(AppErrorCode::IoError, "error.ioError")
                    .with_detail("Timed out waiting for daemon Attached response"));
            }
        };

        if !replay_base64.is_empty() {
            on_event(PtyStreamEvent::Output {
                data_base64: replay_base64,
            });
        }
        if info.status == TerminalSessionStatus::Exited {
            on_event(PtyStreamEvent::Exited {
                exit_code: info.exit_code,
            });
        }

        let handle = Arc::new(DaemonPtySessionHandle {
            connection: conn,
            session_id: info.session_id.clone(),
            pid: info.pid,
        });
        Ok(AttachedPtySession { handle, info })
    }

    fn detach(&self, session_id: &str) -> AppResult<()> {
        let Some(conn) = self.try_existing_connection()? else {
            return Ok(());
        };
        if let Ok(mut sinks) = conn.sinks.lock() {
            sinks.remove(session_id);
        }
        conn.send_request(&DaemonRequest::Detach {
            session_id: session_id.to_string(),
        })
    }

    fn update_binding(
        &self,
        session_id: &str,
        pane_id: Option<&str>,
        tab_id: Option<&str>,
    ) -> AppResult<()> {
        let Some(conn) = self.try_existing_connection()? else {
            return Ok(());
        };
        conn.send_request(&DaemonRequest::UpdateBinding {
            session_id: session_id.to_string(),
            pane_id: pane_id.map(str::to_string),
            tab_id: tab_id.map(str::to_string),
        })
    }

    fn kill_session(&self, session_id: &str) -> AppResult<()> {
        let Some(conn) = self.try_existing_connection()? else {
            return Ok(());
        };
        if let Ok(mut sinks) = conn.sinks.lock() {
            sinks.remove(session_id);
        }
        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut pending) = conn.pending.lock() {
            pending.insert(request_id, PendingReply::Kill(tx));
        }
        conn.send_request(&DaemonRequest::Kill {
            request_id,
            session_id: session_id.to_string(),
        })?;
        let _ = rx.recv_timeout(REQUEST_TIMEOUT);
        Ok(())
    }

    fn kill_all_sessions(&self) -> AppResult<u32> {
        let Some(conn) = self.try_existing_connection()? else {
            return Ok(0);
        };
        if let Ok(mut sinks) = conn.sinks.lock() {
            sinks.clear();
        }
        let request_id = conn.next_request_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut pending) = conn.pending.lock() {
            pending.insert(request_id, PendingReply::Kill(tx));
        }
        conn.send_request(&DaemonRequest::KillAll { request_id })?;
        rx.recv_timeout(REQUEST_TIMEOUT).map_err(|_| {
            if let Ok(mut pending) = conn.pending.lock() {
                pending.remove(&request_id);
            }
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("Timed out waiting for daemon KillAll response")
        })?
    }

    fn popout_to_windows_terminal(
        &self,
        session_id: &str,
        title: Option<&str>,
    ) -> AppResult<()> {
        let daemon_exe = resolve_daemon_executable()?;
        launch_attach_in_windows_terminal(&daemon_exe, &self.pipe_name, session_id, title)
    }
}

fn run_reader_loop(
    mut reader: OverlappedPipeIo,
    pending: PendingMap,
    sinks: SessionSinksMap,
    conn_slot: Arc<Mutex<Option<Arc<DaemonConnection>>>>,
    on_sessions_changed: Option<SessionsChangedCallback>,
    on_notification: Option<DaemonNotificationCallback>,
) {
    loop {
        match read_frame::<_, DaemonResponse>(&mut reader) {
            Ok(Some(DaemonResponse::Spawned {
                request_id,
                session,
            })) => {
                if let Some(PendingReply::Spawn(tx)) =
                    pending.lock().ok().and_then(|mut g| g.remove(&request_id))
                {
                    let _ = tx.send(Ok(session));
                }
            }
            Ok(Some(DaemonResponse::SpawnFailed { request_id, error })) => {
                if let Some(PendingReply::Spawn(tx)) =
                    pending.lock().ok().and_then(|mut g| g.remove(&request_id))
                {
                    let _ = tx.send(Err(error));
                }
            }
            Ok(Some(DaemonResponse::SessionList {
                request_id,
                sessions,
            })) => {
                if let Some(PendingReply::List(tx)) =
                    pending.lock().ok().and_then(|mut g| g.remove(&request_id))
                {
                    let _ = tx.send(Ok(sessions));
                }
            }
            Ok(Some(DaemonResponse::Attached {
                request_id,
                session,
                replay_base64,
            })) => {
                if let Some(PendingReply::Attach(tx)) =
                    pending.lock().ok().and_then(|mut g| g.remove(&request_id))
                {
                    let _ = tx.send(Ok((session, replay_base64)));
                }
            }
            Ok(Some(DaemonResponse::Killed {
                request_id,
                killed_count,
            })) => {
                if let Some(PendingReply::Kill(tx)) =
                    pending.lock().ok().and_then(|mut g| g.remove(&request_id))
                {
                    let _ = tx.send(Ok(killed_count));
                }
            }
            Ok(Some(DaemonResponse::RequestFailed { request_id, error })) => {
                if let Some(reply) = pending.lock().ok().and_then(|mut g| g.remove(&request_id)) {
                    match reply {
                        PendingReply::Spawn(tx) => {
                            let _ = tx.send(Err(error));
                        }
                        PendingReply::List(tx) => {
                            let _ = tx.send(Err(error));
                        }
                        PendingReply::Attach(tx) => {
                            let _ = tx.send(Err(error));
                        }
                        PendingReply::Kill(tx) => {
                            let _ = tx.send(Err(error));
                        }
                    }
                }
            }
            Ok(Some(DaemonResponse::Output {
                session_id,
                data_base64,
            })) => {
                let sink = sinks.lock().ok().and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::Output { data_base64 });
                }
            }
            Ok(Some(DaemonResponse::CwdChanged {
                session_id,
                win_path,
                source,
            })) => {
                let sink = sinks.lock().ok().and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::CwdChanged { win_path, source });
                }
            }
            Ok(Some(DaemonResponse::PromptState { session_id, state })) => {
                let sink = sinks.lock().ok().and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::PromptState { state });
                }
            }
            Ok(Some(DaemonResponse::TitleChanged { session_id, title })) => {
                let sink = sinks.lock().ok().and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::TitleChanged { title });
                }
            }
            Ok(Some(DaemonResponse::Exited {
                session_id,
                exit_code,
            })) => {
                let sink = sinks.lock().ok().and_then(|g| g.get(&session_id).cloned());
                if let Some(sink) = sink {
                    sink(PtyStreamEvent::Exited { exit_code });
                }
            }
            Ok(Some(DaemonResponse::SessionsChanged { sessions })) => {
                if let Some(cb) = &on_sessions_changed {
                    cb(sessions);
                }
            }
            Ok(Some(DaemonResponse::TerminalNotification { event })) => {
                if let Some(cb) = &on_notification {
                    cb(event);
                }
            }
            Ok(Some(DaemonResponse::Pong | DaemonResponse::AuthAck { .. })) => {}
            Ok(None) | Err(_) => break,
        }
    }

    if let Ok(mut slot) = conn_slot.lock() {
        *slot = None;
    }

    if let Ok(mut pending_guard) = pending.lock() {
        for (_, reply) in pending_guard.drain() {
            let err = AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("PTY daemon connection closed");
            match reply {
                PendingReply::Spawn(tx) => {
                    let _ = tx.send(Err(err));
                }
                PendingReply::List(tx) => {
                    let _ = tx.send(Err(err));
                }
                PendingReply::Attach(tx) => {
                    let _ = tx.send(Err(err));
                }
                PendingReply::Kill(tx) => {
                    let _ = tx.send(Err(err));
                }
            }
        }
    }
}

fn spawn_detached_daemon(
    exe: &Path,
    pipe_name: &str,
    data_dir: &Path,
    mutex_name: &str,
) -> AppResult<()> {
    let cmd_line = format!(
        "\"{}\" --pipe \"{}\" --data-dir \"{}\" --mutex \"{}\"",
        exe.to_string_lossy(),
        pipe_name,
        data_dir.to_string_lossy(),
        mutex_name
    );

    let base_flags = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW;
    if try_create_process(&cmd_line, base_flags | CREATE_BREAKAWAY_FROM_JOB).is_ok() {
        return Ok(());
    }
    try_create_process(&cmd_line, base_flags)
}

fn try_create_process(cmd_line: &str, flags: PROCESS_CREATION_FLAGS) -> AppResult<()> {
    let mut wide: Vec<u16> = OsStr::new(cmd_line).encode_wide().collect();
    wide.push(0);

    let si = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let mut pi = PROCESS_INFORMATION::default();

    let res = unsafe {
        CreateProcessW(
            PCWSTR::null(),
            Some(PWSTR(wide.as_mut_ptr())),
            None,
            None,
            false,
            flags,
            None,
            PCWSTR::null(),
            &si,
            &mut pi,
        )
    };

    match res {
        Ok(()) => {
            unsafe {
                let _ = CloseHandle(pi.hThread);
                let _ = CloseHandle(pi.hProcess);
            }
            Ok(())
        }
        Err(err) => {
            if err.code() == ERROR_ACCESS_DENIED.to_hresult() {
                Err(
                    AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                        .with_detail(err.to_string()),
                )
            } else {
                Err(
                    AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                        .with_detail(format!("Failed to launch {DAEMON_EXE_NAME}: {err}")),
                )
            }
        }
    }
}

fn resolve_daemon_executable() -> AppResult<PathBuf> {
    let current = std::env::current_exe().map_err(|e| {
        AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
            .with_detail(format!("Failed to locate current executable: {e}"))
    })?;
    let exe_dir = current.parent().ok_or_else(|| {
        AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
            .with_detail("Current executable has no parent directory")
    })?;

    let direct = exe_dir.join(DAEMON_EXE_NAME);
    if direct.exists() {
        return Ok(direct);
    }

    if let Some(parent) = exe_dir.parent() {
        let candidate = parent.join(DAEMON_EXE_NAME);
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    Err(
        AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed").with_detail(format!(
            "{DAEMON_EXE_NAME} not found next to {}",
            current.display()
        )),
    )
}

fn launch_attach_in_windows_terminal(
    daemon_exe: &Path,
    pipe_name: &str,
    session_id: &str,
    title: Option<&str>,
) -> AppResult<()> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NEW_CONSOLE_FLAG: u32 = 0x0000_0010;

    let clean_title: String = title
        .unwrap_or("QTerminal")
        .chars()
        .map(|c| if c == ';' || c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .to_string();
    let tab_title = if clean_title.is_empty() {
        "QTerminal".to_string()
    } else {
        clean_title
    };

    let daemon_arg = daemon_exe.to_string_lossy().into_owned();
    let wt_candidates: Vec<PathBuf> = {
        let mut list = Vec::new();
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let candidate = PathBuf::from(local)
                .join("Microsoft")
                .join("WindowsApps")
                .join("wt.exe");
            if candidate.exists() {
                list.push(candidate);
            }
        }
        list.push(PathBuf::from("wt.exe"));
        list
    };

    for wt in &wt_candidates {
        let spawned = Command::new(wt)
            .args([
                "-w",
                "0",
                "new-tab",
                "--title",
                &tab_title,
                &daemon_arg,
                "--attach-console",
                "--pipe",
                pipe_name,
                "--session",
                session_id,
            ])
            .spawn();
        if spawned.is_ok() {
            return Ok(());
        }
    }

    // Fallback: if Windows Terminal (`wt.exe`) is not installed, open a standalone Windows Console.
    Command::new(daemon_exe)
        .creation_flags(CREATE_NEW_CONSOLE_FLAG)
        .args([
            "--attach-console",
            "--pipe",
            pipe_name,
            "--session",
            session_id,
        ])
        .spawn()
        .map(|_| ())
        .map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Failed to launch Windows Terminal or console host: {e}"))
        })
}

fn fnv1a_64_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in input.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}
