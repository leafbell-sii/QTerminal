use std::collections::BTreeMap;

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, ShellKind, ShellProfile, TerminalSpawnRequest,
};

use crate::terminal::wsl_path::WslPathTranslator;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpawnCommandSpec {
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env: BTreeMap<String, String>,
    pub cols: u16,
    pub rows: u16,
}

/// Builds a normalized command specification from a `ShellProfile` and spawn request
/// without shell-init OSC injection.
pub fn build_spawn_command(
    profile: &ShellProfile,
    request: &TerminalSpawnRequest,
) -> AppResult<SpawnCommandSpec> {
    build_spawn_command_with_init(profile, request, None)
}

/// Builds a normalized command specification, optionally injecting non-invasive
/// OSC 9;9 / OSC 7 / OSC 133 shell integration arguments when `request.enable_osc_sync` is true.
pub fn build_spawn_command_with_init(
    profile: &ShellProfile,
    request: &TerminalSpawnRequest,
    init_script_path: Option<&str>,
) -> AppResult<SpawnCommandSpec> {
    if request.cols == 0 || request.rows == 0 {
        return Err(
            AppError::new(AppErrorCode::InvalidArgument, "error.invalidArgument")
                .with_detail("Terminal cols and rows must be greater than zero"),
        );
    }

    let executable = profile.executable.trim().to_string();
    if executable.is_empty() {
        return Err(
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail("Shell profile executable path is empty"),
        );
    }

    let mut args = profile.args.clone();
    let trimmed_cwd = request.cwd.trim();
    let cwd = if trimmed_cwd.is_empty() {
        None
    } else {
        Some(trimmed_cwd.to_string())
    };

    if profile.kind == ShellKind::Wsl {
        if let Some(distro) = &profile.wsl_distro {
            let has_distro_flag = args.iter().any(|arg| arg == "-d" || arg == "--distribution");
            if !has_distro_flag {
                args.push("-d".to_string());
                args.push(distro.clone());
            }
        }
        if let Some(win_cwd) = &cwd {
            let has_cd_flag = args.iter().any(|arg| arg == "--cd");
            if !has_cd_flag {
                args.push("--cd".to_string());
                args.push(win_cwd.clone());
            }
        }
    }

    if request.enable_osc_sync {
        apply_osc_init_args(profile, &mut args, init_script_path);
    }

    let mut env = BTreeMap::new();
    env.insert("TERM".to_string(), "xterm-256color".to_string());
    env.insert("COLORTERM".to_string(), "truecolor".to_string());
    env.insert("QTERMINAL".to_string(), "1".to_string());
    if let Some(distro) = &profile.wsl_distro {
        env.insert("QTERMINAL_WSL_DISTRO".to_string(), distro.clone());
    }

    for (k, v) in &profile.env {
        env.insert(k.clone(), v.clone());
    }
    if let Some(extra) = &request.extra_env {
        for (k, v) in extra {
            env.insert(k.clone(), v.clone());
        }
    }

    Ok(SpawnCommandSpec {
        executable,
        args,
        cwd,
        env,
        cols: request.cols,
        rows: request.rows,
    })
}

fn apply_osc_init_args(
    profile: &ShellProfile,
    args: &mut Vec<String>,
    init_script_path: Option<&str>,
) {
    match profile.kind {
        ShellKind::Pwsh | ShellKind::WindowsPowershell => {
            if let Some(script) = init_script_path {
                let escaped = script.replace('\'', "''");
                if !args.iter().any(|a| a.eq_ignore_ascii_case("-NoExit")) {
                    args.push("-NoExit".to_string());
                }
                args.push("-Command".to_string());
                args.push(format!(". '{escaped}'"));
            }
        }
        ShellKind::Cmd => {
            if !args.iter().any(|a| a.eq_ignore_ascii_case("/K")) {
                args.push("/K".to_string());
                args.push(
                    "prompt $E]9;9;$P$E\\$E]133;A$E\\$P$G$E]133;B$E\\".to_string(),
                );
            }
        }
        ShellKind::GitBash => {
            if let Some(script) = init_script_path {
                let posix = WslPathTranslator::win_to_git_bash(script);
                // Replace `--login` with `--rcfile <init> -i` because bash ignores `--rcfile`
                // when `--login` is passed; our init script sources ~/.bash_profile / ~/.bashrc.
                args.retain(|a| a != "--login" && a != "-l");
                args.push("--rcfile".to_string());
                args.push(posix);
                if !args.iter().any(|a| a == "-i") {
                    args.push("-i".to_string());
                }
            }
        }
        ShellKind::Wsl => {
            if let Some(script) = init_script_path {
                let wsl_script = WslPathTranslator::win_to_wsl(script);
                args.push("--".to_string());
                args.push("bash".to_string());
                args.push("--rcfile".to_string());
                args.push(wsl_script);
                args.push("-i".to_string());
            }
        }
        ShellKind::Custom => {}
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn sample_request(profile_id: &str) -> TerminalSpawnRequest {
        TerminalSpawnRequest {
            shell_profile_id: profile_id.to_string(),
            cwd: r"C:\Projects".to_string(),
            cols: 120,
            rows: 30,
            elevated: false,
            enable_osc_sync: false,
            extra_env: None,
            startup_command: None,
            startup_command_wait_for_prompt: None,
            pane_id: None,
            tab_id: None,
        }
    }

    #[test]
    fn builds_pwsh_command_with_default_and_merged_env() {
        let mut profile_env = BTreeMap::new();
        profile_env.insert("FOO".to_string(), "from_profile".to_string());
        profile_env.insert("TERM".to_string(), "xterm-custom".to_string());

        let profile = ShellProfile {
            id: "auto:pwsh".to_string(),
            name: "PowerShell 7".to_string(),
            kind: ShellKind::Pwsh,
            executable: r"C:\Program Files\PowerShell\7\pwsh.exe".to_string(),
            args: vec!["-NoLogo".to_string()],
            wsl_distro: None,
            env: profile_env,
            default_elevated: false,
            auto_discovered: true,
        };

        let mut req = sample_request("auto:pwsh");
        let mut extra = BTreeMap::new();
        extra.insert("FOO".to_string(), "from_request".to_string());
        req.extra_env = Some(extra);

        let spec = build_spawn_command(&profile, &req).unwrap();
        assert_eq!(spec.executable, r"C:\Program Files\PowerShell\7\pwsh.exe");
        assert_eq!(spec.args, vec!["-NoLogo"]);
        assert_eq!(spec.cwd.as_deref(), Some(r"C:\Projects"));
        assert_eq!(spec.env.get("TERM").map(String::as_str), Some("xterm-custom"));
        assert_eq!(spec.env.get("FOO").map(String::as_str), Some("from_request"));
        assert_eq!(spec.env.get("QTERMINAL").map(String::as_str), Some("1"));
    }

    #[test]
    fn builds_wsl_command_with_distro_and_cd_args() {
        let profile = ShellProfile {
            id: "auto:wsl:Ubuntu".to_string(),
            name: "WSL (Ubuntu)".to_string(),
            kind: ShellKind::Wsl,
            executable: "wsl.exe".to_string(),
            args: vec![],
            wsl_distro: Some("Ubuntu".to_string()),
            env: BTreeMap::new(),
            default_elevated: false,
            auto_discovered: true,
        };

        let spec = build_spawn_command(&profile, &sample_request("auto:wsl:Ubuntu")).unwrap();
        assert_eq!(
            spec.args,
            vec!["-d", "Ubuntu", "--cd", r"C:\Projects"]
        );
    }

    #[test]
    fn rejects_zero_dimensions() {
        let profile = ShellProfile {
            id: "auto:cmd".to_string(),
            name: "CMD".to_string(),
            kind: ShellKind::Cmd,
            executable: "cmd.exe".to_string(),
            args: vec![],
            wsl_distro: None,
            env: BTreeMap::new(),
            default_elevated: false,
            auto_discovered: true,
        };
        let mut req = sample_request("auto:cmd");
        req.cols = 0;

        let err = build_spawn_command(&profile, &req).unwrap_err();
        assert_eq!(err.code, AppErrorCode::InvalidArgument);
    }
}
