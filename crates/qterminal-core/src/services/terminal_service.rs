use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, PtyStreamEvent, ShellKind, ShellProfile,
    TerminalSpawnRequest, TerminalSpawnResponse,
};

use crate::ports::{PtyEventSink, PtySessionHandle, PtyTransportPort, ShellDiscoveryPort};
use crate::terminal::build_spawn_command;

struct ManagedSession {
    handle: Arc<dyn PtySessionHandle>,
    #[allow(dead_code)]
    shell_kind: ShellKind,
    #[allow(dead_code)]
    elevated: bool,
}

pub struct TerminalManager {
    shell_discovery: Arc<dyn ShellDiscoveryPort>,
    local_transport: Arc<dyn PtyTransportPort>,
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
            sessions: Arc::new(RwLock::new(HashMap::new())),
            custom_profiles: RwLock::new(Vec::new()),
            next_session_seq: AtomicU64::new(1),
        }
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
        // Convenience fallback for shorthand IDs like "pwsh" -> "auto:pwsh"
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
        if request.elevated {
            return Err(AppError::new(
                AppErrorCode::ElevatedHelperUnavailable,
                "error.elevatedHelperUnavailable",
            )
            .with_detail("Elevated helper transport is scheduled for Phase 4"));
        }

        let profile = self.resolve_profile(&request.shell_profile_id)?;
        let spec = build_spawn_command(&profile, &request)?;

        let seq = self.next_session_seq.fetch_add(1, Ordering::Relaxed);
        let session_id = format!("pty-{seq}");

        let sessions_ref = Arc::clone(&self.sessions);
        let session_id_for_exit = session_id.clone();
        let wrapped_sink: PtyEventSink = Arc::new(move |event| {
            let is_exit = matches!(event, PtyStreamEvent::Exited { .. });
            if is_exit {
                if let Ok(mut guard) = sessions_ref.write() {
                    guard.remove(&session_id_for_exit);
                }
            }
            on_event(event);
        });

        let handle = self.local_transport.spawn(spec, wrapped_sink)?;
        let pid = handle.pid();

        let mut guard = self.sessions.write().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail("Terminal session registry lock poisoned")
        })?;
        guard.insert(
            session_id.clone(),
            ManagedSession {
                handle,
                shell_kind: profile.kind,
                elevated: request.elevated,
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
            let guard = self.sessions.read().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail("Terminal session registry lock poisoned")
            })?;
            session_ids
                .iter()
                .map(|id| (id.clone(), guard.get(id).map(|s| Arc::clone(&s.handle))))
                .collect()
        };

        // Single-session write must report PTY_NOT_FOUND; multi-session broadcast
        // skips already-closed sessions while continuing to deliver to live ones.
        if handles.len() == 1 {
            let (id, handle) = &handles[0];
            let Some(handle) = handle else {
                return Err(
                    AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                        .with_param("sessionId", id),
                );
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
            let guard = self.sessions.read().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail("Terminal session registry lock poisoned")
            })?;
            guard.get(session_id).map(|s| Arc::clone(&s.handle))
        };

        let Some(handle) = handle else {
            return Err(
                AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                    .with_param("sessionId", session_id),
            );
        };

        handle.resize(cols, rows)
    }

    pub fn kill(&self, session_id: &str) -> AppResult<()> {
        let removed = {
            let mut guard = self.sessions.write().map_err(|_| {
                AppError::new(AppErrorCode::InternalError, "error.internal")
                    .with_detail("Terminal session registry lock poisoned")
            })?;
            guard.remove(session_id)
        };

        if let Some(session) = removed {
            session.handle.kill()?;
        }
        Ok(())
    }

    pub fn active_session_count(&self) -> usize {
        self.sessions.read().map(|g| g.len()).unwrap_or(0)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    use super::*;
    use crate::terminal::SpawnCommandSpec;

    struct FakeDiscovery;

    impl ShellDiscoveryPort for FakeDiscovery {
        fn discover_shells(&self) -> Vec<ShellProfile> {
            vec![ShellProfile {
                id: "auto:pwsh".to_string(),
                name: "PowerShell 7".to_string(),
                kind: ShellKind::Pwsh,
                executable: "pwsh.exe".to_string(),
                args: vec!["-NoLogo".to_string()],
                wsl_distro: None,
                env: BTreeMap::new(),
                default_elevated: false,
                auto_discovered: true,
            }]
        }
    }

    struct FakeSession {
        pid: u32,
        writes: Mutex<Vec<Vec<u8>>>,
        resizes: Mutex<Vec<(u16, u16)>>,
        killed: Mutex<bool>,
    }

    impl FakeSession {
        fn new(pid: u32) -> Self {
            Self {
                pid,
                writes: Mutex::new(Vec::new()),
                resizes: Mutex::new(Vec::new()),
                killed: Mutex::new(false),
            }
        }
    }

    impl PtySessionHandle for FakeSession {
        fn pid(&self) -> u32 {
            self.pid
        }

        fn write(&self, data: &[u8]) -> AppResult<()> {
            self.writes.lock().unwrap().push(data.to_vec());
            Ok(())
        }

        fn resize(&self, cols: u16, rows: u16) -> AppResult<()> {
            self.resizes.lock().unwrap().push((cols, rows));
            Ok(())
        }

        fn kill(&self) -> AppResult<()> {
            *self.killed.lock().unwrap() = true;
            Ok(())
        }
    }

    struct FakeTransport {
        created: Mutex<Vec<Arc<FakeSession>>>,
        sinks: Mutex<Vec<PtyEventSink>>,
    }

    impl FakeTransport {
        fn new() -> Self {
            Self {
                created: Mutex::new(Vec::new()),
                sinks: Mutex::new(Vec::new()),
            }
        }
    }

    impl PtyTransportPort for FakeTransport {
        fn spawn(
            &self,
            _spec: SpawnCommandSpec,
            on_event: PtyEventSink,
        ) -> AppResult<Arc<dyn PtySessionHandle>> {
            let mut created = self.created.lock().unwrap();
            let session = Arc::new(FakeSession::new(1000 + created.len() as u32));
            created.push(Arc::clone(&session));
            self.sinks.lock().unwrap().push(on_event);
            Ok(session)
        }
    }

    fn spawn_req(profile_id: &str) -> TerminalSpawnRequest {
        TerminalSpawnRequest {
            shell_profile_id: profile_id.to_string(),
            cwd: r"C:\".to_string(),
            cols: 80,
            rows: 24,
            elevated: false,
            enable_osc_sync: false,
            extra_env: None,
            startup_command: None,
            startup_command_wait_for_prompt: None,
        }
    }

    #[test]
    fn spawns_broadcasts_resizes_and_cleans_up_on_exit() {
        let transport = Arc::new(FakeTransport::new());
        let manager = TerminalManager::new(Arc::new(FakeDiscovery), Arc::clone(&transport) as _);

        let noop_sink: PtyEventSink = Arc::new(|_| {});
        let s1 = manager.spawn(spawn_req("pwsh"), Arc::clone(&noop_sink)).unwrap();
        let s2 = manager.spawn(spawn_req("auto:pwsh"), noop_sink).unwrap();
        assert_eq!(manager.active_session_count(), 2);

        // Broadcast write delivers to both sessions even if an unknown ID is mixed in.
        manager
            .write(
                &[s1.session_id.clone(), s2.session_id.clone(), "missing".to_string()],
                "echo hi\r",
            )
            .unwrap();

        manager.resize(&s1.session_id, 132, 40).unwrap();

        {
            let created = transport.created.lock().unwrap();
            assert_eq!(created[0].writes.lock().unwrap().as_slice(), &[b"echo hi\r".to_vec()]);
            assert_eq!(created[1].writes.lock().unwrap().as_slice(), &[b"echo hi\r".to_vec()]);
            assert_eq!(created[0].resizes.lock().unwrap().as_slice(), &[(132, 40)]);
        }

        // Exited event automatically removes session from registry.
        let sink0 = Arc::clone(&transport.sinks.lock().unwrap()[0]);
        sink0(PtyStreamEvent::Exited { exit_code: Some(0) });
        assert_eq!(manager.active_session_count(), 1);

        // Explicit kill removes remaining session and invokes handle.kill().
        manager.kill(&s2.session_id).unwrap();
        assert_eq!(manager.active_session_count(), 0);
        assert!(*transport.created.lock().unwrap()[1].killed.lock().unwrap());
    }
}
