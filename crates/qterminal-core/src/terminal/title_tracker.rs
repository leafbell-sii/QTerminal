use qterminal_protocol::PromptState;

use crate::terminal::OscEvent;

const MAX_TITLE_CHARS: usize = 64;
const MAX_LINE_BUF_BYTES: usize = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InputEscState {
    Ground,
    Escape,
    Csi,
    Ss3,
}

/// Pure per-session tracker that derives a human-friendly dynamic tab title from:
/// 1. `OSC 633;E` exact command lines from shell integration (handles history, tab-completion, paste)
/// 2. `OSC 0` / `OSC 2` window title sequences (normalizing known TUI/AI apps & filtering shell boilerplate)
/// 3. Raw foreground input fallback (`on_user_input`, properly skipping CSI/SS3 escape sequences)
///
/// Resets to `None` (UI default `"Terminal"`) when returning to an idle prompt (`OSC 133;D`/`A`).
pub struct TerminalTitleTracker {
    current_title: Option<String>,
    command_title: Option<String>,
    osc_title: Option<String>,
    input_line: Vec<u8>,
    input_esc_state: InputEscState,
    pending_command_title: Option<String>,
}

impl Default for TerminalTitleTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl TerminalTitleTracker {
    pub fn new() -> Self {
        Self {
            current_title: None,
            command_title: None,
            osc_title: None,
            input_line: Vec::with_capacity(128),
            input_esc_state: InputEscState::Ground,
            pending_command_title: None,
        }
    }

    pub fn current_title(&self) -> Option<&str> {
        self.current_title.as_deref()
    }

    /// Feeds raw keystrokes while at an idle prompt so shells without `OSC 633;E` (e.g. CMD)
    /// still recognize launched programs (`claude`, `agy`, `nvim`, etc.) right on Enter.
    pub fn on_user_input(&mut self, data: &[u8], prompt_state: PromptState) -> Option<Option<String>> {
        if prompt_state != PromptState::Idle {
            return None;
        }
        let mut emitted: Option<Option<String>> = None;
        for &b in data {
            match self.input_esc_state {
                InputEscState::Escape => {
                    if b == b'[' {
                        self.input_esc_state = InputEscState::Csi;
                    } else if b == b'O' {
                        self.input_esc_state = InputEscState::Ss3;
                    } else {
                        self.input_esc_state = InputEscState::Ground;
                    }
                    continue;
                }
                InputEscState::Csi => {
                    // CSI final byte is in 0x40..=0x7E (e.g. 'A'..'D', '~')
                    if (0x40..=0x7e).contains(&b) {
                        self.input_esc_state = InputEscState::Ground;
                    }
                    continue;
                }
                InputEscState::Ss3 => {
                    self.input_esc_state = InputEscState::Ground;
                    continue;
                }
                InputEscState::Ground => {}
            }

            match b {
                0x1b => {
                    self.input_esc_state = InputEscState::Escape;
                }
                b'\r' | b'\n' => {
                    let line = String::from_utf8_lossy(&self.input_line).trim().to_string();
                    self.input_line.clear();
                    if let Some(cmd_title) = extract_command_title(&line) {
                        self.pending_command_title = Some(cmd_title.clone());
                        if is_known_app_title(&cmd_title) {
                            self.command_title = Some(cmd_title);
                            if let Some(changed) = self.recompute_title() {
                                emitted = Some(changed);
                            }
                        }
                    } else {
                        self.pending_command_title = None;
                    }
                }
                0x03 | 0x15 => {
                    // Ctrl+C / Ctrl+U clears current line
                    self.input_line.clear();
                    self.pending_command_title = None;
                }
                0x08 | 0x7f => {
                    self.input_line.pop();
                }
                b if b >= 0x20 && self.input_line.len() < MAX_LINE_BUF_BYTES => {
                    self.input_line.push(b);
                }
                _ => {}
            }
        }
        emitted
    }

    /// Processes a live `OscEvent` and returns `Some(next_title)` only when the effective title changed.
    pub fn on_osc_event(&mut self, event: &OscEvent) -> Option<Option<String>> {
        match event {
            OscEvent::CommandLine { command } => {
                self.pending_command_title = None;
                if let Some(cmd_title) = extract_command_title(command) {
                    self.command_title = Some(cmd_title);
                    self.recompute_title()
                } else {
                    None
                }
            }
            OscEvent::TitleChanged { title } => {
                if let Some(normalized) = normalize_osc_title(title) {
                    self.osc_title = Some(normalized);
                } else {
                    // Boilerplate shell title (e.g. `Windows PowerShell`, `C:\...\pwsh.exe`):
                    // clear OSC override, but NEVER wipe an active `command_title` while running!
                    self.osc_title = None;
                }
                self.recompute_title()
            }
            OscEvent::CommandStart => {
                if self.command_title.is_none() {
                    if let Some(cmd_title) = self.pending_command_title.take() {
                        self.command_title = Some(cmd_title);
                        return self.recompute_title();
                    }
                }
                None
            }
            OscEvent::CommandFinished { .. } | OscEvent::PromptStart => {
                self.command_title = None;
                self.osc_title = None;
                self.pending_command_title = None;
                self.input_line.clear();
                self.input_esc_state = InputEscState::Ground;
                self.recompute_title()
            }
            OscEvent::CwdChanged { .. }
            | OscEvent::PromptInputStart
            | OscEvent::Notification { .. }
            | OscEvent::Bell => None,
        }
    }

    fn recompute_title(&mut self) -> Option<Option<String>> {
        let next = match (&self.command_title, &self.osc_title) {
            // If OSC explicitly identified a known TUI/AI app, prefer it (e.g. launched via script/alias)
            (_, Some(osc)) if is_known_app_title(osc) => Some(osc.clone()),
            // If command itself is a known TUI/AI app (e.g. Claude Code, Antigravity, Neovim),
            // keep the canonical app name even if the app emits a folder/file/spinner OSC title.
            (Some(cmd), _) if is_known_app_title(cmd) => Some(cmd.clone()),
            // Otherwise prefer explicit non-boilerplate OSC title, then command title.
            (_, Some(osc)) => Some(osc.clone()),
            (Some(cmd), None) => Some(cmd.clone()),
            (None, None) => None,
        };
        if self.current_title == next {
            None
        } else {
            self.current_title = next.clone();
            Some(next)
        }
    }
}

fn is_known_app_title(title: &str) -> bool {
    matches!(
        title,
        "Antigravity"
            | "Claude Code"
            | "Codex"
            | "Gemini CLI"
            | "OpenCode"
            | "Aider"
            | "Neovim"
            | "Vim"
            | "Helix"
            | "Lazygit"
            | "Yazi"
            | "btop"
            | "htop"
            | "k9s"
            | "SSH"
    )
}

/// Normalizes an `OSC 0/2` window title, returning `None` for boilerplate shell titles.
pub fn normalize_osc_title(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() {
        return None;
    }

    // Strip leading spinner/status glyphs often prefixed by CLI agents (e.g. "✳ Claude Code", "⠋ ...")
    let stripped = cleaned
        .trim_start_matches(|c: char| {
            matches!(
                c,
                '✳' | '⠐' | '⠂' | '⠁' | '⠈' | '⠠' | '⠄' | '⠋' | '⠙' | '⠹' | '⠸' | '⠼' | '⠴' | '⠦'
                    | '⠧' | '⠇' | '⠏' | '●' | '○' | '◆' | '▸' | '▶' | '*' | '·' | ' '
            )
        })
        .trim();
    let candidate = if stripped.is_empty() {
        cleaned.as_str()
    } else {
        stripped
    };

    // Recognize known apps BEFORE boilerplate path checks so `C:\...\nvim.exe`,
    // `C:\...\agy.exe`, `C:\...\claude.exe`, or `C:\repo\main.rs - NVIM` are caught!
    if let Some(app) = match_known_osc_app(candidate) {
        return Some(app.to_string());
    }

    if is_boilerplate_shell_title(candidate) {
        return None;
    }

    // If ConPTY reports a full path to a non-shell executable (e.g. `C:\tools\python.exe`),
    // show its clean executable stem instead of rejecting the path.
    if let Some(stem) = extract_non_shell_exe_stem(candidate) {
        if let Some(mapped) = map_known_app(&stem) {
            return Some(mapped.to_string());
        }
        return Some(truncate_chars(&stem, MAX_TITLE_CHARS));
    }

    Some(truncate_chars(candidate, MAX_TITLE_CHARS))
}

fn match_known_osc_app(candidate: &str) -> Option<&'static str> {
    let lower = candidate.to_ascii_lowercase();
    let without_admin = lower
        .strip_prefix("administrator: ")
        .or_else(|| lower.strip_prefix("관리자: "))
        .unwrap_or(&lower)
        .trim();

    if without_admin.contains("claude code")
        || without_admin == "claude"
        || without_admin.starts_with("claude ")
        || without_admin.starts_with("claude-")
        || without_admin.ends_with(r"\claude.exe")
        || without_admin.ends_with(r"\claude.cmd")
        || without_admin.ends_with("/claude")
    {
        return Some("Claude Code");
    }
    if without_admin.contains("antigravity")
        || without_admin == "agy"
        || without_admin.starts_with("agy ")
        || without_admin.ends_with(r"\agy.exe")
        || without_admin.ends_with(r"\agy.cmd")
        || without_admin.ends_with("/agy")
    {
        return Some("Antigravity");
    }
    if without_admin == "codex"
        || without_admin.starts_with("codex ")
        || without_admin.contains("openai codex")
        || without_admin.ends_with(r"\codex.exe")
        || without_admin.ends_with(r"\codex.cmd")
    {
        return Some("Codex");
    }
    if without_admin == "gemini"
        || without_admin.starts_with("gemini ")
        || without_admin.contains("gemini cli")
        || without_admin.ends_with(r"\gemini.exe")
        || without_admin.ends_with(r"\gemini.cmd")
    {
        return Some("Gemini CLI");
    }
    if without_admin == "opencode"
        || without_admin.starts_with("opencode ")
        || without_admin.ends_with(r"\opencode.exe")
    {
        return Some("OpenCode");
    }
    if without_admin == "aider"
        || without_admin.starts_with("aider ")
        || without_admin.ends_with(r"\aider.exe")
    {
        return Some("Aider");
    }
    if without_admin == "nvim"
        || without_admin == "neovim"
        || without_admin.starts_with("nvim ")
        || without_admin.ends_with(" - nvim")
        || without_admin.ends_with(r"\nvim.exe")
        || without_admin.ends_with("/nvim")
    {
        return Some("Neovim");
    }
    if without_admin == "vim"
        || without_admin.starts_with("vim ")
        || without_admin.ends_with(" - vim")
        || without_admin.ends_with(r"\vim.exe")
    {
        return Some("Vim");
    }
    if without_admin == "lazygit"
        || without_admin.starts_with("lazygit ")
        || without_admin.ends_with(r"\lazygit.exe")
    {
        return Some("Lazygit");
    }
    if without_admin == "hx"
        || without_admin == "helix"
        || without_admin.ends_with(r"\hx.exe")
    {
        return Some("Helix");
    }
    None
}

fn extract_non_shell_exe_stem(candidate: &str) -> Option<String> {
    let trimmed = candidate.trim().trim_matches('"');
    let lower = trimmed.to_ascii_lowercase();
    let without_admin = lower
        .strip_prefix("administrator: ")
        .or_else(|| lower.strip_prefix("관리자: "))
        .unwrap_or(&lower)
        .trim();

    let is_path = without_admin.contains('\\') || without_admin.contains('/');
    if !is_path {
        return None;
    }
    let has_exe_ext = without_admin.ends_with(".exe")
        || without_admin.ends_with(".cmd")
        || without_admin.ends_with(".bat");
    if !has_exe_ext {
        return None;
    }
    let stem = normalize_exe_token(without_admin);
    if matches!(
        stem.as_str(),
        "" | "cmd" | "pwsh" | "powershell" | "bash" | "sh" | "zsh" | "wsl" | "conhost" | "mintty"
    ) {
        return None;
    }
    Some(stem)
}

fn is_boilerplate_shell_title(title: &str) -> bool {
    let lower = title.to_ascii_lowercase();
    let without_admin = lower
        .strip_prefix("administrator: ")
        .or_else(|| lower.strip_prefix("관리자: "))
        .unwrap_or(&lower)
        .trim();

    if matches!(
        without_admin,
        "windows powershell"
            | "powershell"
            | "powershell 7"
            | "pwsh"
            | "pwsh.exe"
            | "powershell.exe"
            | "cmd"
            | "cmd.exe"
            | "command prompt"
            | "명령 프롬프트"
            | "bash"
            | "bash.exe"
            | "sh"
            | "zsh"
            | "wsl"
            | "wsl.exe"
            | "git bash"
            | "terminal"
    ) {
        return true;
    }

    // Paths to shell executables like `C:\Windows\system32\cmd.exe` or `C:\Program Files\PowerShell\7\pwsh.exe`
    if (without_admin.ends_with(r"\cmd.exe")
        || without_admin.ends_with(r"\pwsh.exe")
        || without_admin.ends_with(r"\powershell.exe")
        || without_admin.ends_with(r"\bash.exe")
        || without_admin.ends_with(r"\wsl.exe")
        || without_admin.ends_with(r"\conhost.exe"))
        && (without_admin.contains(':') || without_admin.starts_with('/'))
    {
        return true;
    }

    // Git Bash / MSYS default title: `MINGW64:/c/Users/...`
    if without_admin.starts_with("mingw64:")
        || without_admin.starts_with("mingw32:")
        || without_admin.starts_with("msys:")
    {
        return true;
    }

    // Standard Linux/WSL prompt title: `user@host: /path` or `user@host:~`
    if let Some((left, right)) = without_admin.split_once(':') {
        if left.contains('@')
            && !left.contains(' ')
            && (right.trim_start().starts_with('~') || right.trim_start().starts_with('/'))
        {
            return true;
        }
    }

    // Bare Windows directory path like `C:\Users\dev` (NOT an `.exe` / `.cmd` / `.bat` launcher)
    let bytes = without_admin.as_bytes();
    let looks_like_drive_path = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/');
    looks_like_drive_path
        && !without_admin.ends_with(".exe")
        && !without_admin.ends_with(".cmd")
        && !without_admin.ends_with(".bat")
}

/// Extracts a friendly program title from a shell command line, returning `None` for
/// trivial quick commands (`cd`, `ls`, `dir`, `cls`, `pwd`, etc.) to prevent tab title flicker.
pub fn extract_command_title(line: &str) -> Option<String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    if tokens.is_empty() {
        return None;
    }

    // Skip leading env assignments (`FOO=1`), PowerShell call operator (`&`), `sudo`, `env`, `time`
    let mut idx = 0;
    while idx < tokens.len() {
        let tok = tokens[idx];
        if tok == "&"
            || tok == "."
            || tok.eq_ignore_ascii_case("sudo")
            || tok.eq_ignore_ascii_case("env")
            || tok.eq_ignore_ascii_case("time")
            || (tok.contains('=') && !tok.starts_with('-'))
        {
            idx += 1;
            continue;
        }
        break;
    }

    let raw_cmd = *tokens.get(idx)?;
    let cmd = normalize_exe_token(raw_cmd);
    if cmd.is_empty() {
        return None;
    }

    // Unwrap package runners like `npx @anthropic-ai/claude-code`, `pnpm dlx ...`, `uvx ...`
    if matches!(cmd.as_str(), "npx" | "pnpx" | "bunx" | "uvx") {
        if let Some(pkg) = find_first_non_flag(&tokens[idx + 1..]) {
            if let Some(mapped) = map_known_app(pkg) {
                return Some(mapped.to_string());
            }
            let base = pkg.rsplit('/').next().unwrap_or(pkg);
            return Some(truncate_chars(base, MAX_TITLE_CHARS));
        }
    }
    if cmd == "pnpm" && tokens.get(idx + 1).is_some_and(|t| *t == "dlx") {
        if let Some(pkg) = find_first_non_flag(&tokens[idx + 2..]) {
            if let Some(mapped) = map_known_app(pkg) {
                return Some(mapped.to_string());
            }
        }
    }

    if let Some(mapped) = map_known_app(&cmd) {
        return Some(mapped.to_string());
    }

    if is_trivial_command(&cmd) {
        return None;
    }

    Some(truncate_chars(&cmd, MAX_TITLE_CHARS))
}

fn find_first_non_flag<'a>(tokens: &[&'a str]) -> Option<&'a str> {
    tokens
        .iter()
        .copied()
        .find(|t| !t.starts_with('-') && !t.is_empty())
}

fn normalize_exe_token(raw: &str) -> String {
    let unquoted = raw.trim_matches(|c| c == '"' || c == '\'');
    let base = unquoted
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(unquoted);
    let lower = base.to_ascii_lowercase();
    for suffix in [".exe", ".cmd", ".bat", ".ps1", ".sh"] {
        if let Some(stripped) = lower.strip_suffix(suffix) {
            return stripped.to_string();
        }
    }
    lower
}

fn map_known_app(token: &str) -> Option<&'static str> {
    let lower = token.to_ascii_lowercase();
    let base = lower.rsplit('/').next().unwrap_or(&lower);
    let base = base.split('@').next().unwrap_or(base);
    match base {
        "claude" | "claude-code" => Some("Claude Code"),
        "agy" | "antigravity" => Some("Antigravity"),
        "codex" => Some("Codex"),
        "gemini" | "gemini-cli" => Some("Gemini CLI"),
        "opencode" => Some("OpenCode"),
        "aider" => Some("Aider"),
        "nvim" | "neovim" => Some("Neovim"),
        "vim" | "vi" => Some("Vim"),
        "hx" | "helix" => Some("Helix"),
        "lazygit" => Some("Lazygit"),
        "yazi" => Some("Yazi"),
        "btop" => Some("btop"),
        "htop" => Some("htop"),
        "k9s" => Some("k9s"),
        "ssh" => Some("SSH"),
        _ => None,
    }
}

fn is_trivial_command(cmd: &str) -> bool {
    matches!(
        cmd,
        "cd" | "sl"
            | "set-location"
            | "pushd"
            | "popd"
            | "ls"
            | "ll"
            | "la"
            | "dir"
            | "gci"
            | "get-childitem"
            | "pwd"
            | "gl"
            | "get-location"
            | "cls"
            | "clear"
            | "clear-host"
            | "echo"
            | "write-output"
            | "write-host"
            | "cat"
            | "type"
            | "gc"
            | "get-content"
            | "mkdir"
            | "md"
            | "ni"
            | "new-item"
            | "rm"
            | "del"
            | "ri"
            | "remove-item"
            | "cp"
            | "copy"
            | "mv"
            | "move"
            | "ren"
            | "rename-item"
            | "touch"
            | "set"
            | "export"
            | "unset"
            | "alias"
            | "which"
            | "where"
            | "whoami"
            | "hostname"
            | "date"
            | "exit"
            | "logout"
            | "true"
            | "false"
            | "history"
            | "git"
    )
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        s.chars().take(max_chars).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_known_apps_including_windows_exe_paths_and_nvim_titles() {
        assert_eq!(
            normalize_osc_title("✳ Claude Code - QTerminal").as_deref(),
            Some("Claude Code")
        );
        assert_eq!(
            normalize_osc_title("Antigravity CLI").as_deref(),
            Some("Antigravity")
        );
        assert_eq!(
            normalize_osc_title(r"C:\Program Files\Neovim\bin\nvim.exe").as_deref(),
            Some("Neovim")
        );
        assert_eq!(
            normalize_osc_title(r"C:\Users\dev\repo\main.rs - NVIM").as_deref(),
            Some("Neovim")
        );
        assert_eq!(
            normalize_osc_title(r"C:\Users\dev\AppData\Local\Programs\agy.exe").as_deref(),
            Some("Antigravity")
        );
        assert_eq!(normalize_osc_title(r"C:\WINDOWS\system32\cmd.exe"), None);
        assert_eq!(normalize_osc_title("Administrator: Windows PowerShell"), None);
        assert_eq!(normalize_osc_title("MINGW64:/c/Users/dev"), None);
        assert_eq!(normalize_osc_title("dev@ubuntu: ~/projects"), None);
        assert_eq!(normalize_osc_title(r"C:\Users\dev\projects"), None);
    }

    #[test]
    fn tracks_osc_633_e_tui_and_preserves_app_name_across_conpty_and_folder_osc_titles() {
        let mut tracker = TerminalTitleTracker::new();

        // History-recalled `claude` emitted via OSC 633;E
        let set = tracker.on_osc_event(&OscEvent::CommandLine {
            command: "claude --resume".to_string(),
        });
        assert_eq!(set, Some(Some("Claude Code".to_string())));

        // ConPTY boilerplate shell title MUST NOT wipe out Claude Code
        assert_eq!(
            tracker.on_osc_event(&OscEvent::TitleChanged {
                title: r"C:\Program Files\PowerShell\7\pwsh.exe".to_string(),
            }),
            None
        );
        assert_eq!(tracker.current_title(), Some("Claude Code"));

        // Claude Code emitting folder-name OSC title `✳ 0_11_QTerminal` MUST keep `Claude Code`
        assert_eq!(
            tracker.on_osc_event(&OscEvent::TitleChanged {
                title: "✳ 0_11_QTerminal".to_string(),
            }),
            None
        );
        assert_eq!(tracker.current_title(), Some("Claude Code"));

        // Returning to prompt clears back to None (`Terminal`)
        assert_eq!(
            tracker.on_osc_event(&OscEvent::CommandFinished { exit_code: Some(0) }),
            Some(None)
        );
        assert_eq!(tracker.current_title(), None);
    }

    #[test]
    fn strips_csi_arrow_and_bracketed_paste_sequences_from_raw_input() {
        let mut tracker = TerminalTitleTracker::new();
        // Simulate bracketed paste `\x1b[200~nvim\x1b[201~\r`
        let res = tracker.on_user_input(b"\x1b[200~nvim\x1b[201~\r", PromptState::Idle);
        assert_eq!(res, Some(Some("Neovim".to_string())));

        assert_eq!(tracker.on_osc_event(&OscEvent::PromptStart), Some(None));

        // Simulate Up-arrow escape followed by typing `agy\r`
        let res2 = tracker.on_user_input(b"\x1b[A\x15agy\r", PromptState::Idle);
        assert_eq!(res2, Some(Some("Antigravity".to_string())));
    }

    #[test]
    fn ignores_trivial_commands_and_unwraps_npx() {
        assert_eq!(extract_command_title("ls -la"), None);
        assert_eq!(extract_command_title("cd C:\\Projects"), None);
        assert_eq!(extract_command_title("git status"), None);
        assert_eq!(
            extract_command_title("npx @anthropic-ai/claude-code").as_deref(),
            Some("Claude Code")
        );
        assert_eq!(
            extract_command_title("cargo test --workspace").as_deref(),
            Some("cargo")
        );
    }
}
