use qterminal_protocol::{GitFileStatus, GitStatusEntry};

/// Parses `git status --porcelain=v1 -z -b --ignored=matching -uall` output into
/// `(branch_name, entries)` with Windows-normalized absolute paths joined to `repo_root`.
pub fn parse_git_status_porcelain_v1_z(
    repo_root: &str,
    raw: &[u8],
) -> (Option<String>, Vec<GitStatusEntry>) {
    let trimmed_root = repo_root.trim_end_matches(['\\', '/']);
    let mut branch: Option<String> = None;
    let mut entries = Vec::new();

    let mut tokens = raw.split(|&b| b == 0).peekable();
    while let Some(token) = tokens.next() {
        if token.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(token);

        if let Some(branch_header) = text.strip_prefix("## ") {
            branch = parse_branch_header(branch_header);
            continue;
        }

        let bytes = text.as_bytes();
        if bytes.len() < 4 || bytes[2] != b' ' {
            continue;
        }
        let x = bytes[0];
        let y = bytes[1];
        let rel_path = &text[3..];

        // In porcelain v1 -z, rename/copy records are followed by an extra NUL-terminated original path.
        if matches!(x, b'R' | b'C') || matches!(y, b'R' | b'C') {
            let _orig_path = tokens.next();
        }

        let Some((status, staged, unstaged)) = classify_xy(x, y) else {
            continue;
        };

        let Some(win_path) = join_repo_win_path(trimmed_root, rel_path) else {
            continue;
        };

        entries.push(GitStatusEntry {
            path: win_path,
            status,
            staged,
            unstaged,
        });
    }

    (branch, entries)
}

fn parse_branch_header(header: &str) -> Option<String> {
    let trimmed = header.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix("No commits yet on ") {
        let name = rest.split("...").next().unwrap_or(rest).trim();
        return (!name.is_empty()).then(|| name.to_string());
    }
    if let Some(rest) = trimmed.strip_prefix("Initial commit on ") {
        let name = rest.split("...").next().unwrap_or(rest).trim();
        return (!name.is_empty()).then(|| name.to_string());
    }
    if trimmed.starts_with("HEAD (no branch)") || trimmed == "HEAD" {
        return Some("HEAD (detached)".to_string());
    }
    // Format: `<branch>...<upstream> [ahead N, behind M]` or `<branch>`
    let before_upstream = trimmed.split("...").next().unwrap_or(trimmed).trim();
    let name = before_upstream
        .split_whitespace()
        .next()
        .unwrap_or(before_upstream)
        .trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn classify_xy(x: u8, y: u8) -> Option<(GitFileStatus, bool, bool)> {
    if x == b'?' && y == b'?' {
        return Some((GitFileStatus::Untracked, false, true));
    }
    if x == b'!' && y == b'!' {
        return Some((GitFileStatus::Ignored, false, false));
    }

    let is_conflict = matches!(
        (x, y),
        (b'U', _) | (_, b'U') | (b'A', b'A') | (b'D', b'D')
    );
    if is_conflict {
        return Some((GitFileStatus::Conflicted, true, true));
    }

    let staged = x != b' ' && x != b'?' && x != b'!';
    let unstaged = y != b' ' && y != b'?' && y != b'!';
    if !staged && !unstaged {
        return None;
    }

    // Priority: Modified > Added > Renamed > Deleted
    let status = if x == b'M' || y == b'M' || x == b'T' || y == b'T' {
        GitFileStatus::Modified
    } else if x == b'A' || y == b'A' {
        GitFileStatus::Added
    } else if x == b'R' || y == b'R' || x == b'C' || y == b'C' {
        GitFileStatus::Renamed
    } else if x == b'D' || y == b'D' {
        GitFileStatus::Deleted
    } else {
        GitFileStatus::Modified
    };

    Some((status, staged, unstaged))
}

fn join_repo_win_path(trimmed_root: &str, rel_path: &str) -> Option<String> {
    let cleaned = rel_path.trim_matches('/').trim_matches('\\');
    if cleaned.is_empty() {
        return None;
    }
    let rel_win = cleaned.replace('/', r"\");
    if trimmed_root.is_empty() {
        Some(rel_win)
    } else {
        Some(format!(r"{trimmed_root}\{rel_win}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_branch_and_all_git_status_codes_with_nul_separator() {
        let mut raw = Vec::new();
        raw.extend_from_slice(b"## main...origin/main [ahead 1]\0");
        raw.extend_from_slice(b" M src/app.ts\0");
        raw.extend_from_slice(b"A  src/new.ts\0");
        raw.extend_from_slice(b"MM src/both.ts\0");
        raw.extend_from_slice(b" D src/old.ts\0");
        raw.extend_from_slice(b"R  src/renamed.ts\0src/orig.ts\0");
        raw.extend_from_slice(b"UU src/conflict.ts\0");
        raw.extend_from_slice("?? docs/한글 파일.md\0".as_bytes());
        raw.extend_from_slice(b"!! node_modules/\0");

        let (branch, entries) = parse_git_status_porcelain_v1_z(r"C:\repo\", &raw);
        assert_eq!(branch.as_deref(), Some("main"));
        assert_eq!(entries.len(), 8);

        assert_eq!(entries[0].path, r"C:\repo\src\app.ts");
        assert_eq!(entries[0].status, GitFileStatus::Modified);
        assert!(!entries[0].staged);
        assert!(entries[0].unstaged);

        assert_eq!(entries[1].path, r"C:\repo\src\new.ts");
        assert_eq!(entries[1].status, GitFileStatus::Added);
        assert!(entries[1].staged);
        assert!(!entries[1].unstaged);

        assert_eq!(entries[2].path, r"C:\repo\src\both.ts");
        assert_eq!(entries[2].status, GitFileStatus::Modified);
        assert!(entries[2].staged);
        assert!(entries[2].unstaged);

        assert_eq!(entries[3].path, r"C:\repo\src\old.ts");
        assert_eq!(entries[3].status, GitFileStatus::Deleted);

        assert_eq!(entries[4].path, r"C:\repo\src\renamed.ts");
        assert_eq!(entries[4].status, GitFileStatus::Renamed);

        assert_eq!(entries[5].path, r"C:\repo\src\conflict.ts");
        assert_eq!(entries[5].status, GitFileStatus::Conflicted);

        assert_eq!(entries[6].path, r"C:\repo\docs\한글 파일.md");
        assert_eq!(entries[6].status, GitFileStatus::Untracked);

        assert_eq!(entries[7].path, r"C:\repo\node_modules");
        assert_eq!(entries[7].status, GitFileStatus::Ignored);
    }

    #[test]
    fn parses_unborn_and_detached_branch_headers() {
        let (branch1, _) = parse_git_status_porcelain_v1_z(r"C:\r", b"## No commits yet on develop\0");
        assert_eq!(branch1.as_deref(), Some("develop"));

        let (branch2, _) = parse_git_status_porcelain_v1_z(r"C:\r", b"## HEAD (no branch)\0");
        assert_eq!(branch2.as_deref(), Some("HEAD (detached)"));
    }
}
