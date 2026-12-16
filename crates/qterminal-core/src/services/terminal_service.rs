use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, BackgroundTerminalDto, PromptState, PtyStreamEvent,
    ShellKind, ShellProfile, SyncCdReason, TerminalAttachResponse, TerminalFormatDropPathsResponse,
    TerminalNotificationEvent, TerminalSessionStatus, TerminalSpawnRequest, TerminalSpawnResponse,
    TerminalSyncCdResponse,
};

use crate::ports::{
    PersistentPtyTransportPort, PersistentSpawnMeta, PtyEventSink, PtySessionHandle,
    PtyTransportPort, ShellDiscoveryPort, ShellInitPort,
};
use crate::terminal::osc_parser::decode_base64;
use crate::terminal::{
    build_spawn_command_with_init, OscEvent, OscStreamParser, PathEscapeEngine,
    TerminalActivityTracker, TerminalTitleTracker, WslPathTranslator,
};

pub type TerminalNotificationCallback = Arc<dyn Fn(TerminalNotificationEvent) + Send + Sync>;
pub type SessionClosedCallback = Arc<dyn Fn(&str) + Send + Sync>;

const ECHO_SUPPRESS_WINDOW: Duration = Duration::from_millis(500);

struct SessionSyncState {
    prompt_state: PromptState,
    echo_suppress: Option<(String, Instant)>,
    last_cwd_norm: Option<String>,
    last_cwd: String,
    title: Option<String>,
    status: TerminalSessionStatus,
    exit_code: Option<i32>,
    activity: TerminalActivityTracker,
    title_tracker: TerminalTitleTracker,
}

struct ManagedSession {
    handle: Arc<dyn PtySessionHandle>,
    shell_profile_id: String,
    shell_kind: ShellKind,
    initial_cwd: String,
    elevated: bool,
    persistent: bool,
    created_at_ms: u64,
    pane_id: Option<String>,
    tab_id: Option<String>,
    event_sink: Option<PtyEventSink>,
    sync_state: Arc<Mutex<SessionSyncState>>,
}

pub struct TerminalManager {
    shell_discovery: Arc<dyn ShellDiscoveryPort>,
    local_transport: Arc<dyn PtyTransportPort>,
    persistent_transport: Option<Arc<dyn PersistentPtyTransportPort>>,
    elevated_transport: Option<Arc<dyn PtyTransportPort>>,
    shell_init: Option<Arc<dyn ShellInitPort>>,
    on_notification: Option<TerminalNotificationCallback>,
    on_session_closed: Option<SessionClosedCallback>,
    sessions: Arc<RwLock<HashMap<String, ManagedSession>>>,
    custom_profiles: RwLock<Vec<ShellProfile>>,
    next_session_seq: AtomicU64,
}

impl TerminalManager {
    pub fn new(
        shell_discovery: Arc<dyn ShellDiscoveryPort>,
        local_transport: Arc<dyn PtyTransportPort>,
    ) -> Self {
        Self {
            shell_discovery,
            local_transport,
            persistent_transport: None,
            elevated_transport: None,
            shell_init: None,
            on_notification: None,
            on_session_closed: None,
            sessions: Arc::new(RwLock::new(HashMap::new())),
            custom_profiles: RwLock::new(Vec::new()),
            next_session_seq: AtomicU64::new(1),
        }
    }

    pub fn with_persistent_transport(
        mut self,
        transport: Arc<dyn PersistentPtyTransportPort>,
    ) -> Self {
        self.persistent_transport = Some(transport);
        self
    }

    pub fn with_elevated_transport(mut self, transport: Arc<dyn PtyTransportPort>) -> Self {
        self.elevated_transport = Some(transport);
        self
    }

    pub fn with_shell_init(mut self, shell_init: Arc<dyn ShellInitPort>) -> Self {
        self.shell_init = Some(shell_init);
        self
    }

    pub fn with_notification_callback(mut self, cb: TerminalNotificationCallback) -> Self {
        self.on_notification = Some(cb);
        self
    }

    pub fn with_session_closed_callback(mut self, cb: SessionClosedCallback) -> Self {
        self.on_session_closed = Some(cb);
        self
    }

    pub fn set_custom_profiles(&self, profiles: Vec<ShellProfile>) {
        if let Ok(mut guard) = self.custom_profiles.write() {
            *guard = profiles;
        }
    }

    pub fn list_profiles(&self) -> Vec<ShellProfile> {
        let mut profiles = self.shell_discovery.discover_shells();
        if let Ok(custom) = self.custom_profiles.read() {
            profiles.extend(custom.iter().cloned());
        }
        profiles
    }

    pub fn resolve_profile(&self, profile_id: &str) -> AppResult<ShellProfile> {
        let profiles = self.list_profiles();
        if let Some(found) = profiles.iter().find(|p| p.id == profile_id) {
            return Ok(found.clone());
        }
        let auto_id = format!("auto:{profile_id}");
        if let Some(found) = profiles.iter().find(|p| p.id == auto_id) {
            return Ok(found.clone());
        }
        Err(
            AppError::new(AppErrorCode::NotFound, "error.shellProfileNotFound")
                .with_param("profileId", profile_id),
        )
    }

    pub fn spawn(
        &self,
        request: TerminalSpawnRequest,
        on_event: PtyEventSink,
    ) -> AppResult<TerminalSpawnResponse> {
        let profile = self.resolve_profile(&request.shell_profile_id)?;
        let init_script_path = if request.enable_osc_sync {
            self.shell_init
                .as_ref()
                .and_then(|init| init.ensure_init_script(profile.kind))
        } else {
            None
        };
        let spec = build_spawn_command_with_init(&profile, &request, init_script_path.as_deref())?;

        let created_at_ms = now_unix_ms();

        // Non-elevated sessions use the persistent daemon transport when configured.
        if !request.elevated {
            if let Some(daemon) = &self.persistent_transport {
                let sync_state = Arc::new(Mutex::new(SessionSyncState {
                    prompt_state: PromptState::Idle,
                    echo_suppress: None,
                    last_cwd_norm: if request.cwd.trim().is_empty() {
                        None
                    } else {
                        Some(WslPathTranslator::normalize_win_path_for_compare(
                            &request.cwd,
                        ))
                    },
                    last_cwd: request.cwd.clone(),
                    title: None,
                    status: TerminalSessionStatus::Running,
                    exit_code: None,
                    activity: TerminalActivityTracker::new(profile.kind, created_at_ms),
                    title_tracker: TerminalTitleTracker::new(),
                }));

                let wrapped_sink = build_daemon_event_sink(
                    Arc::clone(&sync_state),
                    None,
                    self.on_session_closed.clone(),
                    on_event,
                );
                let meta = PersistentSpawnMeta {
                    shell_profile_id: profile.id.clone(),
                    shell_kind: profile.kind,
                    wsl_distro: profile.wsl_distro.clone(),
                    enable_osc_sync: request.enable_osc_sync,
                    pane_id: request.pane_id.clone(),
                    tab_id: request.tab_id.clone(),
                };

                let attached = daemon.spawn_persistent(spec, meta, wrapped_sink)?;
                let session_id = attached.info.session_id.clone();
                let pid = attached.info.pid;

                let mut guard = self.sessions.write().map_err(lock_poisoned)?;
                guard.insert(
                    session_id.clone(),
                    ManagedSession {
                        handle: attached.handle,
                        shell_profile_id: profile.id,
                        shell_kind: profile.kind,
                        initial_cwd: attached.info.initial_cwd,
                        elevated: false,
                        persistent: true,
                        created_at_ms: attached.info.created_at_ms,
                        pane_id: attached.info.pane_id,
                        tab_id: attached.info.tab_id,
                        event_sink: None,
                        sync_state,
                    },
                );

                return Ok(TerminalSpawnResponse {
                    session_id,
                    pid,
                    elevated: false,
                });
            }
        }

        let transport: &Arc<dyn PtyTransportPort> = if request.elevated {
            self.elevated_transport.as_ref().ok_or_else(|| {
                AppError::new(
                    AppErrorCode::ElevatedHelperUnavailable,
                    "error.elevatedHelperUnavailable",
                )
            })?
        } else {
            &self.local_transport
        };

        let seq = self.next_session_seq.fetch_add(1, Ordering::Relaxed);
        let session_id = format!("pty-{seq}");

        let sync_state = Arc::new(Mutex::new(SessionSyncState {
            prompt_state: PromptState::Idle,
            echo_suppress: None,
            last_cwd_norm: if request.cwd.trim().is_empty() {
                None
            } else {
                Some(WslPathTranslator::normalize_win_path_for_compare(
                    &request.cwd,
                ))
            },
            last_cwd: request.cwd.clone(),
            title: None,
            status: TerminalSessionStatus::Running,
            exit_code: None,
            activity: TerminalActivityTracker::new(profile.kind, created_at_ms),
            title_tracker: TerminalTitleTracker::new(),
        }));

        let local_event_sink = Arc::clone(&on_event);
        let wrapped_sink = build_event_sink(
            Arc::clone(&self.sessions),
            session_id.clone(),
            profile.kind,
            Arc::clone(&sync_state),
            profile.wsl_distro.clone(),
            request.enable_osc_sync,
            self.on_notification.clone(),
            self.on_session_closed.clone(),
            on_event,
        );

        let handle = transport.spawn(spec, wrapped_sink)?;
        let pid = handle.pid();

        let mut guard = self.sessions.write().map_err(lock_poisoned)?;
        guard.insert(
            session_id.clone(),
            ManagedSession {
                handle,
                shell_profile_id: profile.id,
                shell_kind: profile.kind,
                initial_cwd: request.cwd,
                elevated: request.elevated,
                persistent: false,
                created_at_ms: now_unix_ms(),
                pane_id: request.pane_id,
                tab_id: request.tab_id,
                event_sink: Some(local_event_sink),
                sync_state,
            },
        );

        Ok(TerminalSpawnResponse {
            session_id,
            pid,
            elevated: request.elevated,
        })
    }

    pub fn list_sessions(&self) -> AppResult<Vec<BackgroundTerminalDto>> {
        let mut out = if let Some(daemon) = &self.persistent_transport {
            daemon.list_sessions()?
        } else {
            Vec::new()
        };

        let guard = self.sessions.read().map_err(lock_poisoned)?;
        for (session_id, session) in guard.iter() {
            if session.persistent {
                continue;
            }
            let (cwd, title, prompt_state, status, exit_code) = session
                .sync_state
                .lock()
                .map(|s| {
                    (
                        s.last_cwd.clone(),
                        s.title.clone(),
                        s.prompt_state,
                        s.status,
                        s.exit_code,
                    )
                })
                .unwrap_or_else(|_| {
                    (
                        session.initial_cwd.clone(),
                        None,
                        PromptState::Idle,
                        TerminalSessionStatus::Running,
                        None,
                    )
                });
            out.push(BackgroundTerminalDto {
                session_id: session_id.clone(),
                pid: session.handle.pid(),
                shell_profile_id: session.shell_profile_id.clone(),
                shell_kind: session.shell_kind,
                cwd,
                initial_cwd: session.initial_cwd.clone(),
                elevated: session.elevated,
                status,
                exit_code,
                prompt_state,
                created_at_ms: session.created_at_ms,
                pane_id: session.pane_id.clone(),
                tab_id: session.tab_id.clone(),
                title,
                attached: true,
                persistent: false,
            });
        }

        out.sort_by_key(|s| s.created_at_ms);
        Ok(out)
    }

    pub fn attach(
        &self,
        session_id: &str,
        on_event: PtyEventSink,
    ) -> AppResult<TerminalAttachResponse> {
        let Some(daemon) = &self.persistent_transport else {
            return Err(pty_not_found(session_id));
        };

        let sync_state = Arc::new(Mutex::new(SessionSyncState {
            prompt_state: PromptState::Idle,
            echo_suppress: None,
            last_cwd_norm: None,
            last_cwd: String::new(),
            title: None,
            status: TerminalSessionStatus::Running,
            exit_code: None,
            activity: TerminalActivityTracker::new(ShellKind::Pwsh, now_unix_ms()),
            title_tracker: TerminalTitleTracker::new(),
        }));

        let wrapped_sink = build_daemon_event_sink(
            Arc::clone(&sync_state),
            Some(session_id.to_string()),
            self.on_session_closed.clone(),
            on_event,
        );
        let attached = daemon.attach(session_id, wrapped_sink)?;

        if let Ok(mut s) = sync_state.lock() {
            s.prompt_state = attached.info.prompt_state;
            s.last_cwd = attached.info.cwd.clone();
            if !attached.info.cwd.trim().is_empty() {
                s.last_cwd_norm = Some(WslPathTranslator::normalize_win_path_for_compare(
                    &attached.info.cwd,
                ));
            }
            s.status = attached.info.status;
            s.exit_code = attached.info.exit_code;
            s.title = attached.info.title.clone();
        }

        let mut guard = self.sessions.write().map_err(lock_poisoned)?;
        guard.insert(
            session_id.to_string(),
            ManagedSession {
                handle: attached.handle,
                shell_profile_id: attached.info.shell_profile_id.clone(),
                shell_kind: attached.info.shell_kind,
                initial_cwd: attached.info.initial_cwd.clone(),
                elevated: attached.info.elevated,
                persistent: true,
                created_at_ms: attached.info.created_at_ms,
                pane_id: attached.info.pane_id.clone(),
                tab_id: attached.info.tab_id.clone(),
                event_sink: None,
                sync_state,
            },
        );

        Ok(TerminalAttachResponse {
            session: attached.info,
        })
    }

    pub fn detach(&self, session_id: &str) -> AppResult<()> {
        let was_persistent = {
            let mut guard = self.sessions.write().map_err(lock_poisoned)?;
            if guard.get(session_id).is_some_and(|s| s.persistent) {
                guard.remove(session_id);
                true
            } else {
                false
            }
        };

        if was_persistent || self.persistent_transport.is_some() {
            if let Some(daemon) = &self.persistent_transport {
                daemon.detach(session_id)?;
            }
        }
        Ok(())
    }

    pub fn update_binding(
        &self,
        session_id: &str,
        pane_id: Option<&str>,
        tab_id: Option<&str>,
    ) -> AppResult<()> {
        if let Ok(mut guard) = self.sessions.write() {
            if let Some(session) = guard.get_mut(session_id) {
                session.pane_id = pane_id.map(str::to_string);
                session.tab_id = tab_id.map(str::to_string);
            }
        }
        if let Some(daemon) = &self.persistent_transport {
            let _ = daemon.update_binding(session_id, pane_id, tab_id);
        }
        Ok(())
    }

    /// Hands off a running persistent daemon terminal session to Windows Terminal (`wt.exe`)
    /// so the user can continue working in the exact same live PTY even after closing QTerminal.
    pub fn popout_to_windows_terminal(
        &self,
        session_id: &str,
        title: Option<&str>,
    ) -> AppResult<()> {
        let Some(daemon) = &self.persistent_transport else {
            return Err(AppError::new(
                AppErrorCode::InvalidArgument,
                "error.popoutRequiresPersistent",
            )
            .with_detail("Persistent PTY daemon transport is not configured"));
        };

        // Ensure the session is not a non-persistent (elevated/local) session.
        if let Ok(guard) = self.sessions.read() {
            if let Some(local) = guard.get(session_id) {
                if !local.persistent {
                    return Err(AppError::new(
                        AppErrorCode::InvalidArgument,
                        "error.popoutRequiresPersistent",
                    )
                    .with_detail("Elevated or non-persistent terminals cannot be handed off"));
                }
            }
        }

        daemon.popout_to_windows_terminal(session_id, title)?;
        let _ = self.detach(session_id);
        let _ = self.update_binding(session_id, None, None);
        Ok(())
    }

    pub fn write(&self, session_ids: &[String], data: &str) -> AppResult<()> {
        if session_ids.is_empty() || data.is_empty() {
            return Ok(());
        }

        let mut title_events: Vec<(PtyEventSink, Option<String>)> = Vec::new();
        let handles: Vec<(String, Option<Arc<dyn PtySessionHandle>>)> = {
            let guard = self.sessions.read().map_err(lock_poisoned)?;
            let now = now_unix_ms();
            for id in session_ids {
                if let Some(session) = guard.get(id) {
                    if let Ok(mut st) = session.sync_state.lock() {
                        let ps = st.prompt_state;
                        st.activity.on_user_input(data.as_bytes(), ps, now);
                        if !session.persistent {
                            if let Some(next_title) = st.title_tracker.on_user_input(data.as_bytes(), ps) {
                                st.title = next_title.clone();
                                if let Some(sink) = &session.event_sink {
                                    title_events.push((Arc::clone(sink), next_title));
                                }
                            }
                        }
                    }
                }
            }
            session_ids
                .iter()
                .map(|id| (id.clone(), guard.get(id).map(|s| Arc::clone(&s.handle))))
                .collect()
        };
        for (sink, title) in title_events {
            sink(PtyStreamEvent::TitleChanged { title });
        }

        if handles.len() == 1 {
            let (id, handle) = &handles[0];
            let Some(handle) = handle else {
                return Err(pty_not_found(id));
            };
            return handle.write(data.as_bytes());
        }

        let mut first_error: Option<AppError> = None;
        for (_, maybe_handle) in handles {
            if let Some(handle) = maybe_handle {
                if let Err(err) = handle.write(data.as_bytes()) {
                    if first_error.is_none() {
                        first_error = Some(err);
                    }
                }
            }
        }

        match first_error {
            Some(err) => Err(err),
            None => Ok(()),
        }
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> AppResult<()> {
        if cols == 0 || rows == 0 {
            return Err(
                AppError::new(AppErrorCode::InvalidArgument, "error.invalidArgument")
                    .with_detail("Terminal cols and rows must be greater than zero"),
            );
        }

        let handle = {
            let guard = self.sessions.read().map_err(lock_poisoned)?;
            guard.get(session_id).map(|s| Arc::clone(&s.handle))
        };

        let Some(handle) = handle else {
            return Err(pty_not_found(session_id));
        };

        handle.resize(cols, rows)
    }

    pub fn kill(&self, session_id: &str) -> AppResult<()> {
        let removed = {
            let mut guard = self.sessions.write().map_err(lock_poisoned)?;
            guard.remove(session_id)
        };

        if let Some(session) = removed {
            let res = session.handle.kill();
            if let Some(cb) = &self.on_session_closed {
                cb(session_id);
            }
            return res;
        }

        if let Some(daemon) = &self.persistent_transport {
            let res = daemon.kill_session(session_id);
            if let Some(cb) = &self.on_session_closed {
                cb(session_id);
            }
            return res;
        }
        Ok(())
    }

    pub fn kill_all(&self) -> AppResult<u32> {
        let local_non_persistent: Vec<ManagedSession> = {
            let mut guard = self.sessions.write().map_err(lock_poisoned)?;
            let ids: Vec<String> = guard.keys().cloned().collect();
            let mut removed = Vec::new();
            for id in ids {
                if let Some(session) = guard.remove(&id) {
                    if !session.persistent {
                        removed.push(session);
                    }
                }
            }
            removed
        };

        let mut count = 0u32;
        for session in local_non_persistent {
            if session.handle.kill().is_ok() {
                count += 1;
            }
        }

        if let Some(daemon) = &self.persistent_transport {
            count += daemon.kill_all_sessions()?;
        }

        Ok(count)
    }

    /// Synchronizes a running shell's CWD to `target_win_path` unless a foreground
    /// command is executing (when `force == false`). Records a 500ms echo-suppression token.
    pub fn sync_cd(
        &self,
        session_id: &str,
        target_win_path: &str,
        force: bool,
    ) -> AppResult<TerminalSyncCdResponse> {
        let (handle, shell_kind, sync_state) = {
            let guard = self.sessions.read().map_err(lock_poisoned)?;
            let Some(session) = guard.get(session_id) else {
                return Err(pty_not_found(session_id));
            };
            (
                Arc::clone(&session.handle),
                session.shell_kind,
                Arc::clone(&session.sync_state),
            )
        };

        let Some(cd_cmd) = PathEscapeEngine::format_cd_command(shell_kind, target_win_path) else {
            return Ok(TerminalSyncCdResponse {
                applied: false,
                reason: Some(SyncCdReason::Unsupported),
            });
        };

        {
            let mut state = sync_state.lock().map_err(lock_poisoned)?;
            if !force && state.prompt_state == PromptState::Executing {
                return Ok(TerminalSyncCdResponse {
                    applied: false,
                    reason: Some(SyncCdReason::BusyForeground),
                });
            }
            let norm = WslPathTranslator::normalize_win_path_for_compare(target_win_path);
            state.echo_suppress = Some((norm.clone(), Instant::now()));
            state.last_cwd_norm = Some(norm);
            state.last_cwd = target_win_path.to_string();
        }

        let payload = format!("{cd_cmd}\r");
        handle.write(payload.as_bytes())?;

        Ok(TerminalSyncCdResponse {
            applied: true,
            reason: None,
        })
    }

    /// Formats dropped Windows paths into a shell-specific escaped string (no trailing `\r`).
    pub fn format_drop_paths(
        &self,
        session_id: &str,
        win_paths: &[String],
    ) -> AppResult<TerminalFormatDropPathsResponse> {
        let shell_kind = {
            let guard = self.sessions.read().map_err(lock_poisoned)?;
            let Some(session) = guard.get(session_id) else {
                return Err(pty_not_found(session_id));
            };
            session.shell_kind
        };

        Ok(TerminalFormatDropPathsResponse {
            escaped_text: PathEscapeEngine::format_drop_paths(shell_kind, win_paths),
        })
    }

    pub fn active_session_count(&self) -> usize {
        self.sessions.read().map(|g| g.len()).unwrap_or(0)
    }

    pub fn has_active_elevated_sessions(&self) -> bool {
        let Ok(guard) = self.sessions.read() else {
            return false;
        };
        guard.values().any(|s| {
            s.elevated
                && s.sync_state
                    .lock()
                    .map(|st| st.status == TerminalSessionStatus::Running)
                    .unwrap_or(true)
        })
    }
}

fn build_daemon_event_sink(
    sync_state: Arc<Mutex<SessionSyncState>>,
    session_id: Option<String>,
    on_session_closed: Option<SessionClosedCallback>,
    on_event: PtyEventSink,
) -> PtyEventSink {
    Arc::new(move |event| {
        match &event {
            PtyStreamEvent::PromptState { state: next } => {
                if let Ok(mut st) = sync_state.lock() {
                    st.prompt_state = *next;
                }
            }
            PtyStreamEvent::CwdChanged { win_path, .. } => {
                let norm = WslPathTranslator::normalize_win_path_for_compare(win_path);
                if let Ok(mut st) = sync_state.lock() {
                    if let Some((ref expected, ts)) = st.echo_suppress {
                        if ts.elapsed() <= ECHO_SUPPRESS_WINDOW && *expected == norm {
                            st.echo_suppress = None;
                            st.last_cwd_norm = Some(norm);
                            st.last_cwd = win_path.clone();
                            return;
                        }
                        if ts.elapsed() > ECHO_SUPPRESS_WINDOW {
                            st.echo_suppress = None;
                        }
                    }
                    if st.last_cwd_norm.as_deref() == Some(norm.as_str()) {
                        return;
                    }
                    st.last_cwd_norm = Some(norm);
                    st.last_cwd = win_path.clone();
                }
            }
            PtyStreamEvent::TitleChanged { title } => {
                if let Ok(mut st) = sync_state.lock() {
                    st.title = title.clone();
                }
            }
            PtyStreamEvent::Exited { exit_code } => {
                if let Ok(mut st) = sync_state.lock() {
                    st.status = TerminalSessionStatus::Exited;
                    st.exit_code = *exit_code;
                }
                if let (Some(id), Some(cb)) = (&session_id, &on_session_closed) {
                    cb(id);
                }
            }
            PtyStreamEvent::Output { .. } => {}
        }
        on_event(event);
    })
}

#[allow(clippy::too_many_arguments)]
fn build_event_sink(
    sessions_ref: Arc<RwLock<HashMap<String, ManagedSession>>>,
    session_id: String,
    shell_kind: ShellKind,
    sync_state: Arc<Mutex<SessionSyncState>>,
    wsl_distro: Option<String>,
    enable_osc_sync: bool,
    on_notification: Option<TerminalNotificationCallback>,
    on_session_closed: Option<SessionClosedCallback>,
    on_event: PtyEventSink,
) -> PtyEventSink {
    let parser = Mutex::new(OscStreamParser::new(wsl_distro));
    Arc::new(move |event| {
        let mut derived_events: Vec<PtyStreamEvent> = Vec::new();
        let mut pending_notifications: Vec<TerminalNotificationEvent> = Vec::new();

        if let PtyStreamEvent::Output { ref data_base64 } = event {
            if let Some(raw_bytes) = decode_base64(data_base64) {
                if let Ok(mut p) = parser.lock() {
                    let now = now_unix_ms();
                    for osc in p.push(&raw_bytes) {
                        if let Some(detected) = handle_osc_event(
                            osc,
                            enable_osc_sync,
                            now,
                            &sync_state,
                            &mut derived_events,
                        ) {
                            let (pane_id, tab_id) = sessions_ref
                                .read()
                                .ok()
                                .and_then(|g| {
                                    g.get(&session_id)
                                        .map(|s| (s.pane_id.clone(), s.tab_id.clone()))
                                })
                                .unwrap_or((None, None));
                            let cwd = sync_state
                                .lock()
                                .map(|st| st.last_cwd.clone())
                                .unwrap_or_default();
                            pending_notifications.push(TerminalNotificationEvent {
                                session_id: session_id.clone(),
                                pane_id,
                                tab_id,
                                shell_kind,
                                cwd,
                                kind: detected.kind,
                                exit_code: detected.exit_code,
                                duration_ms: detected.duration_ms,
                                title: detected.title,
                                body: detected.body,
                                timestamp_ms: now,
                            });
                        }
                    }
                }
            }
        }

        if let PtyStreamEvent::Exited { exit_code } = event {
            if let Ok(mut st) = sync_state.lock() {
                st.status = TerminalSessionStatus::Exited;
                st.exit_code = exit_code;
            }
            if let Ok(mut guard) = sessions_ref.write() {
                guard.remove(&session_id);
            }
            if let Some(cb) = &on_session_closed {
                cb(&session_id);
            }
        }

        on_event(event);
        for derived in derived_events {
            on_event(derived);
        }
        if let Some(cb) = &on_notification {
            for notif in pending_notifications {
                cb(notif);
            }
        }
    })
}

fn handle_osc_event(
    osc: OscEvent,
    enable_osc_sync: bool,
    now_ms: u64,
    sync_state: &Mutex<SessionSyncState>,
    out: &mut Vec<PtyStreamEvent>,
) -> Option<crate::terminal::DetectedNotification> {
    let Ok(mut state) = sync_state.lock() else {
        return None;
    };

    let detected = state.activity.on_osc_event(&osc, now_ms);

    if let Some(next_title) = state.title_tracker.on_osc_event(&osc) {
        state.title = next_title.clone();
        out.push(PtyStreamEvent::TitleChanged { title: next_title });
    }

    if let Some(next_prompt) = osc.prompt_state() {
        if state.prompt_state != next_prompt {
            state.prompt_state = next_prompt;
            out.push(PtyStreamEvent::PromptState { state: next_prompt });
        }
    }

    if enable_osc_sync {
        if let OscEvent::CwdChanged { win_path, source } = osc {
            let norm = WslPathTranslator::normalize_win_path_for_compare(&win_path);
            if let Some((ref expected, ts)) = state.echo_suppress {
                if ts.elapsed() <= ECHO_SUPPRESS_WINDOW && *expected == norm {
                    state.echo_suppress = None;
                    state.last_cwd_norm = Some(norm);
                    state.last_cwd = win_path;
                    return detected;
                }
                if ts.elapsed() > ECHO_SUPPRESS_WINDOW {
                    state.echo_suppress = None;
                }
            }
            if state.last_cwd_norm.as_deref() == Some(norm.as_str()) {
                return detected;
            }
            state.last_cwd_norm = Some(norm);
            state.last_cwd = win_path.clone();
            out.push(PtyStreamEvent::CwdChanged { win_path, source });
        }
    }

    detected
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn pty_not_found(session_id: &str) -> AppError {
    AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
        .with_param("sessionId", session_id)
}

fn lock_poisoned<T>(_: T) -> AppError {
    AppError::new(AppErrorCode::InternalError, "error.internal")
        .with_detail("Terminal session registry lock poisoned")
}
