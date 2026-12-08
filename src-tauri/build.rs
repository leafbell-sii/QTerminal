use std::env;
use std::fs;
use std::path::PathBuf;

const SIDECAR_FILE: &str = "qterminal-elevated-helper-x86_64-pc-windows-msvc.exe";
const HELPER_BIN: &str = "qterminal-elevated-helper.exe";

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
    let binaries_dir = manifest_dir.join("binaries");
    let sidecar_path = binaries_dir.join(SIDECAR_FILE);
    let profile = env::var("PROFILE").unwrap_or_else(|_| "debug".to_string());

    println!(
        "cargo:rerun-if-changed={}",
        sidecar_path.to_string_lossy()
    );

    let _ = fs::create_dir_all(&binaries_dir);

    let workspace_bin = manifest_dir
        .parent()
        .map(|root| root.join("target").join(&profile).join(HELPER_BIN));

    if let Some(src) = workspace_bin.as_ref().filter(|p| p.exists()) {
        // Keep sidecar in sync with the freshly built helper binary of the same profile.
        let needs_copy = match (fs::metadata(src), fs::metadata(&sidecar_path)) {
            (Ok(s), Ok(d)) => s.len() != d.len() || s.modified().ok() > d.modified().ok(),
            _ => true,
        };
        if needs_copy {
            let _ = fs::copy(src, &sidecar_path);
        }
    } else if !sidecar_path.exists() && profile != "release" {
        // Allow `cargo check` / `cargo clippy` / `cargo test` on fresh checkouts before
        // `scripts/package-release.ps1` builds the sidecar binary.
        let _ = fs::write(&sidecar_path, []);
    }

    tauri_build::build();
}
