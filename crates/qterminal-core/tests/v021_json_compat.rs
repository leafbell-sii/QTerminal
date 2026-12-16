#![allow(clippy::unwrap_used)]

use qterminal_protocol::{
    AppSettings, FileColorConfig, KeybindingOverridesFile, Preset, SessionState, WindowStateFile,
};

#[test]
fn deserializes_v021_settings_keybindings_colors_session_window_and_preset_losslessly() {
    let settings_json = r#"{
        "schemaVersion": 2,
        "locale": "ko",
        "theme": "dark",
        "uiDensity": "compact",
        "font": {
            "uiFamily": "Segoe UI Variable, Malgun Gothic, sans-serif",
            "uiSizePx": 13,
            "terminalFamily": "Cascadia Mono, D2Coding, Consolas, monospace",
            "terminalSizePx": 13,
            "terminalLineHeight": 1.2
        },
        "explorer": {
            "showHiddenFiles": true,
            "defaultSortField": "name",
            "defaultSortOrder": "asc",
            "foldersFirst": true,
            "enableFileColorCoding": true,
            "favorites": [
                { "type": "bookmark", "id": "fav-1", "label": "Work", "path": "C:\\Work" }
            ]
        },
        "terminal": {
            "defaultShellProfileId": "auto:pwsh",
            "keepAliveOnSwitchDefault": true,
            "scrollbackLines": 5000,
            "enableOscCwdSync": true,
            "confirmBeforeRunUntrustedStartupCmd": true,
            "cursorStyle": "block",
            "cursorBlink": true
        },
        "startup": {
            "restoreLastSession": true,
            "defaultPresetId": null
        },
        "customShellProfiles": []
    }"#;
    let settings: AppSettings = serde_json::from_str(settings_json).unwrap();
    assert!(settings.explorer.show_hidden_files);
    assert_eq!(settings.explorer.favorites.len(), 1);

    let keybindings_json = r#"{
        "schemaVersion": 1,
        "overrides": { "pane.toggleMode": "Control+Backquote" }
    }"#;
    let kb: KeybindingOverridesFile = serde_json::from_str(keybindings_json).unwrap();
    assert_eq!(
        kb.overrides.get("pane.toggleMode").map(String::as_str),
        Some("Control+Backquote")
    );

    let file_colors_json = r##"{
        "schemaVersion": 2,
        "enabled": true,
        "rules": [
            { "id": "dir", "label": "Folders", "enabled": true, "entryKind": "directory", "extensions": [], "color": "#38bdf8", "bold": true }
        ]
    }"##;
    let fc: FileColorConfig = serde_json::from_str(file_colors_json).unwrap();
    assert_eq!(fc.rules.len(), 1);

    let session_json = r#"{
        "schemaVersion": 2,
        "activeWorkspaceId": "ws-1",
        "workspaces": [{
            "id": "ws-1",
            "name": "세션 1",
            "activePaneId": "pane-1",
            "layout": { "type": "leaf", "paneId": "pane-1" },
            "panes": {
                "pane-1": {
                    "activeTabId": "t-1",
                    "tabs": [{
                        "id": "t-1",
                        "activeView": "explorer",
                        "path": "C:\\Work",
                        "shellProfileId": "auto:pwsh",
                        "elevated": false,
                        "syncLocked": false,
                        "keepAliveOnSwitch": true
                    }]
                }
            }
        }],
        "window": { "width": 1440, "height": 900, "x": 120, "y": 80, "maximized": false }
    }"#;
    let session: SessionState = serde_json::from_str(session_json).unwrap();
    assert_eq!(session.workspaces.len(), 1);

    let window_json = r#"{
        "schemaVersion": 1, "x": 100, "y": 50, "width": 1280, "height": 800, "maximized": false
    }"#;
    let win: WindowStateFile = serde_json::from_str(window_json).unwrap();
    assert_eq!(win.scale_factor_x1000, 1000);

    let preset_json = r#"{
        "schemaVersion": 1,
        "id": "dev",
        "name": "Dev",
        "updatedAtIso": "2026-12-16T00:00:00Z",
        "layout": { "type": "leaf", "paneId": "pane-1" },
        "panes": {},
        "externalApps": []
    }"#;
    let preset: Preset = serde_json::from_str(preset_json).unwrap();
    assert_eq!(preset.id, "dev");
}
