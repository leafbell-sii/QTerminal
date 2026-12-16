use std::fs;
use std::path::{Path, PathBuf};

use qterminal_core::ports::ShellInitPort;
use qterminal_protocol::ShellKind;

const PWSH_INIT_SCRIPT: &str = r#"# QTerminal non-invasive shell integration (PowerShell)
if (-not $global:__qterminal_orig_prompt) {
    $global:__qterminal_orig_prompt = $function:prompt
}
function global:__qterminal_bind_psreadline {
    if ($global:__qterminal_psrl_bound) { return }
    if (Get-Module -Name PSReadLine -ErrorAction SilentlyContinue) {
        $global:__qterminal_psrl_bound = $true
        Set-PSReadLineKeyHandler -Key Enter -ScriptBlock {
            $line = $null
            $cursor = $null
            [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
            if (-not [string]::IsNullOrWhiteSpace($line)) {
                $clean = ($line -replace '[\x00-\x1f;]', ' ').Trim()
                if ($clean.Length -gt 200) { $clean = $clean.Substring(0, 200) }
                [Console]::Write("$([char]27)]633;E;$clean$([char]7)$([char]27)]133;C$([char]7)")
            }
            [Microsoft.PowerShell.PSConsoleReadLine]::AcceptLine()
        }
    }
}
function global:prompt {
    $cmdOk = $?
    $nativeExit = $LASTEXITCODE
    $lastExit = if ($cmdOk) { 0 } elseif ($nativeExit -and $nativeExit -ne 0) { $nativeExit } else { 1 }
    __qterminal_bind_psreadline
    $esc = [char]27
    $bel = [char]7
    $cwd = $ExecutionContext.SessionState.Path.CurrentLocation.ProviderPath
    $out = "$esc]133;D;$lastExit$bel$esc]9;9;`"$cwd`"$bel$esc]133;A$bel"
    if ($global:__qterminal_orig_prompt) {
        $out += (& $global:__qterminal_orig_prompt)
    } else {
        $out += "PS $cwd> "
    }
    $out += "$esc]133;B$bel"
    $global:LASTEXITCODE = $nativeExit
    return $out
}
__qterminal_bind_psreadline
"#;

const GIT_BASH_INIT_SCRIPT: &str = r#"# QTerminal non-invasive shell integration (Git Bash)
[ -f "$HOME/.bash_profile" ] && . "$HOME/.bash_profile"
[ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc"

__qterminal_in_prompt=1
__qterminal_preexec() {
    if [ "${__qterminal_in_prompt:-0}" = "1" ]; then
        return
    fi
    case "$BASH_COMMAND" in
        __qterminal_precmd*|"$PROMPT_COMMAND") return ;;
    esac
    __qterminal_in_prompt=1
    local cmd="${BASH_COMMAND//$'\n'/ }"
    cmd="${cmd//;/ }"
    printf '\033]633;E;%s\007\033]133;C\007' "${cmd:0:200}"
}
__qterminal_precmd() {
    local status=$?
    __qterminal_in_prompt=1
    local win_pwd=""
    if command -v cygpath >/dev/null 2>&1; then
        win_pwd="$(cygpath -w "$PWD")"
    else
        win_pwd="$PWD"
    fi
    printf '\033]133;D;%s\007\033]9;9;"%s"\007\033]133;A\007' "$status" "$win_pwd"
    __qterminal_in_prompt=0
}
if [[ "$PROMPT_COMMAND" != *"__qterminal_precmd"* ]]; then
    PROMPT_COMMAND="__qterminal_precmd${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
PS1="${PS1}\[\033]133;B\007\]"
trap '__qterminal_preexec' DEBUG
"#;

const WSL_BASH_INIT_SCRIPT: &str = r#"# QTerminal non-invasive shell integration (WSL Bash)
[ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc"

__qterminal_urlencode() {
    local str="$1"
    local len=${#str}
    local out=""
    local i c
    for (( i = 0; i < len; i++ )); do
        c="${str:i:1}"
        case "$c" in
            [a-zA-Z0-9.~_/-]) out+="$c" ;;
            *) printf -v hex '%%%02X' "'$c"; out+="$hex" ;;
        esac
    done
    printf '%s' "$out"
}

__qterminal_in_prompt=1
__qterminal_preexec() {
    if [ "${__qterminal_in_prompt:-0}" = "1" ]; then
        return
    fi
    case "$BASH_COMMAND" in
        __qterminal_precmd*|"$PROMPT_COMMAND") return ;;
    esac
    __qterminal_in_prompt=1
    local cmd="${BASH_COMMAND//$'\n'/ }"
    cmd="${cmd//;/ }"
    printf '\033]633;E;%s\007\033]133;C\007' "${cmd:0:200}"
}
__qterminal_precmd() {
    local status=$?
    __qterminal_in_prompt=1
    local distro="${QTERMINAL_WSL_DISTRO:-${WSL_DISTRO_NAME:-Ubuntu}}"
    local encoded
    encoded="$(__qterminal_urlencode "$PWD")"
    printf '\033]133;D;%s\007\033]7;file://wsl/%s%s\007\033]133;A\007' "$status" "$distro" "$encoded"
    __qterminal_in_prompt=0
}
if [[ "$PROMPT_COMMAND" != *"__qterminal_precmd"* ]]; then
    PROMPT_COMMAND="__qterminal_precmd${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
PS1="${PS1}\[\033]133;B\007\]"
trap '__qterminal_preexec' DEBUG
"#;

/// Materializes read-only, non-invasive shell integration scripts under `<DATA_DIR>/shell-init/`.
/// Never touches user dotfiles (`$PROFILE`, `.bashrc`, `.zshrc`).
pub struct ShellInitAdapter {
    init_dir: PathBuf,
}

impl ShellInitAdapter {
    pub fn new(init_dir: PathBuf) -> Self {
        Self { init_dir }
    }

    /// Resolves `<DATA_DIR>/shell-init` following Portable (`portable` / `portable.flag`) or `%APPDATA%\QTerminal`.
    pub fn resolve_default() -> Self {
        let base_dir = resolve_data_dir();
        Self::new(base_dir.join("shell-init"))
    }

    fn write_if_changed(&self, file_name: &str, content: &str) -> Option<String> {
        fs::create_dir_all(&self.init_dir).ok()?;
        let path = self.init_dir.join(file_name);
        let needs_write = match fs::read_to_string(&path) {
            Ok(existing) => existing != content,
            Err(_) => true,
        };
        if needs_write {
            fs::write(&path, content).ok()?;
        }
        Some(path.to_string_lossy().into_owned())
    }
}

impl ShellInitPort for ShellInitAdapter {
    fn ensure_init_script(&self, kind: ShellKind) -> Option<String> {
        match kind {
            ShellKind::Pwsh | ShellKind::WindowsPowershell => {
                self.write_if_changed("init.ps1", PWSH_INIT_SCRIPT)
            }
            ShellKind::GitBash => self.write_if_changed("init-git-bash.sh", GIT_BASH_INIT_SCRIPT),
            ShellKind::Wsl => self.write_if_changed("init-wsl.bash", WSL_BASH_INIT_SCRIPT),
            ShellKind::Cmd | ShellKind::Custom => None,
        }
    }
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if is_portable_dir(dir) {
                return dir.join("data");
            }
        }
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata).join("QTerminal");
    }
    std::env::temp_dir().join("QTerminal")
}

fn is_portable_dir(dir: &Path) -> bool {
    dir.join("portable").exists() || dir.join("portable.flag").exists()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn creates_non_invasive_init_scripts_for_supported_shells() {
        let dir = tempfile::tempdir().unwrap();
        let adapter = ShellInitAdapter::new(dir.path().to_path_buf());

        let ps1 = adapter.ensure_init_script(ShellKind::Pwsh).unwrap();
        assert!(Path::new(&ps1).exists());
        assert!(fs::read_to_string(&ps1).unwrap().contains("9;9;"));

        let git_bash = adapter.ensure_init_script(ShellKind::GitBash).unwrap();
        assert!(Path::new(&git_bash).exists());
        assert!(fs::read_to_string(&git_bash).unwrap().contains("cygpath"));

        let wsl = adapter.ensure_init_script(ShellKind::Wsl).unwrap();
        assert!(Path::new(&wsl).exists());
        assert!(fs::read_to_string(&wsl).unwrap().contains("file://wsl/"));

        assert!(adapter.ensure_init_script(ShellKind::Cmd).is_none());
        assert!(adapter.ensure_init_script(ShellKind::Custom).is_none());
    }
}
