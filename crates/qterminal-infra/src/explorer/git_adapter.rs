use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use qterminal_core::{normalize_win_path_key, parse_git_status_porcelain_v1_z, GitStatusPort};
use qterminal_protocol::{AppResult, GitDirStatusDto};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CACHE_TTL: Duration = Duration::from_millis(400);

struct CachedGitStatus {
    fetched_at: Instant,
    dto: GitDirStatusDto,
}

/// Windows Git CLI adapter implementing `GitStatusPort`.
/// Performs a fast filesystem `.git` ancestor check before spawning `git.exe` so non-Git
/// folders incur zero subprocess overhead, and caches per-repo results for 400ms to
/// coalesce simultaneous requests from multiple split panes viewing the same repository.
pub struct GitCliAdapter {
    cache: Mutex<HashMap<String, CachedGitStatus>>,
}

impl Default for GitCliAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl GitCliAdapter {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
        }
    }

    fn find_git_ancestor(start: &Path) -> Option<PathBuf> {
        let mut current = if start.is_file() {
            start.parent()?.to_path_buf()
        } else {
            start.to_path_buf()
        };
        loop {
            if current.join(".git").exists() {
                return Some(current);
            }
            if !current.pop() {
                return None;
            }
        }
    }

    fn query_repo_status(dir: &Path, fallback_root: &Path) -> GitDirStatusDto {
        // Resolve canonical repo top-level (handles worktrees/symlinks cleanly)
        let repo_root = Command::new("git")
            .creation_flags(CREATE_NO_WINDOW)
            .arg("-C")
            .arg(dir)
            .args(["rev-parse", "--show-toplevel"])
            .output()
            .ok()
            .filter(|out| out.status.success())
            .map(|out| String::from_utf8_lossy(&out.stdout).trim().replace('/', r"\"))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| fallback_root.to_string_lossy().into_owned());

        let output = match Command::new("git")
            .creation_flags(CREATE_NO_WINDOW)
            .arg("-C")
            .arg(&repo_root)
            .args([
                "-c",
                "core.quotepath=false",
                "--no-optional-locks",
                "status",
                "--porcelain=v1",
                "-z",
                "-b",
                "--ignored=matching",
                "-uall",
            ])
            .output()
        {
            Ok(out) if out.status.success() => out,
            _ => return GitDirStatusDto::default(),
        };

        let (branch, entries) = parse_git_status_porcelain_v1_z(&repo_root, &output.stdout);
        GitDirStatusDto {
            is_repo: true,
            repo_root: Some(repo_root),
            branch,
            entries,
        }
    }
}

impl GitStatusPort for GitCliAdapter {
    fn get_dir_status(&self, path: &str) -> AppResult<GitDirStatusDto> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Ok(GitDirStatusDto::default());
        }
        let target = Path::new(trimmed);
        let Some(ancestor_root) = Self::find_git_ancestor(target) else {
            return Ok(GitDirStatusDto::default());
        };

        let cache_key = normalize_win_path_key(&ancestor_root.to_string_lossy());
        if let Ok(guard) = self.cache.lock() {
            if let Some(cached) = guard.get(&cache_key) {
                if cached.fetched_at.elapsed() <= CACHE_TTL {
                    return Ok(cached.dto.clone());
                }
            }
        }

        let dto = Self::query_repo_status(target, &ancestor_root);
        if let Ok(mut guard) = self.cache.lock() {
            guard.insert(
                cache_key,
                CachedGitStatus {
                    fetched_at: Instant::now(),
                    dto: dto.clone(),
                },
            );
            // Keep cache bounded
            if guard.len() > 32 {
                guard.retain(|_, v| v.fetched_at.elapsed() <= CACHE_TTL * 4);
            }
        }

        Ok(dto)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::fs;

    use qterminal_protocol::GitFileStatus;

    use super::*;

    #[test]
    fn returns_not_repo_quickly_for_plain_temp_directory() {
        let dir = tempfile::tempdir().unwrap();
        let adapter = GitCliAdapter::new();
        let status = adapter
            .get_dir_status(dir.path().to_str().unwrap())
            .unwrap();
        assert!(!status.is_repo);
        assert!(status.entries.is_empty());
    }

    #[test]
    fn detects_untracked_and_ignored_files_in_temp_git_repo() {
        // Skip gracefully if `git` is unavailable in the test environment
        let git_ok = Command::new("git")
            .creation_flags(CREATE_NO_WINDOW)
            .arg("--version")
            .output()
            .is_ok_and(|o| o.status.success());
        if !git_ok {
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let init = Command::new("git")
            .creation_flags(CREATE_NO_WINDOW)
            .arg("-C")
            .arg(dir.path())
            .arg("init")
            .output()
            .unwrap();
        assert!(init.status.success());

        fs::write(dir.path().join(".gitignore"), "ignored_dir/\n").unwrap();
        fs::create_dir_all(dir.path().join("ignored_dir")).unwrap();
        fs::write(dir.path().join("ignored_dir").join("a.txt"), "x").unwrap();
        fs::write(dir.path().join("hello.txt"), "hello").unwrap();

        let adapter = GitCliAdapter::new();
        let status = adapter
            .get_dir_status(dir.path().to_str().unwrap())
            .unwrap();
        assert!(status.is_repo);
        assert!(status.branch.is_some());
        assert!(status
            .entries
            .iter()
            .any(|e| e.path.ends_with("hello.txt") && e.status == GitFileStatus::Untracked));
        assert!(status
            .entries
            .iter()
            .any(|e| e.path.ends_with("ignored_dir") && e.status == GitFileStatus::Ignored));
    }
}
