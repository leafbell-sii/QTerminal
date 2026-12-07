use qterminal_protocol::ShellKind;

use crate::terminal::wsl_path::WslPathTranslator;

/// Shell-aware path escaping for Drag & Drop and bidirectional `cd` synchronization.
pub struct PathEscapeEngine;

impl PathEscapeEngine {
    /// Escapes a single Windows path for safe insertion into the target shell.
    pub fn escape_path(shell_kind: ShellKind, win_path: &str) -> String {
        match shell_kind {
            ShellKind::Pwsh | ShellKind::WindowsPowershell => Self::escape_powershell(win_path),
            ShellKind::Cmd => Self::escape_cmd(win_path),
            ShellKind::GitBash => {
                let posix = WslPathTranslator::win_to_git_bash(win_path);
                Self::escape_posix_single_quote(&posix)
            }
            ShellKind::Wsl => {
                let wsl = WslPathTranslator::win_to_wsl(win_path);
                Self::escape_posix_single_quote(&wsl)
            }
            ShellKind::Custom => Self::escape_cmd(win_path),
        }
    }

    /// Formats one or more dropped Windows paths for insertion at the terminal cursor.
    /// Does NOT append `\r` / `\n`; appends a single trailing space for convenient typing.
    pub fn format_drop_paths(shell_kind: ShellKind, win_paths: &[String]) -> String {
        let escaped: Vec<String> = win_paths
            .iter()
            .map(|p| p.trim())
            .filter(|p| !p.is_empty())
            .map(|p| Self::escape_path(shell_kind, p))
            .collect();

        if escaped.is_empty() {
            return String::new();
        }

        let mut out = escaped.join(" ");
        out.push(' ');
        out
    }

    /// Formats a `cd` command (without trailing `\r`) for Explorer -> Terminal sync.
    /// Returns `None` for `ShellKind::Custom` where `cd` syntax is unknown.
    pub fn format_cd_command(shell_kind: ShellKind, win_path: &str) -> Option<String> {
        let trimmed = win_path.trim();
        if trimmed.is_empty() {
            return None;
        }

        match shell_kind {
            ShellKind::Pwsh | ShellKind::WindowsPowershell => {
                let escaped = Self::escape_powershell_always_quoted(trimmed);
                Some(format!("Set-Location -LiteralPath {escaped}"))
            }
            ShellKind::Cmd => {
                let sanitized = trimmed.replace('"', "");
                Some(format!("cd /d \"{sanitized}\""))
            }
            ShellKind::GitBash => {
                let posix = WslPathTranslator::win_to_git_bash(trimmed);
                let escaped = Self::escape_posix_single_quote(&posix);
                Some(format!("cd {escaped}"))
            }
            ShellKind::Wsl => {
                let wsl = WslPathTranslator::win_to_wsl(trimmed);
                let escaped = Self::escape_posix_single_quote(&wsl);
                Some(format!("cd {escaped}"))
            }
            ShellKind::Custom => None,
        }
    }

    fn escape_powershell(path: &str) -> String {
        let needs_quote = path.is_empty()
            || path.chars().any(|c| {
                c.is_whitespace()
                    || matches!(
                        c,
                        '\'' | '"'
                            | '`'
                            | '$'
                            | '&'
                            | '|'
                            | ';'
                            | '('
                            | ')'
                            | '{'
                            | '}'
                            | '['
                            | ']'
                            | '<'
                            | '>'
                            | '#'
                            | ','
                            | '@'
                    )
            });

        if !needs_quote {
            return path.to_string();
        }
        Self::escape_powershell_always_quoted(path)
    }

    fn escape_powershell_always_quoted(path: &str) -> String {
        let doubled = path.replace('\'', "''");
        format!("'{doubled}'")
    }

    fn escape_cmd(path: &str) -> String {
        let needs_quote = path.is_empty()
            || path.chars().any(|c| {
                c.is_whitespace()
                    || matches!(c, '&' | '|' | '<' | '>' | '^' | '(' | ')' | '%' | '"' | ';')
            });

        if !needs_quote {
            return path.to_string();
        }

        let sanitized = path.replace('"', "");
        format!("\"{sanitized}\"")
    }

    fn escape_posix_single_quote(path: &str) -> String {
        let escaped = path.replace('\'', r"'\''");
        format!("'{escaped}'")
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn escapes_powershell_paths() {
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::Pwsh, r"C:\My Docs\it's ok.txt"),
            r"'C:\My Docs\it''s ok.txt'"
        );
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::WindowsPowershell, r"C:\Simple\file.txt"),
            r"C:\Simple\file.txt"
        );
    }

    #[test]
    fn escapes_cmd_paths() {
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::Cmd, r"C:\My Docs\a&b.txt"),
            r#""C:\My Docs\a&b.txt""#
        );
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::Cmd, r"C:\Simple\file.txt"),
            r"C:\Simple\file.txt"
        );
    }

    #[test]
    fn escapes_git_bash_and_wsl_paths() {
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::GitBash, r"C:\My Docs\it's ok.txt"),
            r"'/c/My Docs/it'\''s ok.txt'"
        );
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::Wsl, r"C:\My Docs\it's ok.txt"),
            r"'/mnt/c/My Docs/it'\''s ok.txt'"
        );
        assert_eq!(
            PathEscapeEngine::escape_path(ShellKind::Wsl, r"\\wsl.localhost\Ubuntu\home\a b"),
            "'/home/a b'"
        );
    }

    #[test]
    fn formats_multiple_dropped_paths_with_trailing_space_and_no_newline() {
        let formatted = PathEscapeEngine::format_drop_paths(
            ShellKind::Pwsh,
            &[
                r"C:\Simple\a.txt".to_string(),
                r"C:\My Docs\it's b.txt".to_string(),
            ],
        );
        assert_eq!(formatted, r"C:\Simple\a.txt 'C:\My Docs\it''s b.txt' ");
        assert!(!formatted.contains('\r'));
        assert!(!formatted.contains('\n'));
    }

    #[test]
    fn formats_cd_commands_for_all_shell_kinds() {
        assert_eq!(
            PathEscapeEngine::format_cd_command(ShellKind::Pwsh, r"C:\Work\it's [1]").as_deref(),
            Some(r"Set-Location -LiteralPath 'C:\Work\it''s [1]'")
        );
        assert_eq!(
            PathEscapeEngine::format_cd_command(ShellKind::Cmd, r"D:\My Folder").as_deref(),
            Some(r#"cd /d "D:\My Folder""#)
        );
        assert_eq!(
            PathEscapeEngine::format_cd_command(ShellKind::GitBash, r"C:\My Folder").as_deref(),
            Some("cd '/c/My Folder'")
        );
        assert_eq!(
            PathEscapeEngine::format_cd_command(ShellKind::Wsl, r"\\wsl.localhost\Ubuntu\home\me")
                .as_deref(),
            Some("cd '/home/me'")
        );
        assert_eq!(
            PathEscapeEngine::format_cd_command(ShellKind::Custom, r"C:\Work"),
            None
        );
    }
}
