use qterminal_protocol::{AppError, AppErrorCode, AppResult};

const FORBIDDEN_CHARS: &[char] = &['\\', '/', ':', '*', '?', '"', '<', '>', '|'];

const RESERVED_DEVICE_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Validates a single Windows file or folder name (not a path).
pub fn validate_windows_filename(name: &str) -> AppResult<()> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err(
            AppError::new(AppErrorCode::InvalidArgument, "error.invalidFilename")
                .with_param("name", name),
        );
    }

    if name.ends_with('.') || name.ends_with(' ') {
        return Err(
            AppError::new(AppErrorCode::InvalidArgument, "error.invalidFilename")
                .with_param("name", name),
        );
    }

    if name
        .chars()
        .any(|c| FORBIDDEN_CHARS.contains(&c) || (c as u32) < 0x20)
    {
        return Err(
            AppError::new(AppErrorCode::InvalidArgument, "error.invalidFilename")
                .with_param("name", name),
        );
    }

    let base = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    if RESERVED_DEVICE_NAMES.contains(&base.as_str()) {
        return Err(
            AppError::new(AppErrorCode::InvalidArgument, "error.invalidFilename")
                .with_param("name", name),
        );
    }

    Ok(())
}

/// Normalizes a Windows path for case-insensitive prefix comparison.
pub fn normalize_win_path_key(path: &str) -> String {
    let normalized = path.replace('/', "\\");
    let trimmed = normalized.trim_end_matches('\\');
    if trimmed.len() == 2 && trimmed.ends_with(':') {
        format!("{}\\", trimmed.to_ascii_lowercase())
    } else if trimmed.is_empty() {
        normalized.to_ascii_lowercase()
    } else {
        trimmed.to_ascii_lowercase()
    }
}

/// Returns `true` if `candidate` is equal to `target` or is a descendant of `target`.
pub fn path_is_same_or_descendant(candidate: &str, target: &str) -> bool {
    let cand = normalize_win_path_key(candidate);
    let targ = normalize_win_path_key(target);
    if cand == targ {
        return true;
    }
    if targ.ends_with('\\') {
        cand.starts_with(&targ)
    } else {
        cand.starts_with(&targ) && cand.as_bytes().get(targ.len()) == Some(&b'\\')
    }
}

/// Generates a conflict-free name like `foo (1).txt`, `foo (2).txt`, or `folder (1)`.
pub fn generate_conflict_free_name<F>(original_name: &str, is_dir: bool, mut exists: F) -> String
where
    F: FnMut(&str) -> bool,
{
    if !exists(original_name) {
        return original_name.to_string();
    }

    let (stem, ext) = if is_dir {
        (original_name, "")
    } else {
        match original_name.rfind('.') {
            Some(idx) if idx > 0 => (&original_name[..idx], &original_name[idx..]),
            _ => (original_name, ""),
        }
    };

    for counter in 1_u32..=10_000 {
        let candidate = format!("{stem} ({counter}){ext}");
        if !exists(&candidate) {
            return candidate;
        }
    }

    format!("{stem} (copy){ext}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_windows_filenames() {
        assert!(validate_windows_filename("report.txt").is_ok());
        assert!(validate_windows_filename(".gitignore").is_ok());
        assert!(validate_windows_filename("한글 파일.md").is_ok());

        assert!(validate_windows_filename("").is_err());
        assert!(validate_windows_filename("..").is_err());
        assert!(validate_windows_filename("a:b.txt").is_err());
        assert!(validate_windows_filename("a/b").is_err());
        assert!(validate_windows_filename("CON.txt").is_err());
        assert!(validate_windows_filename("trailing.").is_err());
    }

    #[test]
    fn matches_descendant_paths_case_insensitively() {
        assert!(path_is_same_or_descendant("C:\\Work\\Sub", "c:\\work"));
        assert!(path_is_same_or_descendant("C:\\Work\\", "C:\\work"));
        assert!(!path_is_same_or_descendant("C:\\Workspace", "C:\\Work"));
    }

    #[test]
    fn generates_numbered_conflict_free_names() {
        let existing = ["notes.txt", "notes (1).txt"];
        let name = generate_conflict_free_name("notes.txt", false, |n| existing.contains(&n));
        assert_eq!(name, "notes (2).txt");

        let dotfile = generate_conflict_free_name(".env", false, |n| n == ".env");
        assert_eq!(dotfile, ".env (1)");
    }
}
