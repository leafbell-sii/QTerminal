#![allow(clippy::unwrap_used)]

use std::fs;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use qterminal_core::{
    ConfigService, ConfigStoragePort, ExternalAppEventSink, ExternalAppLaunchSpec,
    ExternalProcessPort, GracefulCloseResult,
};
use qterminal_infra::{JsonStorageAdapter, ProcessManagerAdapter};
use qterminal_protocol::{
    DuplicatePolicy, ExternalAppStatusChangedEvent, OnPresetSwitchPolicy,
};
use tempfile::TempDir;

#[derive(Default)]
struct RecordingSink {
    events: Mutex<Vec<ExternalAppStatusChangedEvent>>,
}

impl ExternalAppEventSink for RecordingSink {
    fn emit_status_changed(&self, event: ExternalAppStatusChangedEvent) {
        self.events.lock().unwrap().push(event);
    }
}

#[test]
fn resolves_portable_vs_appdata_directories() {
    let tmp = TempDir::new().unwrap();
    let exe_dir = tmp.path().join("exe");
    let appdata_dir = tmp.path().join("appdata");
    fs::create_dir_all(&exe_dir).unwrap();
    fs::create_dir_all(&appdata_dir).unwrap();

    // Default (no portable marker) -> %APPDATA%\QTerminal
    let non_portable = JsonStorageAdapter::resolve_from_dirs(&exe_dir, &appdata_dir);
    assert!(!non_portable.is_portable());
    assert_eq!(
        non_portable.data_dir(),
        appdata_dir.join("QTerminal").to_string_lossy()
    );

    // With `portable.flag` -> <exe_dir>\data
    fs::write(exe_dir.join("portable.flag"), "").unwrap();
    let portable = JsonStorageAdapter::resolve_from_dirs(&exe_dir, &appdata_dir);
    assert!(portable.is_portable());
    assert_eq!(portable.data_dir(), exe_dir.join("data").to_string_lossy());
}

#[test]
fn atomic_write_replaces_content_without_temp_leftovers_and_backs_up_migrations() {
    let tmp = TempDir::new().unwrap();
    let storage = Arc::new(JsonStorageAdapter::with_root(
        tmp.path().to_path_buf(),
        true,
    ));

    storage
        .write_atomic("settings.json", r#"{"schemaVersion":1,"locale":"ko"}"#)
        .unwrap();
    storage
        .write_atomic(
            "keybindings.json",
            r#"{"overrides":{"pane.toggleMode":"Control+Backquote"}}"#,
        )
        .unwrap();

    // No leftover .tmp files
    let leftover_tmp: Vec<_> = fs::read_dir(tmp.path())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains(".tmp."))
        .collect();
    assert!(leftover_tmp.is_empty());

    // Migrating v0 keybindings.json should create keybindings.json.bak.v0
    let service = ConfigService::new(storage.clone());
    let bundle = service.load_all().unwrap();
    assert_eq!(bundle.keybindings.schema_version, 1);
    assert!(tmp.path().join("keybindings.json.bak.v0").exists());
}

#[test]
fn launches_tracks_graceful_timeouts_and_terminates_dummy_process() {
    let sink = Arc::new(RecordingSink::default());
    let manager = ProcessManagerAdapter::new(sink.clone());

    // Launch a lightweight dummy cmd process that stays alive briefly
    let spec = ExternalAppLaunchSpec {
        preset_id: "test-preset".to_string(),
        app_id: "dummy-sleep".to_string(),
        app_name: "Dummy Sleep".to_string(),
        executable: "cmd.exe".to_string(),
        args: vec![
            "/C".to_string(),
            "ping -n 15 127.0.0.1 >nul".to_string(),
        ],
        cwd: None,
        duplicate_policy: DuplicatePolicy::AllowMultiple,
        on_preset_switch: OnPresetSwitchPolicy::Terminate,
    };

    let tracked = manager.launch(spec).unwrap();
    assert!(tracked.running);
    assert!(tracked.pid > 0);
    assert!(manager.is_executable_running("cmd.exe"));

    // A headless cmd.exe has no top-level window -> close_graceful times out without killing
    let graceful = manager.close_graceful(tracked.pid, 200).unwrap();
    assert_eq!(graceful, GracefulCloseResult::TimedOut);

    // Terminate kills it cleanly
    manager.terminate(tracked.pid).unwrap();

    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        let events = sink.events.lock().unwrap();
        if events.iter().any(|e| e.pid == tracked.pid && !e.running) {
            break;
        }
        drop(events);
        std::thread::sleep(Duration::from_millis(50));
    }

    let events = sink.events.lock().unwrap();
    assert!(events.iter().any(|e| e.pid == tracked.pid && e.running));
    assert!(events.iter().any(|e| e.pid == tracked.pid && !e.running));
}
