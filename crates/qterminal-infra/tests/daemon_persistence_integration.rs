#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::process::Command;
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_core::{PersistentPtyTransportPort, TerminalManager};
use qterminal_infra::{DaemonPipeTransport, LocalConPtyTransport, ShellDiscoveryAdapter};
use qterminal_protocol::{
    AppError, AppErrorCode, PtyStreamEvent, TerminalSessionStatus, TerminalSpawnRequest,
};

fn locate_daemon_exe() -> PathBuf {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let workspace_root = manifest_dir.parent().unwrap().parent().unwrap();
    let candidate = workspace_root
        .join("target")
        .join("debug")
        .join("qterminal-pty-daemon.exe");
    assert!(
        candidate.exists(),
        "qterminal-pty-daemon.exe must be built before running this test (expected at {})",
        candidate.display()
    );
    candidate
}

#[test]
fn daemon_persists_conpty_session_across_client_disconnect_and_reattaches_with_replay() {
    let daemon_exe = locate_daemon_exe();
    let temp = tempfile::tempdir().unwrap();
    let unique = format!(
        "test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    );
    let pipe_name = format!(r"\\.\pipe\qterminal-pty-daemon-{unique}");
    let mutex_name = format!(r"Local\QTerminalPtyDaemon-{unique}");

    let make_transport = || {
        let exe_clone = daemon_exe.clone();
        Arc::new(DaemonPipeTransport::with_pipe_and_launcher(
            temp.path().to_path_buf(),
            pipe_name.clone(),
            mutex_name.clone(),
            Arc::new(move |pipe, dir, mutex| {
                Command::new(&exe_clone)
                    .args([
                        "--pipe",
                        pipe,
                        "--data-dir",
                        &dir.to_string_lossy(),
                        "--mutex",
                        mutex,
                        "--no-dacl",
                        "--idle-exit-secs",
                        "5",
                    ])
                    .spawn()
                    .map_err(|e| {
                        AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                            .with_detail(e.to_string())
                    })?;
                Ok(())
            }),
            None,
        ))
    };

    // === Run 1: Spawn a persistent cmd.exe session ===
    let transport1 = make_transport();
    let manager1 = TerminalManager::new(
        Arc::new(ShellDiscoveryAdapter::new()),
        Arc::new(LocalConPtyTransport::new()),
    )
    .with_persistent_transport(Arc::clone(&transport1) as Arc<dyn PersistentPtyTransportPort>);

    let (tx1, rx1) = mpsc::channel::<PtyStreamEvent>();
    let spawned = manager1
        .spawn(
            TerminalSpawnRequest {
                shell_profile_id: "auto:cmd".to_string(),
                cwd: temp.path().to_string_lossy().into_owned(),
                cols: 100,
                rows: 30,
                elevated: false,
                enable_osc_sync: false,
                extra_env: None,
                startup_command: None,
                startup_command_wait_for_prompt: None,
                pane_id: Some("pane-1".to_string()),
                tab_id: Some("pane-1-tab-1".to_string()),
            },
            Arc::new(move |evt| {
                let _ = tx1.send(evt);
            }),
        )
        .unwrap();

    assert!(spawned.session_id.starts_with("bg-"));
    assert!(spawned.pid > 0);

    manager1
        .write(
            std::slice::from_ref(&spawned.session_id),
            "\x1b[1;1Recho DAEMON_SURVIVED_RESTART\r\n",
        )
        .unwrap();

    let deadline = Instant::now() + Duration::from_secs(10);
    let mut seen_marker = false;
    while Instant::now() < deadline {
        if let Ok(PtyStreamEvent::Output { data_base64 }) =
            rx1.recv_timeout(Duration::from_millis(100))
        {
            if let Ok(raw) = BASE64.decode(&data_base64) {
                let text = String::from_utf8_lossy(&raw);
                if text.contains("DAEMON_SURVIVED_RESTART") {
                    seen_marker = true;
                    break;
                }
            }
        }
    }
    assert!(seen_marker, "expected marker output before disconnect");

    // Simulate QTerminal UI exiting completely (drop manager1 + transport1 without killing session).
    drop(manager1);
    drop(transport1);
    thread::sleep(Duration::from_millis(200));

    // === Run 2: New QTerminal client reconnects to the still-running daemon ===
    let transport2 = make_transport();
    let manager2 = TerminalManager::new(
        Arc::new(ShellDiscoveryAdapter::new()),
        Arc::new(LocalConPtyTransport::new()),
    )
    .with_persistent_transport(Arc::clone(&transport2) as Arc<dyn PersistentPtyTransportPort>);

    let listed = manager2.list_sessions().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].session_id, spawned.session_id);
    assert_eq!(listed[0].pid, spawned.pid);
    assert_eq!(listed[0].status, TerminalSessionStatus::Running);
    assert_eq!(listed[0].pane_id.as_deref(), Some("pane-1"));
    assert_eq!(listed[0].tab_id.as_deref(), Some("pane-1-tab-1"));
    assert!(!listed[0].attached);

    // Re-attach and verify ring-buffer replay contains output from Run 1.
    let (tx2, rx2) = mpsc::channel::<PtyStreamEvent>();
    let attached = manager2
        .attach(
            &spawned.session_id,
            Arc::new(move |evt| {
                let _ = tx2.send(evt);
            }),
        )
        .unwrap();
    assert_eq!(attached.session.session_id, spawned.session_id);
    assert!(attached.session.attached);

    let mut replay_text = String::new();
    let replay_deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < replay_deadline {
        if let Ok(PtyStreamEvent::Output { data_base64 }) =
            rx2.recv_timeout(Duration::from_millis(100))
        {
            if let Ok(raw) = BASE64.decode(&data_base64) {
                replay_text.push_str(&String::from_utf8_lossy(&raw));
                if replay_text.contains("DAEMON_SURVIVED_RESTART") {
                    break;
                }
            }
        }
    }
    assert!(
        replay_text.contains("DAEMON_SURVIVED_RESTART"),
        "expected ring-buffer replay after reconnect, got: {replay_text:?}"
    );

    // Explicitly kill session and confirm it is gone.
    manager2.kill(&spawned.session_id).unwrap();
    let after_kill = manager2.list_sessions().unwrap();
    assert!(after_kill.is_empty());

    transport2.shutdown_daemon();
}
