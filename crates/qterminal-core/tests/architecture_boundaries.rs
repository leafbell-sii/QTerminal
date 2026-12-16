use std::fs;
use std::path::PathBuf;

#[test]
fn qterminal_core_manifest_has_no_ui_or_os_dependencies() {
    let manifest_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
    let manifest = fs::read_to_string(&manifest_path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", manifest_path.display()));

    let forbidden = [
        "slint",
        "winit",
        "tauri",
        "windows",
        "portable-pty",
        "notify",
        "trash",
        "alacritty_terminal",
        "cosmic-text",
    ];

    for crate_name in forbidden {
        assert!(
            !manifest.contains(crate_name),
            "qterminal-core/Cargo.toml must not depend on `{crate_name}`"
        );
    }
}
