#![allow(clippy::unwrap_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use qterminal_core::ports::{PtyEventSink, PtySessionHandle, PtyTransportPort, ShellDiscoveryPort};
use qterminal_core::services::TerminalManager;
use qterminal_core::terminal::SpawnCommandSpec;
use qterminal_protocol::{
    AppResult, CwdChangeSource, PtyStreamEvent, ShellKind, ShellProfile, SyncCdReason,
    TerminalSpawnRequest,
};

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

fn spawn_req(profile_id: &str, enable_osc_sync: bool, elevated: bool) -> TerminalSpawnRequest {
    TerminalSpawnRequest {
        shell_profile_id: profile_id.to_string(),
        cwd: r"C:\".to_string(),
        cols: 80,
        rows: 24,
        elevated,
        enable_osc_sync,
        extra_env: None,
        startup_command: None,
        startup_command_wait_for_prompt: None,
        pane_id: None,
        tab_id: None,
    }
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 { u32::from(chunk[1]) } else { 0 };
        let b2 = if chunk.len() > 2 { u32::from(chunk[2]) } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[test]
fn spawns_broadcasts_resizes_and_cleans_up_on_exit() {
    let transport = Arc::new(FakeTransport::new());
    let manager = TerminalManager::new(Arc::new(FakeDiscovery), Arc::clone(&transport) as _);

    let noop_sink: PtyEventSink = Arc::new(|_| {});
    let s1 = manager
        .spawn(spawn_req("pwsh", false, false), Arc::clone(&noop_sink))
        .unwrap();
    let s2 = manager
        .spawn(spawn_req("auto:pwsh", false, false), noop_sink)
        .unwrap();
    assert_eq!(manager.active_session_count(), 2);

    manager
        .write(
            &[
                s1.session_id.clone(),
                s2.session_id.clone(),
                "missing".to_string(),
            ],
            "echo hi\r",
        )
        .unwrap();

    manager.resize(&s1.session_id, 132, 40).unwrap();

    {
        let created = transport.created.lock().unwrap();
        assert_eq!(
            created[0].writes.lock().unwrap().as_slice(),
            &[b"echo hi\r".to_vec()]
        );
        assert_eq!(
            created[1].writes.lock().unwrap().as_slice(),
            &[b"echo hi\r".to_vec()]
        );
        assert_eq!(created[0].resizes.lock().unwrap().as_slice(), &[(132, 40)]);
    }

    let sink0 = Arc::clone(&transport.sinks.lock().unwrap()[0]);
    sink0(PtyStreamEvent::Exited { exit_code: Some(0) });
    assert_eq!(manager.active_session_count(), 1);

    manager.kill(&s2.session_id).unwrap();
    assert_eq!(manager.active_session_count(), 0);
    assert!(*transport.created.lock().unwrap()[1].killed.lock().unwrap());
}

#[test]
fn sync_cd_respects_osc_133_busy_foreground_and_suppresses_echo() {
    let transport = Arc::new(FakeTransport::new());
    let manager = TerminalManager::new(Arc::new(FakeDiscovery), Arc::clone(&transport) as _);

    let received = Arc::new(Mutex::new(Vec::<PtyStreamEvent>::new()));
    let received_clone = Arc::clone(&received);
    let sink: PtyEventSink = Arc::new(move |ev| {
        received_clone.lock().unwrap().push(ev);
    });

    let spawned = manager.spawn(spawn_req("auto:pwsh", true, false), sink).unwrap();
    let raw_sink = Arc::clone(&transport.sinks.lock().unwrap()[0]);

    // 1. Shell enters executing state (OSC 133;C) -> sync_cd must NOT write to stdin
    raw_sink(PtyStreamEvent::Output {
        data_base64: encode_base64(b"\x1b]133;C\x07running vim..."),
    });
    let res = manager
        .sync_cd(&spawned.session_id, r"C:\Projects\web", false)
        .unwrap();
    assert!(!res.applied);
    assert_eq!(res.reason, Some(SyncCdReason::BusyForeground));
    assert!(transport.created.lock().unwrap()[0]
        .writes
        .lock()
        .unwrap()
        .is_empty());

    // 2. Shell returns to idle prompt (OSC 133;A) -> sync_cd succeeds
    raw_sink(PtyStreamEvent::Output {
        data_base64: encode_base64(b"\x1b]133;A\x07PS> "),
    });
    let res = manager
        .sync_cd(&spawned.session_id, r"C:\Projects\web", false)
        .unwrap();
    assert!(res.applied);
    assert_eq!(res.reason, None);
    let writes = transport.created.lock().unwrap()[0]
        .writes
        .lock()
        .unwrap()
        .clone();
    assert_eq!(
        writes,
        vec![b"Set-Location -LiteralPath 'C:\\Projects\\web'\r".to_vec()]
    );

    // 3. Immediate OSC 9;9 echo for `C:\Projects\web` is suppressed (no CwdChanged emitted)
    received.lock().unwrap().clear();
    raw_sink(PtyStreamEvent::Output {
        data_base64: encode_base64(b"\x1b]9;9;\"C:\\Projects\\web\"\x07"),
    });
    let events_after_echo = received.lock().unwrap().clone();
    assert!(!events_after_echo
        .iter()
        .any(|e| matches!(e, PtyStreamEvent::CwdChanged { .. })));

    // 4. Subsequent user `cd` to a different directory DOES emit CwdChanged
    received.lock().unwrap().clear();
    raw_sink(PtyStreamEvent::Output {
        data_base64: encode_base64(b"\x1b]9;9;\"C:\\Projects\\api\"\x07"),
    });
    let events_after_user_cd = received.lock().unwrap().clone();
    assert!(events_after_user_cd.contains(&PtyStreamEvent::CwdChanged {
        win_path: r"C:\Projects\api".to_string(),
        source: CwdChangeSource::Osc99,
    }));

    // 5. format_drop_paths uses the session's shell kind
    let drop_res = manager
        .format_drop_paths(&spawned.session_id, &[r"C:\My Docs\a'b.txt".to_string()])
        .unwrap();
    assert_eq!(drop_res.escaped_text, r"'C:\My Docs\a''b.txt' ");
}

#[test]
fn routes_elevated_spawn_to_elevated_transport() {
    let local = Arc::new(FakeTransport::new());
    let elevated = Arc::new(FakeTransport::new());
    let manager = TerminalManager::new(Arc::new(FakeDiscovery), Arc::clone(&local) as _)
        .with_elevated_transport(Arc::clone(&elevated) as _);

    let noop_sink: PtyEventSink = Arc::new(|_| {});
    let resp = manager
        .spawn(spawn_req("auto:pwsh", false, true), noop_sink)
        .unwrap();
    assert!(resp.elevated);
    assert_eq!(local.created.lock().unwrap().len(), 0);
    assert_eq!(elevated.created.lock().unwrap().len(), 1);
}
