use std::env;
use std::fs;
use std::path::PathBuf;

const SIDECARS: &[(&str, &str)] = &[
    (
        "qterminal-elevated-helper-x86_64-pc-windows-msvc.exe",
        "qterminal-elevated-helper.exe",
    ),
    (
        "qterminal-pty-daemon-x86_64-pc-windows-msvc.exe",
        "qterminal-pty-daemon.exe",
    ),
];

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
    let binaries_dir = manifest_dir.join("binaries");
    let profile = env::var("PROFILE").unwrap_or_else(|_| "debug".to_string());

    let _ = fs::create_dir_all(&binaries_dir);

    for (sidecar_file, bin_name) in SIDECARS {
        let sidecar_path = binaries_dir.join(sidecar_file);
        println!(
            "cargo:rerun-if-changed={}",
            sidecar_path.to_string_lossy()
        );

        let workspace_bin = manifest_dir
            .parent()
            .map(|root| root.join("target").join(&profile).join(bin_name));

        if let Some(src) = workspace_bin.as_ref().filter(|p| p.exists()) {
            let needs_copy = match (fs::metadata(src), fs::metadata(&sidecar_path)) {
                (Ok(s), Ok(d)) => s.len() != d.len() || s.modified().ok() > d.modified().ok(),
                _ => true,
            };
            if needs_copy {
                let _ = fs::copy(src, &sidecar_path);
            }
        } else if !sidecar_path.exists() && profile != "release" {
            let _ = fs::write(&sidecar_path, []);
        }
    }

    tauri_build::build();
}
