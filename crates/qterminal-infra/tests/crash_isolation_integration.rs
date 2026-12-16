#![allow(clippy::unwrap_used, clippy::expect_used, unsafe_code)]

use std::collections::BTreeMap;
use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_core::ports::{PtyEventSink, PtyTransportPort};
use qterminal_core::terminal::SpawnCommandSpec;
use qterminal_core::{ExplorerService, TerminalManager};
use qterminal_infra::terminal::win_pipe_security::{connect_pipe_client, OverlappedPipeIo};
use qterminal_infra::{
    ElevatedPipeTransport, FsAdapter, IconCacheAdapter, LocalConPtyTransport,
    ShellDiscoveryAdapter, WatcherAdapter, WinClipboardAdapter,
};
use qterminal_protocol::{
    read_frame, write_frame, FsDirChangedEvent, HelperRequest, HelperResponse, PtyStreamEvent,
    TerminalSpawnRequest, HELPER_PROTOCOL_VERSION,
};
use tempfile::tempdir;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

fn wait_for_output_substring(
    rx: &mpsc::Receiver<PtyStreamEvent>,
    needle: &str,
    timeout: Duration,
) -> bool {
    let deadline = Instant::now() + timeout;
    let mut accumulated = String::new();
    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(remaining.min(Duration::from_millis(200))) {
            Ok(PtyStreamEvent::Output { data_base64 }) => {
                if let Ok(bytes) = BASE64.decode(data_base64) {
                    accumulated.push_str(&String::from_utf8_lossy(&bytes));
                    if accumulated.contains(needle) {
                        return true;
                    }
                }
            }
            Ok(PtyStreamEvent::Exited { .. }) => break,
            Ok(_) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    false
}

fn wait_for_exit(rx: &mpsc::Receiver<PtyStreamEvent>, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(remaining.min(Duration::from_millis(200))) {
            Ok(PtyStreamEvent::Exited { .. }) => return true,
            Ok(_) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return false,
        }
    }
    false
}

#[test]
fn force_killing_one_shell_does_not_affect_sibling_terminal() {
    let manager = TerminalManager::new(
        Arc::new(ShellDiscoveryAdapter::new()),
        Arc::new(LocalConPtyTransport::new()),
    );

    let (tx1, rx1) = mpsc::channel::<PtyStreamEvent>();
    let (tx2, rx2) = mpsc::channel::<PtyStreamEvent>();

    let req = || TerminalSpawnRequest {
        shell_profile_id: "auto:cmd".to_string(),
        cwd: r"C:\".to_string(),
        cols: 80,
        rows: 24,
        elevated: false,
        enable_osc_sync: false,
        extra_env: None,
        startup_command: None,
        startup_command_wait_for_prompt: Some(false),
        pane_id: None,
        tab_id: None,
    };

    let s1 = manager
        .spawn(
            req(),
            Arc::new(move |ev| {
                let _ = tx1.send(ev);
            }),
        )
        .unwrap();
    let s2 = manager
        .spawn(
            req(),
            Arc::new(move |ev| {
                let _ = tx2.send(ev);
            }),
        )
        .unwrap();

    // Abruptly terminate shell 1 externally via Win32 TerminateProcess (simulating crash / Task Manager kill).
    assert!(s1.pid > 0, "shell 1 must have a valid OS PID");
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, false, s1.pid)
            .expect("OpenProcess(PROCESS_TERMINATE) on child shell");
        TerminateProcess(handle, 137).expect("TerminateProcess on child shell");
        let _ = CloseHandle(handle);
    }

    assert!(
        wait_for_exit(&rx1, Duration::from_secs(10)),
        "force-killed shell 1 should emit Exited event"
    );

    // Sibling shell 2 must still be completely functional (answer ConPTY initial DSR + echo).
    manager
        .write(
            std::slice::from_ref(&s2.session_id),
            "\x1b[1;1Recho SIBLING_STILL_ALIVE\r\n",
        )
        .unwrap();
    assert!(
        wait_for_output_substring(&rx2, "SIBLING_STILL_ALIVE", Duration::from_secs(10)),
        "sibling shell 2 must continue operating after shell 1 crash"
    );

    let _ = manager.kill(&s2.session_id);
}

type DisconnectLog = Arc<Mutex<Vec<(String, Vec<String>)>>>;

#[test]
fn elevated_helper_crash_notifies_sessions_and_recovers_on_next_spawn() {
    let launch_count = Arc::new(AtomicUsize::new(0));
    let launch_count_clone = Arc::clone(&launch_count);
    let disconnected_events: DisconnectLog = Arc::new(Mutex::new(Vec::new()));
    let disconnected_clone = Arc::clone(&disconnected_events);

    let transport = ElevatedPipeTransport::with_custom_launcher(
        Arc::new(move |pipe_name, parent_pid| {
            let attempt = launch_count_clone.fetch_add(1, Ordering::SeqCst) + 1;
            let pipe_name = pipe_name.to_string();
            thread::spawn(move || {
                let pipe = Arc::new(connect_pipe_client(&pipe_name).unwrap());
                let mut reader = OverlappedPipeIo::new(Arc::clone(&pipe)).unwrap();
                let mut writer = OverlappedPipeIo::new(Arc::clone(&pipe)).unwrap();

                write_frame(
                    &mut writer,
                    &HelperRequest::AuthHello {
                        protocol_version: HELPER_PROTOCOL_VERSION,
                        parent_pid,
                    },
                )
                .unwrap();
                let ack: HelperResponse = read_frame(&mut reader).unwrap().unwrap();
                assert_eq!(ack, HelperResponse::AuthAck { ok: true });

                while let Ok(Some(req)) = read_frame::<_, HelperRequest>(&mut reader) {
                    match req {
                        HelperRequest::Spawn { request_id, .. } => {
                            write_frame(
                                &mut writer,
                                &HelperResponse::Spawned {
                                    request_id,
                                    session_id: attempt as u64,
                                    pid: 5000 + attempt as u32,
                                },
                            )
                            .unwrap();
                        }
                        HelperRequest::Write {
                            session_id,
                            data_base64,
                        } => {
                            if attempt == 1 {
                                // Simulate sudden helper crash: drop pipe immediately without Exited.
                                break;
                            }
                            write_frame(
                                &mut writer,
                                &HelperResponse::Output {
                                    session_id,
                                    data_base64,
                                },
                            )
                            .unwrap();
                        }
                        HelperRequest::Shutdown => break,
                        _ => {}
                    }
                }
            });
            Ok(())
        }),
        false,
        Some(Arc::new(move |reason, ids| {
            disconnected_clone.lock().unwrap().push((reason, ids));
        })),
    );

    let make_spec = || SpawnCommandSpec {
        executable: "cmd.exe".to_string(),
        args: vec![],
        cwd: Some(r"C:\".to_string()),
        env: BTreeMap::new(),
        cols: 80,
        rows: 24,
    };

    let (tx1, rx1) = mpsc::channel::<PtyStreamEvent>();
    let sink1: PtyEventSink = Arc::new(move |ev| {
        let _ = tx1.send(ev);
    });
    let session1 = transport.spawn(make_spec(), sink1).unwrap();
    session1.write(b"trigger-crash").unwrap();

    // Affected session must receive Exited { exit_code: None }.
    let exit_evt = rx1.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(exit_evt, PtyStreamEvent::Exited { exit_code: None });

    // Disconnect callback must report the affected session.
    let deadline = Instant::now() + Duration::from_secs(3);
    while disconnected_events.lock().unwrap().is_empty() && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(20));
    }
    let disconnects = disconnected_events.lock().unwrap();
    assert_eq!(disconnects.len(), 1);
    assert_eq!(disconnects[0].1, vec!["elevated-1".to_string()]);
    drop(disconnects);

    // Subsequent spawn must automatically recover by launching a new helper instance.
    let (tx2, rx2) = mpsc::channel::<PtyStreamEvent>();
    let sink2: PtyEventSink = Arc::new(move |ev| {
        let _ = tx2.send(ev);
    });
    let session2 = transport.spawn(make_spec(), sink2).unwrap();
    assert_eq!(session2.pid(), 5002);
    session2.write(b"recovered-ok").unwrap();
    let out_evt = rx2.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        out_evt,
        PtyStreamEvent::Output {
            data_base64: BASE64.encode(b"recovered-ok"),
        }
    );
    assert_eq!(launch_count.load(Ordering::SeqCst), 2);

    transport.shutdown();
}

#[test]
fn external_deletion_of_watched_directory_keeps_explorer_healthy() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let victim = root.join("victim");
    let survivor = root.join("survivor");
    fs::create_dir_all(&victim).unwrap();
    fs::create_dir_all(&survivor).unwrap();

    let events: Arc<Mutex<Vec<FsDirChangedEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let events_clone = Arc::clone(&events);
    let watcher = Arc::new(WatcherAdapter::new(Arc::new(move |evt| {
        events_clone.lock().unwrap().push(evt);
    })));
    let svc = ExplorerService::new(
        Arc::new(FsAdapter::new()),
        Arc::new(WinClipboardAdapter::new()),
        watcher,
        Arc::new(IconCacheAdapter::new()),
    );

    let victim_str = victim.to_string_lossy().to_string();
    let survivor_str = survivor.to_string_lossy().to_string();

    svc.watch_dir("tab-victim", &victim_str).unwrap();
    svc.watch_dir("tab-survivor", &survivor_str).unwrap();

    // Externally delete a subdirectory inside victim and attempt external removal.
    let inner = victim.join("nested");
    fs::create_dir_all(&inner).unwrap();
    fs::write(inner.join("a.txt"), b"data").unwrap();
    fs::remove_dir_all(&inner).unwrap();

    // Unwatch victim cleanly even if its contents vanished externally, then delete victim.
    svc.unwatch_dir("tab-victim").unwrap();
    fs::remove_dir_all(&victim).unwrap();

    // Survivor watcher must remain completely functional and emit events.
    events.lock().unwrap().clear();
    fs::write(survivor.join("alive.txt"), b"ok").unwrap();
    thread::sleep(Duration::from_millis(260));
    let collected = events.lock().unwrap();
    assert!(
        collected.iter().any(|e| e.watch_id == "tab-survivor"),
        "survivor watcher must continue receiving events after sibling watch teardown"
    );
}
