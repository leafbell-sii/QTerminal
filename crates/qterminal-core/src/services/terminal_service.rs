use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, PromptState, PtyStreamEvent, ShellKind, ShellProfile,
    SyncCdReason, TerminalFormatDropPathsResponse, TerminalSpawnRequest, TerminalSpawnResponse,
    TerminalSyncCdResponse,
};

use crate::ports::{
    PtyEventSink, PtySessionHandle, PtyTransportPort, ShellDiscoveryPort, ShellInitPort,
};
use crate::terminal::osc_parser::decode_base64;
use crate::terminal::{
    build_spawn_command_with_init, OscEvent, OscStreamParser, PathEscapeEngine, WslPathTranslator,
};

const ECHO_SUPPRESS_WINDOW: Duration = Duration::from_millis(500);

struct SessionSyncState {
    prompt_state: PromptState,
    echo_suppress: Option<(String, Instant)>,
    last_cwd_norm: Option<String>,
}

struct ManagedSession {
    handle: Arc<dyn PtySessionHandle>,
    shell_kind: ShellKind,
    #[allow(dead_code)]
    elevated: bool,
    sync_state: Arc<Mutex<SessionSyncState>>,
}

pub struct TerminalManager {
    shell_discovery: Arc<dyn ShellDiscoveryPort>,
    local_transport: Arc<dyn PtyTransportPort>,
    elevated_transport: Option<Arc<dyn PtyTransportPort>>,
    shell_init: Option<Arc<dyn ShellInitPort>>,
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
            elevated_transport: None,
            shell_init: None,
            sessions: Arc::new(RwLock::new(HashMap::new())),
            custom_profiles: RwLock::new(Vec::new()),
            next_session_seq: AtomicU64::new(1),
        }
    }

    pub fn with_elevated_transport(mut self, transport: Arc<dyn PtyTransportPort>) -> Self {
        self.elevated_transport = Some(transport);
        self
    }

    pub fn with_shell_init(mut self, shell_init: Arc<dyn ShellInitPort>) -> Self {
        self.shell_init = Some(shell_init);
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

        let profile = self.resolve_profile(&request.shell_profile_id)?;
        let init_script_path = if request.enable_osc_sync {
            self.shell_init
                .as_ref()
                .and_then(|init| init.ensure_init_script(profile.kind))
        } else {
            None
        };
        let spec = build_spawn_command_with_init(&profile, &request, init_script_path.as_deref())?;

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
        }));

        let wrapped_sink = build_event_sink(
            Arc::clone(&self.sessions),
            session_id.clone(),
            Arc::clone(&sync_state),
            profile.wsl_distro.clone(),
            request.enable_osc_sync,
            on_event,
        );

        let handle = transport.spawn(spec, wrapped_sink)?;
        let pid = handle.pid();

        let mut guard = self.sessions.write().map_err(lock_poisoned)?;
        guard.insert(
            session_id.clone(),
            ManagedSession {
                handle,
                shell_kind: profile.kind,
                elevated: request.elevated,
                sync_state,
            },
        );

        Ok(TerminalSpawnResponse {
            session_id,
            pid,
            elevated: request.elevated,
        })
    }

    pub fn write(&self, session_ids: &[String], data: &str) -> AppResult<()> {
        if session_ids.is_empty() || data.is_empty() {
            return Ok(());
        }

        let handles: Vec<(String, Option<Arc<dyn PtySessionHandle>>)> = {
            let guard = self.sessions.read().map_err(lock_poisoned)?;
            session_ids
                .iter()
                .map(|id| (id.clone(), guard.get(id).map(|s| Arc::clone(&s.handle))))
                .collect()
        };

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
            session.handle.kill()?;
        }
        Ok(())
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
}

fn build_event_sink(
    sessions_ref: Arc<RwLock<HashMap<String, ManagedSession>>>,
    session_id: String,
    sync_state: Arc<Mutex<SessionSyncState>>,
    wsl_distro: Option<String>,
    enable_osc_sync: bool,
    on_event: PtyEventSink,
) -> PtyEventSink {
    let parser = Mutex::new(OscStreamParser::new(wsl_distro));
    Arc::new(move |event| {
        let mut derived_events: Vec<PtyStreamEvent> = Vec::new();

        if enable_osc_sync {
            if let PtyStreamEvent::Output { ref data_base64 } = event {
                if let Some(raw_bytes) = decode_base64(data_base64) {
                    if let Ok(mut p) = parser.lock() {
                        for osc in p.push(&raw_bytes) {
                            handle_osc_event(osc, &sync_state, &mut derived_events);
                        }
                    }
                }
            }
        }

        if matches!(event, PtyStreamEvent::Exited { .. }) {
            if let Ok(mut guard) = sessions_ref.write() {
                guard.remove(&session_id);
            }
        }

        on_event(event);
        for derived in derived_events {
            on_event(derived);
        }
    })
}

fn handle_osc_event(
    osc: OscEvent,
    sync_state: &Mutex<SessionSyncState>,
    out: &mut Vec<PtyStreamEvent>,
) {
    let Ok(mut state) = sync_state.lock() else {
        return;
    };

    match osc {
        OscEvent::PromptState(next) => {
            if state.prompt_state != next {
                state.prompt_state = next;
                out.push(PtyStreamEvent::PromptState { state: next });
            }
        }
        OscEvent::CwdChanged { win_path, source } => {
            let norm = WslPathTranslator::normalize_win_path_for_compare(&win_path);
            if let Some((ref expected, ts)) = state.echo_suppress {
                if ts.elapsed() <= ECHO_SUPPRESS_WINDOW && *expected == norm {
                    state.echo_suppress = None;
                    state.last_cwd_norm = Some(norm);
                    return;
                }
                if ts.elapsed() > ECHO_SUPPRESS_WINDOW {
                    state.echo_suppress = None;
                }
            }
            if state.last_cwd_norm.as_deref() == Some(norm.as_str()) {
                return;
            }
            state.last_cwd_norm = Some(norm);
            out.push(PtyStreamEvent::CwdChanged { win_path, source });
        }
    }
}

fn pty_not_found(session_id: &str) -> AppError {
    AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
        .with_param("sessionId", session_id)
}

fn lock_poisoned<T>(_: T) -> AppError {
    AppError::new(AppErrorCode::InternalError, "error.internal")
        .with_detail("Terminal session registry lock poisoned")
}
