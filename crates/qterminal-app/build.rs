use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_style("fluent-dark".into());
    if let Err(err) = slint_build::compile_with_config("ui/app.slint", config) {
        panic!("failed to compile ui/app.slint: {err}");
    }

    embed_windows_icon();
}

fn embed_windows_icon() {
    println!("cargo:rerun-if-changed=assets/icons/icon.ico");
    let Ok(manifest_dir) = env::var("CARGO_MANIFEST_DIR") else {
        return;
    };
    let Ok(out_dir) = env::var("OUT_DIR") else {
        return;
    };
    let ico_path = PathBuf::from(&manifest_dir).join("assets/icons/icon.ico");
    if !ico_path.is_file() {
        return;
    }

    let rc_path = PathBuf::from(&out_dir).join("qterminal_icon.rc");
    let res_path = PathBuf::from(&out_dir).join("qterminal_icon.res");
    let escaped = ico_path.to_string_lossy().replace('\\', "\\\\");
    let rc_content = format!("1 ICON \"{escaped}\"\n");
    if fs::write(&rc_path, rc_content).is_err() {
        return;
    }

    let status = Command::new("rc.exe")
        .arg("/nologo")
        .arg("/fo")
        .arg(&res_path)
        .arg(&rc_path)
        .status();

    if let Ok(s) = status {
        if s.success() && res_path.is_file() {
            println!(
                "cargo:rustc-link-arg-bin=qterminal={}",
                res_path.to_string_lossy()
            );
        }
    }
}
