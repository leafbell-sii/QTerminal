/// Bidirectional path translation between Windows, WSL, and Git Bash (MSYS2) formats.
pub struct WslPathTranslator;

impl WslPathTranslator {
    /// Converts a WSL/Linux path to a Windows path.
    /// - `/mnt/c/Users/foo` -> `C:\Users\foo`
    /// - `/home/user/proj` with `distro = Some("Ubuntu")` -> `\\wsl.localhost\Ubuntu\home\user\proj`
    pub fn wsl_to_win(wsl_path: &str, distro: Option<&str>) -> Option<String> {
        let trimmed = wsl_path.trim();
        if trimmed.is_empty() {
            return None;
        }

        // Already a Windows drive path or UNC path.
        if Self::is_windows_drive_path(trimmed) || trimmed.starts_with(r"\\") {
            return Some(trimmed.replace('/', r"\"));
        }

        if !trimmed.starts_with('/') {
            return None;
        }

        // Check `/mnt/<drive>` or `/mnt/<drive>/...`
        if let Some(after_mnt) = trimmed.strip_prefix("/mnt/") {
            let mut chars = after_mnt.chars();
            if let Some(drive) = chars.next().filter(char::is_ascii_alphabetic) {
                let rest = chars.as_str();
                if rest.is_empty() || rest == "/" {
                    return Some(format!(r"{}:\", drive.to_ascii_uppercase()));
                }
                if let Some(sub) = rest.strip_prefix('/') {
                    let sub_win = sub.trim_end_matches('/').replace('/', r"\");
                    if sub_win.is_empty() {
                        return Some(format!(r"{}:\", drive.to_ascii_uppercase()));
                    }
                    return Some(format!(r"{}:\{}", drive.to_ascii_uppercase(), sub_win));
                }
            }
        }

        // Native Linux path inside WSL distro -> \\wsl.localhost\<distro>\...
        let distro = distro.map(str::trim).filter(|d| !d.is_empty())?;
        let rel = trimmed.trim_start_matches('/').trim_end_matches('/');
        if rel.is_empty() {
            Some(format!(r"\\wsl.localhost\{distro}"))
        } else {
            Some(format!(
                r"\\wsl.localhost\{distro}\{}",
                rel.replace('/', r"\")
            ))
        }
    }

    /// Converts a Windows path (drive path or `\\wsl.localhost\<distro>\...`) to a WSL Linux path.
    pub fn win_to_wsl(win_path: &str) -> String {
        let trimmed = win_path.trim();
        if trimmed.starts_with('/') {
            return trimmed.to_string();
        }

        // Handle \\wsl.localhost\<distro>\... or \\wsl$\<distro>\...
        let normalized_slashes = trimmed.replace('/', r"\");
        let lower = normalized_slashes.to_ascii_lowercase();
        for prefix in [r"\\wsl.localhost\", r"\\wsl$\"] {
            if lower.starts_with(prefix) {
                let rest = &normalized_slashes[prefix.len()..];
                if let Some(idx) = rest.find('\\') {
                    let linux_rel = rest[idx + 1..].replace('\\', "/");
                    let linux_rel = linux_rel.trim_end_matches('/');
                    return if linux_rel.is_empty() {
                        "/".to_string()
                    } else {
                        format!("/{linux_rel}")
                    };
                }
                return "/".to_string();
            }
        }

        // Handle <DRIVE>:\... or <DRIVE>:
        if let Some((drive, rest)) = Self::split_drive_path(&normalized_slashes) {
            let lower_drive = drive.to_ascii_lowercase();
            let linux_rel = rest.trim_start_matches('\\').replace('\\', "/");
            let linux_rel = linux_rel.trim_end_matches('/');
            return if linux_rel.is_empty() {
                format!("/mnt/{lower_drive}")
            } else {
                format!("/mnt/{lower_drive}/{linux_rel}")
            };
        }

        normalized_slashes.replace('\\', "/")
    }

    /// Converts a Windows path to a Git Bash (MSYS2) POSIX path (`/c/Users/...`).
    pub fn win_to_git_bash(win_path: &str) -> String {
        let trimmed = win_path.trim();
        if trimmed.starts_with('/') {
            return trimmed.to_string();
        }

        let normalized_slashes = trimmed.replace('/', r"\");
        if let Some((drive, rest)) = Self::split_drive_path(&normalized_slashes) {
            let lower_drive = drive.to_ascii_lowercase();
            let posix_rel = rest.trim_start_matches('\\').replace('\\', "/");
            let posix_rel = posix_rel.trim_end_matches('/');
            return if posix_rel.is_empty() {
                format!("/{lower_drive}")
            } else {
                format!("/{lower_drive}/{posix_rel}")
            };
        }

        normalized_slashes.replace('\\', "/")
    }

    /// Normalizes a Windows path for case-insensitive equality comparison (echo suppression).
    pub fn normalize_win_path_for_compare(path: &str) -> String {
        let mut s = path.trim().replace('/', r"\");
        // Strip trailing backslashes except for drive root `C:\`.
        while s.len() > 3 && s.ends_with('\\') {
            s.pop();
        }
        // Normalize bare `C:` to `C:\`.
        if s.len() == 2 && s.as_bytes()[0].is_ascii_alphabetic() && s.as_bytes()[1] == b':' {
            s.push('\\');
        }
        s.to_ascii_lowercase()
    }

    fn is_windows_drive_path(path: &str) -> bool {
        let bytes = path.as_bytes();
        bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
    }

    fn split_drive_path(path: &str) -> Option<(char, &str)> {
        let bytes = path.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            Some((bytes[0] as char, &path[2..]))
        } else {
            None
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn converts_wsl_mnt_paths_to_windows() {
        assert_eq!(
            WslPathTranslator::wsl_to_win("/mnt/c/Users/dev/proj", Some("Ubuntu")).as_deref(),
            Some(r"C:\Users\dev\proj")
        );
        assert_eq!(
            WslPathTranslator::wsl_to_win("/mnt/d", Some("Ubuntu")).as_deref(),
            Some(r"D:\")
        );
        assert_eq!(
            WslPathTranslator::wsl_to_win("/mnt/d/", None).as_deref(),
            Some(r"D:\")
        );
    }

    #[test]
    fn converts_wsl_native_paths_to_unc() {
        assert_eq!(
            WslPathTranslator::wsl_to_win("/home/user/proj", Some("Ubuntu")).as_deref(),
            Some(r"\\wsl.localhost\Ubuntu\home\user\proj")
        );
        assert_eq!(
            WslPathTranslator::wsl_to_win("/", Some("Ubuntu-24.04")).as_deref(),
            Some(r"\\wsl.localhost\Ubuntu-24.04")
        );
        assert_eq!(WslPathTranslator::wsl_to_win("/home/user", None), None);
    }

    #[test]
    fn converts_windows_paths_to_wsl_and_git_bash() {
        assert_eq!(
            WslPathTranslator::win_to_wsl(r"C:\My Docs\proj"),
            "/mnt/c/My Docs/proj"
        );
        assert_eq!(WslPathTranslator::win_to_wsl(r"D:\"), "/mnt/d");
        assert_eq!(
            WslPathTranslator::win_to_wsl(r"\\wsl.localhost\Ubuntu\home\a b"),
            "/home/a b"
        );
        assert_eq!(
            WslPathTranslator::win_to_wsl(r"\\wsl$\Debian\etc\hosts"),
            "/etc/hosts"
        );
        assert_eq!(
            WslPathTranslator::win_to_git_bash(r"C:\My Docs\it's ok.txt"),
            "/c/My Docs/it's ok.txt"
        );
    }

    #[test]
    fn normalizes_paths_for_echo_comparison() {
        assert_eq!(
            WslPathTranslator::normalize_win_path_for_compare(r"C:\Projects\App\"),
            WslPathTranslator::normalize_win_path_for_compare(r"c:/projects/app")
        );
        assert_eq!(
            WslPathTranslator::normalize_win_path_for_compare("C:"),
            WslPathTranslator::normalize_win_path_for_compare(r"c:\")
        );
    }
}
