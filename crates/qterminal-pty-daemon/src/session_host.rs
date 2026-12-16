use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use portable_pty::{native_pty_system, Child, ChildKiller, CommandBuilder, MasterPty, PtySize};
use qterminal_core::{
    OscEvent, OscStreamParser, OutputRingBuffer, TerminalActivityTracker, TerminalTitleTracker,
    Utf8ChunkBuffer,
};
use qterminal_protocol::{
    write_frame, AppError, AppErrorCode, AppResult, BackgroundTerminalDto, DaemonResponse,
    DaemonSpawnSpec, PromptState, ShellKind, TerminalNotificationEvent, TerminalSessionStatus,
};

use crate::pipe_server::{assign_pid_to_job, terminate_job, OverlappedPipeIo, OwnedHandle};

const OUTPUT_BATCH_WINDOW: Duration = Duration::from_millis(16);
const OUTPUT_BATCH_MAX_BYTES: usize = 16 * 1024;
const READ_BUFFER_BYTES: usize = 8 * 1024;

pub type ClientWriter = Arc<Mutex<OverlappedPipeIo>>;

struct SessionRuntimeState {
    cwd: String,
    title: Option<String>,
    prompt_state: PromptState,
    status: TerminalSessionStatus,
    exit_code: Option<i32>,
    pane_id: Option<String>,
    tab_id: Option<String>,
    last_size: (u16, u16),
    ring_buffer: OutputRingBuffer,
    attached_clients: HashMap<u64, ClientWriter>,
    activity: TerminalActivityTracker,
    title_tracker: TerminalTitleTracker,
}

struct HostedSession {
    session_id: String,
    pid: u32,
    shell_profile_id: String,
    shell_kind: ShellKind,
    initial_cwd: String,
    created_at_ms: u64,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    job: Mutex<Option<OwnedHandle>>,
    runtime: Mutex<SessionRuntimeState>,
}

impl HostedSession {
    fn to_dto(&self) -> BackgroundTerminalDto {
        let rt = self.runtime.lock().ok();
        let (cwd, title, prompt_state, status, exit_code, pane_id, tab_id, attached) = match rt {
            Some(g) => (
                g.cwd.clone(),
                g.title.clone(),
                g.prompt_state,
                g.status,
                g.exit_code,
                g.pane_id.clone(),
                g.tab_id.clone(),
                !g.attached_clients.is_empty(),
            ),
            None => (
                self.initial_cwd.clone(),
                None,
                PromptState::Idle,
                TerminalSessionStatus::Running,
                None,
                None,
                None,
                false,
            ),
        };
        BackgroundTerminalDto {
            session_id: self.session_id.clone(),
            pid: self.pid,
            shell_profile_id: self.shell_profile_id.clone(),
            shell_kind: self.shell_kind,
            cwd,
            initial_cwd: self.initial_cwd.clone(),
            elevated: false,
            status,
            exit_code,
            prompt_state,
            created_at_ms: self.created_at_ms,
            pane_id,
            tab_id,
            title,
            attached,
            persistent: true,
        }
    }
}

pub struct DaemonPtyHost {
    sessions: Arc<Mutex<HashMap<String, Arc<HostedSession>>>>,
    clients: Arc<Mutex<HashMap<u64, ClientWriter>>>,
    next_session_seq: AtomicU64,
    next_client_seq: AtomicU64,
}

impl DaemonPtyHost {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            clients: Arc::new(Mutex::new(HashMap::new())),
            next_session_seq: AtomicU64::new(1),
            next_client_seq: AtomicU64::new(1),
        }
    }

    pub fn register_client(&self, writer: ClientWriter) -> u64 {
        let id = self.next_client_seq.fetch_add(1, Ordering::Relaxed);
        if let Ok(mut guard) = self.clients.lock() {
            guard.insert(id, writer);
        }
        id
    }

    /// Removes a disconnected UI client from all session subscriber maps WITHOUT
    /// terminating any running ConPTY session.
    pub fn unregister_client(&self, client_id: u64) {
        if let Ok(mut guard) = self.clients.lock() {
            guard.remove(&client_id);
        }
        let all_sessions = self.snapshot_session_arcs();
        let mut any_changed = false;
        for session in all_sessions {
            if let Ok(mut rt) = session.runtime.lock() {
                if rt.attached_clients.remove(&client_id).is_some() {
                    any_changed = true;
                }
            }
        }
        if any_changed {
            self.broadcast_sessions_changed();
        }
    }

    pub fn client_count(&self) -> usize {
        self.clients.lock().map(|g| g.len()).unwrap_or(0)
    }

    pub fn running_session_count(&self) -> usize {
        self.snapshot_session_arcs()
            .into_iter()
            .filter(|s| {
                s.runtime
                    .lock()
                    .map(|rt| rt.status == TerminalSessionStatus::Running)
                    .unwrap_or(false)
            })
            .count()
    }

    pub fn list_sessions(&self) -> Vec<BackgroundTerminalDto> {
        let mut list: Vec<BackgroundTerminalDto> = self
            .snapshot_session_arcs()
            .into_iter()
            .map(|s| s.to_dto())
            .collect();
        list.sort_by_key(|s| s.created_at_ms);
        list
    }

    pub fn spawn(
        self: &Arc<Self>,
        client_id: u64,
        client_writer: ClientWriter,
        spec: DaemonSpawnSpec,
    ) -> AppResult<BackgroundTerminalDto> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: spec.rows.max(1),
                cols: spec.cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Daemon ConPTY openpty failed: {e}"))
            })?;

        let mut cmd = CommandBuilder::new(&spec.executable);
        for arg in &spec.args {
            cmd.arg(arg);
        }
        if !spec.cwd.trim().is_empty() {
            cmd.cwd(&spec.cwd);
        }
        for (k, v) in &spec.env {
            cmd.env(k, v);
        }

        let child = pair.slave.spawn_command(cmd).map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Daemon ConPTY spawn failed: {e}"))
        })?;
        drop(pair.slave);

        let pid = child.process_id().unwrap_or(0);
        let job = assign_pid_to_job(pid);
        let killer = child.clone_killer();
        let reader = pair.master.try_clone_reader().map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Daemon ConPTY reader clone failed: {e}"))
        })?;
        let writer = pair.master.take_writer().map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Daemon ConPTY writer take failed: {e}"))
        })?;

        let seq = self.next_session_seq.fetch_add(1, Ordering::Relaxed);
        let session_id = format!("bg-{seq}");

        let mut attached_clients = HashMap::new();
        attached_clients.insert(client_id, client_writer);

        let created_at_ms = now_unix_ms();
        let hosted = Arc::new(HostedSession {
            session_id: session_id.clone(),
            pid,
            shell_profile_id: spec.shell_profile_id,
            shell_kind: spec.shell_kind,
            initial_cwd: spec.cwd.clone(),
            created_at_ms,
            master: Mutex::new(Some(pair.master)),
            writer: Mutex::new(Some(writer)),
            killer: Mutex::new(killer),
            job: Mutex::new(job),
            runtime: Mutex::new(SessionRuntimeState {
                cwd: spec.cwd,
                title: None,
                prompt_state: PromptState::Idle,
                status: TerminalSessionStatus::Running,
                exit_code: None,
                pane_id: spec.pane_id,
                tab_id: spec.tab_id,
                last_size: (spec.cols.max(1), spec.rows.max(1)),
                ring_buffer: OutputRingBuffer::default(),
                attached_clients,
                activity: TerminalActivityTracker::new(spec.shell_kind, created_at_ms),
                title_tracker: TerminalTitleTracker::new(),
            }),
        });

        let dto = hosted.to_dto();
        if let Ok(mut guard) = self.sessions.lock() {
            guard.insert(session_id, Arc::clone(&hosted));
        }

        self.start_io_threads(hosted, reader, child, spec.wsl_distro, spec.enable_osc_sync);
        self.broadcast_sessions_changed();
        Ok(dto)
    }

    pub fn attach(
        &self,
        client_id: u64,
        client_writer: ClientWriter,
        session_id: &str,
    ) -> AppResult<(BackgroundTerminalDto, String)> {
        let session = self.get_session(session_id).ok_or_else(|| {
            AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                .with_param("sessionId", session_id)
        })?;

        let replay_base64 = {
            let mut rt = session.runtime.lock().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internalError")
                    .with_detail("Session runtime lock poisoned")
            })?;
            rt.attached_clients.insert(client_id, client_writer);
            let snap = rt.ring_buffer.snapshot_utf8_safe();
            BASE64.encode(snap)
        };

        let dto = session.to_dto();
        self.broadcast_sessions_changed();
        Ok((dto, replay_base64))
    }

    pub fn detach(&self, client_id: u64, session_id: &str) {
        if let Some(session) = self.get_session(session_id) {
            if let Ok(mut rt) = session.runtime.lock() {
                rt.attached_clients.remove(&client_id);
            }
            self.broadcast_sessions_changed();
        }
    }

    pub fn update_binding(
        &self,
        session_id: &str,
        pane_id: Option<String>,
        tab_id: Option<String>,
    ) {
        if let Some(session) = self.get_session(session_id) {
            if let Ok(mut rt) = session.runtime.lock() {
                rt.pane_id = pane_id;
                rt.tab_id = tab_id;
            }
            self.broadcast_sessions_changed();
        }
    }

    pub fn write(&self, session_id: &str, data_base64: &str) {
        let Ok(bytes) = BASE64.decode(data_base64) else {
            return;
        };
        let Some(session) = self.get_session(session_id) else {
            return;
        };
        let mut title_changed_event: Option<(Vec<ClientWriter>, Option<String>)> = None;
        if let Ok(mut rt) = session.runtime.lock() {
            let ps = rt.prompt_state;
            rt.activity.on_user_input(&bytes, ps, now_unix_ms());
            if let Some(next_title) = rt.title_tracker.on_user_input(&bytes, ps) {
                rt.title = next_title.clone();
                let subs: Vec<ClientWriter> = rt.attached_clients.values().cloned().collect();
                title_changed_event = Some((subs, next_title));
            }
        }
        if let Some((subs, title)) = title_changed_event {
            let resp = DaemonResponse::TitleChanged {
                session_id: session_id.to_string(),
                title,
            };
            for writer in &subs {
                send_to_writer(writer, &resp);
            }
            self.broadcast_sessions_changed();
        }
        if let Ok(mut guard) = session.writer.lock() {
            if let Some(w) = guard.as_mut() {
                let _ = w.write_all(&bytes);
                let _ = w.flush();
            }
        };
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) {
        let Some(session) = self.get_session(session_id) else {
            return;
        };
        let next_size = (cols.max(1), rows.max(1));
        if let Ok(mut rt) = session.runtime.lock() {
            if rt.last_size == next_size {
                return;
            }
            rt.last_size = next_size;
        }
        if let Ok(guard) = session.master.lock() {
            if let Some(master) = guard.as_ref() {
                let _ = master.resize(PtySize {
                    rows: next_size.1,
                    cols: next_size.0,
                    pixel_width: 0,
                    pixel_height: 0,
                });
            }
        };
    }

    pub fn kill(&self, session_id: &str) -> u32 {
        let removed = self
            .sessions
            .lock()
            .ok()
            .and_then(|mut g| g.remove(session_id));
        if let Some(session) = removed {
            terminate_hosted_session(&session);
            self.broadcast_sessions_changed();
            1
        } else {
            0
        }
    }

    pub fn kill_all(&self) -> u32 {
        let all: Vec<Arc<HostedSession>> = self
            .sessions
            .lock()
            .map(|mut g| g.drain().map(|(_, s)| s).collect())
            .unwrap_or_default();
        let count = all.len() as u32;
        for session in all {
            terminate_hosted_session(&session);
        }
        if count > 0 {
            self.broadcast_sessions_changed();
        }
        count
    }

    fn get_session(&self, session_id: &str) -> Option<Arc<HostedSession>> {
        self.sessions
            .lock()
            .ok()
            .and_then(|g| g.get(session_id).cloned())
    }

    fn snapshot_session_arcs(&self) -> Vec<Arc<HostedSession>> {
        self.sessions
            .lock()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default()
    }

    fn broadcast_sessions_changed(&self) {
        let sessions = self.list_sessions();
        let resp = DaemonResponse::SessionsChanged { sessions };
        let writers: Vec<ClientWriter> = self
            .clients
            .lock()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default();
        for writer in writers {
            send_to_writer(&writer, &resp);
        }
    }

    fn start_io_threads(
        self: &Arc<Self>,
        hosted: Arc<HostedSession>,
        mut reader: Box<dyn Read + Send>,
        mut child: Box<dyn Child + Send + Sync>,
        wsl_distro: Option<String>,
        enable_osc_sync: bool,
    ) {
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let (exit_tx, exit_rx) = mpsc::channel::<Option<i32>>();
        let session_id = hosted.session_id.clone();

        // Thread 1: Child waiter -> closes writer/master so ConPTY delivers reader EOF.
        let hosted_for_wait = Arc::clone(&hosted);
        let _ = thread::Builder::new()
            .name(format!("qt-daemon-wait-{session_id}"))
            .spawn(move || {
                let code = child
                    .wait()
                    .ok()
                    .map(|status| i32::try_from(status.exit_code()).unwrap_or(-1));
                let _ = exit_tx.send(code);
                if let Ok(mut guard) = hosted_for_wait.writer.lock() {
                    let _ = guard.take();
                }
                if let Ok(mut guard) = hosted_for_wait.master.lock() {
                    let _ = guard.take();
                }
            });

        // Thread 2: Blocking raw ConPTY reader -> continuously drains even when detached!
        let _ = thread::Builder::new()
            .name(format!("qt-daemon-read-{session_id}"))
            .spawn(move || {
                let mut buf = [0u8; READ_BUFFER_BYTES];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if tx.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                    }
                }
            });

        // Thread 3: 16ms/16KB batcher + ring buffer + OSC state tracking + client fan-out.
        let host_ref = Arc::clone(self);
        let _ = thread::Builder::new()
            .name(format!("qt-daemon-batch-{session_id}"))
            .spawn(move || {
                let mut utf8_buf = Utf8ChunkBuffer::new();
                let mut osc_parser = OscStreamParser::new(wsl_distro);
                let mut pending = Vec::<u8>::with_capacity(OUTPUT_BATCH_MAX_BYTES);
                let mut batch_start: Option<Instant> = None;

                let mut process_bytes = |bytes: &[u8]| {
                    if bytes.is_empty() {
                        return;
                    }
                    let osc_events = osc_parser.push(bytes);
                    let now = now_unix_ms();

                    let mut cwd_changed = false;
                    let mut title_changed = false;
                    let mut title_events: Vec<Option<String>> = Vec::new();
                    let mut notifications: Vec<TerminalNotificationEvent> = Vec::new();
                    let subscribers: Vec<ClientWriter> = {
                        let Ok(mut rt) = hosted.runtime.lock() else {
                            return;
                        };
                        rt.ring_buffer.push(bytes);
                        for ev in &osc_events {
                            if let Some(next_title) = rt.title_tracker.on_osc_event(ev) {
                                rt.title = next_title.clone();
                                title_changed = true;
                                title_events.push(next_title);
                            }
                            if let Some(detected) = rt.activity.on_osc_event(ev, now) {
                                notifications.push(TerminalNotificationEvent {
                                    session_id: hosted.session_id.clone(),
                                    pane_id: rt.pane_id.clone(),
                                    tab_id: rt.tab_id.clone(),
                                    shell_kind: hosted.shell_kind,
                                    cwd: rt.cwd.clone(),
                                    kind: detected.kind,
                                    exit_code: detected.exit_code,
                                    duration_ms: detected.duration_ms,
                                    title: detected.title,
                                    body: detected.body,
                                    timestamp_ms: now,
                                });
                            }
                            if let Some(ps) = ev.prompt_state() {
                                rt.prompt_state = ps;
                            }
                            if enable_osc_sync {
                                if let OscEvent::CwdChanged { win_path, .. } = ev {
                                    if rt.cwd != *win_path {
                                        rt.cwd = win_path.clone();
                                        cwd_changed = true;
                                    }
                                }
                            }
                        }
                        rt.attached_clients.values().cloned().collect()
                    };

                    if !subscribers.is_empty() {
                        let out_resp = DaemonResponse::Output {
                            session_id: hosted.session_id.clone(),
                            data_base64: BASE64.encode(bytes),
                        };
                        for writer in &subscribers {
                            send_to_writer(writer, &out_resp);
                        }
                        for ev in osc_events {
                            if let Some(ps) = ev.prompt_state() {
                                let resp = DaemonResponse::PromptState {
                                    session_id: hosted.session_id.clone(),
                                    state: ps,
                                };
                                for writer in &subscribers {
                                    send_to_writer(writer, &resp);
                                }
                            }
                            if enable_osc_sync {
                                if let OscEvent::CwdChanged { win_path, source } = ev {
                                    let resp = DaemonResponse::CwdChanged {
                                        session_id: hosted.session_id.clone(),
                                        win_path,
                                        source,
                                    };
                                    for writer in &subscribers {
                                        send_to_writer(writer, &resp);
                                    }
                                }
                            }
                        }
                        for title in title_events {
                            let resp = DaemonResponse::TitleChanged {
                                session_id: hosted.session_id.clone(),
                                title,
                            };
                            for writer in &subscribers {
                                send_to_writer(writer, &resp);
                            }
                        }
                    }

                    if !notifications.is_empty() {
                        let all_clients: Vec<ClientWriter> = host_ref
                            .clients
                            .lock()
                            .map(|g| g.values().cloned().collect())
                            .unwrap_or_default();
                        for event in notifications {
                            let resp = DaemonResponse::TerminalNotification { event };
                            for writer in &all_clients {
                                send_to_writer(writer, &resp);
                            }
                        }
                    }

                    if cwd_changed || title_changed {
                        host_ref.broadcast_sessions_changed();
                    }
                };

                loop {
                    let timeout = batch_start.map_or(Duration::from_secs(3600), |start| {
                        OUTPUT_BATCH_WINDOW.saturating_sub(start.elapsed())
                    });

                    match rx.recv_timeout(timeout) {
                        Ok(chunk) => {
                            if batch_start.is_none() {
                                batch_start = Some(Instant::now());
                            }
                            pending.extend_from_slice(&chunk);
                            if pending.len() >= OUTPUT_BATCH_MAX_BYTES {
                                let safe = utf8_buf.push(&pending);
                                pending.clear();
                                batch_start = None;
                                process_bytes(&safe);
                            }
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => {
                            if !pending.is_empty() {
                                let safe = utf8_buf.push(&pending);
                                pending.clear();
                                process_bytes(&safe);
                            }
                            batch_start = None;
                        }
                        Err(mpsc::RecvTimeoutError::Disconnected) => {
                            if !pending.is_empty() {
                                let safe = utf8_buf.push(&pending);
                                pending.clear();
                                process_bytes(&safe);
                            }
                            let tail = utf8_buf.flush();
                            process_bytes(&tail);
                            break;
                        }
                    }
                }

                let exit_code = exit_rx.recv_timeout(Duration::from_secs(2)).ok().flatten();
                let subscribers: Vec<ClientWriter> = {
                    if let Ok(mut rt) = hosted.runtime.lock() {
                        rt.status = TerminalSessionStatus::Exited;
                        rt.exit_code = exit_code;
                        rt.attached_clients.values().cloned().collect()
                    } else {
                        Vec::new()
                    }
                };

                let exit_resp = DaemonResponse::Exited {
                    session_id: hosted.session_id.clone(),
                    exit_code,
                };
                for writer in &subscribers {
                    send_to_writer(writer, &exit_resp);
                }

                host_ref.broadcast_sessions_changed();
            });
    }
}

pub fn send_to_writer(writer: &ClientWriter, resp: &DaemonResponse) {
    if let Ok(mut w) = writer.lock() {
        let _ = write_frame(&mut *w, resp);
    }
}

fn terminate_hosted_session(session: &HostedSession) {
    if let Ok(mut w) = session.writer.lock() {
        let _ = w.take();
    }
    if let Ok(mut job_guard) = session.job.lock() {
        if let Some(job) = job_guard.take() {
            terminate_job(&job);
        }
    }
    if let Ok(mut killer) = session.killer.lock() {
        let _ = killer.kill();
    }
    if let Ok(mut master) = session.master.lock() {
        let _ = master.take();
    }
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
