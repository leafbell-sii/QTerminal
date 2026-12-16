use std::sync::Arc;

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, BatchOpResult, ClipboardFileEffect, ClipboardFiles,
    ConflictPolicy, CreateItemResult, DirListing, DriveInfo, ExternalDragEffect,
    ExternalDragResult, FileContentDto, GitDirStatusDto, RenameItemResult, WriteFileResult,
};

pub const DEFAULT_PREVIEW_MAX_BYTES: u64 = 2 * 1024 * 1024;

use crate::explorer::{sort_entries, validate_windows_filename, SortField, SortOrder};
use crate::ports::{
    ClipboardPort, ExternalDragPort, FileSystemPort, GitStatusPort, IconPort, ThumbnailPort,
    WatcherPort,
};

pub struct ExplorerService {
    fs: Arc<dyn FileSystemPort>,
    clipboard: Arc<dyn ClipboardPort>,
    watcher: Arc<dyn WatcherPort>,
    icons: Arc<dyn IconPort>,
    thumbnails: Option<Arc<dyn ThumbnailPort>>,
    external_drag: Option<Arc<dyn ExternalDragPort>>,
    git: Option<Arc<dyn GitStatusPort>>,
}

impl ExplorerService {
    pub fn new(
        fs: Arc<dyn FileSystemPort>,
        clipboard: Arc<dyn ClipboardPort>,
        watcher: Arc<dyn WatcherPort>,
        icons: Arc<dyn IconPort>,
    ) -> Self {
        Self {
            fs,
            clipboard,
            watcher,
            icons,
            thumbnails: None,
            external_drag: None,
            git: None,
        }
    }

    pub fn with_thumbnail_port(mut self, thumbnails: Arc<dyn ThumbnailPort>) -> Self {
        self.thumbnails = Some(thumbnails);
        self
    }

    pub fn with_external_drag(mut self, external_drag: Arc<dyn ExternalDragPort>) -> Self {
        self.external_drag = Some(external_drag);
        self
    }

    pub fn with_git_port(mut self, git: Arc<dyn GitStatusPort>) -> Self {
        self.git = Some(git);
        self
    }

    pub fn get_git_status(&self, path: &str) -> AppResult<GitDirStatusDto> {
        match &self.git {
            Some(port) => port.get_dir_status(path),
            None => Ok(GitDirStatusDto::default()),
        }
    }

    pub fn list_dir(&self, path: &str, include_hidden: bool) -> AppResult<DirListing> {
        let mut listing = self.fs.list_dir(path, include_hidden)?;
        sort_entries(&mut listing.entries, SortField::Name, SortOrder::Asc, true);
        Ok(listing)
    }

    pub fn list_drives(&self) -> AppResult<Vec<DriveInfo>> {
        self.fs.list_drives()
    }

    pub fn watch_dir(&self, watch_id: &str, path: &str) -> AppResult<()> {
        self.watcher.watch_dir(watch_id, path)
    }

    pub fn unwatch_dir(&self, watch_id: &str) -> AppResult<()> {
        self.watcher.unwatch_dir(watch_id)
    }

    pub fn copy_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult> {
        self.fs.copy_items(sources, dest_dir, conflict_policy)
    }

    pub fn move_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult> {
        let suspended = self.watcher.suspend_watches_under(sources);
        let result = self.fs.move_items(sources, dest_dir, conflict_policy);
        self.restore_surviving_watches(suspended);
        result
    }

    pub fn rename_item(&self, from: &str, new_name: &str) -> AppResult<RenameItemResult> {
        validate_windows_filename(new_name)?;
        let targets = [from.to_string()];
        let suspended = self.watcher.suspend_watches_under(&targets);
        let result = self.fs.rename_item(from, new_name);
        self.restore_surviving_watches(suspended);
        result
    }

    pub fn create_dir(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
        validate_windows_filename(name)?;
        self.fs.create_dir(parent, name)
    }

    pub fn create_file(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
        validate_windows_filename(name)?;
        self.fs.create_file(parent, name)
    }

    pub fn delete_items(&self, targets: &[String], permanent: bool) -> AppResult<BatchOpResult> {
        let suspended = self.watcher.suspend_watches_under(targets);
        let result = self.fs.delete_items(targets, permanent);
        self.restore_surviving_watches(suspended);
        result
    }

    pub fn read_file_preview(
        &self,
        path: &str,
        max_bytes: Option<u64>,
    ) -> AppResult<FileContentDto> {
        let limit = max_bytes.unwrap_or(DEFAULT_PREVIEW_MAX_BYTES);
        self.fs.read_file_preview(path, limit)
    }

    pub fn write_text_file(&self, path: &str, content: &str) -> AppResult<WriteFileResult> {
        self.fs.write_text_file(path, content)
    }

    pub fn open_default(&self, path: &str) -> AppResult<()> {
        self.fs.open_default(path)
    }

    pub fn reveal_in_os(&self, path: &str) -> AppResult<()> {
        self.fs.reveal_in_os(path)
    }

    pub fn clipboard_set(&self, paths: &[String], effect: ClipboardFileEffect) -> AppResult<()> {
        self.clipboard.set_files(paths, effect)
    }

    pub fn clipboard_get(&self) -> AppResult<Option<ClipboardFiles>> {
        self.clipboard.get_files()
    }

    pub fn get_icon_png(&self, icon_key: &str, size: u32) -> AppResult<Vec<u8>> {
        self.icons.get_icon_png(icon_key, size)
    }

    pub fn get_thumbnail_png(
        &self,
        path: &str,
        size: u32,
        mtime_ms: i64,
        file_size: u64,
    ) -> AppResult<Vec<u8>> {
        match &self.thumbnails {
            Some(port) => port.get_thumbnail_png(path, size, mtime_ms, file_size),
            None => Err(AppError::new(
                AppErrorCode::InternalError,
                "error.internalError",
            )),
        }
    }

    pub fn start_external_drag(&self, paths: &[String]) -> AppResult<ExternalDragResult> {
        if paths.is_empty() {
            return Ok(ExternalDragResult {
                effect: ExternalDragEffect::Cancelled,
            });
        }
        match &self.external_drag {
            Some(port) => port.start_drag(paths),
            None => Ok(ExternalDragResult {
                effect: ExternalDragEffect::None,
            }),
        }
    }

    fn restore_surviving_watches(&self, suspended: Vec<(String, String)>) {
        for (watch_id, watched_path) in suspended {
            if self.fs.path_exists(&watched_path) {
                let _ = self.watcher.watch_dir(&watch_id, &watched_path);
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    use qterminal_protocol::{AppErrorCode, EntryKind, FileEntry};

    use super::*;
    use crate::explorer::path_is_same_or_descendant;

    struct FakeFs {
        existing: Mutex<Vec<String>>,
        entries: Vec<FileEntry>,
    }

    impl FileSystemPort for FakeFs {
        fn list_dir(&self, path: &str, _include_hidden: bool) -> AppResult<DirListing> {
            Ok(DirListing {
                path: path.to_string(),
                parent_path: None,
                entries: self.entries.clone(),
                read_time_ms: 1,
            })
        }

        fn list_drives(&self) -> AppResult<Vec<DriveInfo>> {
            Ok(vec![])
        }

        fn copy_items(
            &self,
            sources: &[String],
            _dest_dir: &str,
            _conflict_policy: ConflictPolicy,
        ) -> AppResult<BatchOpResult> {
            Ok(BatchOpResult {
                succeeded: sources.to_vec(),
                failed: vec![],
            })
        }

        fn move_items(
            &self,
            sources: &[String],
            _dest_dir: &str,
            _conflict_policy: ConflictPolicy,
        ) -> AppResult<BatchOpResult> {
            let mut ex = self.existing.lock().unwrap();
            ex.retain(|p| !sources.iter().any(|s| path_is_same_or_descendant(p, s)));
            Ok(BatchOpResult {
                succeeded: sources.to_vec(),
                failed: vec![],
            })
        }

        fn rename_item(&self, from: &str, new_name: &str) -> AppResult<RenameItemResult> {
            Ok(RenameItemResult {
                new_path: format!("{from}_{new_name}"),
            })
        }

        fn create_dir(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
            Ok(CreateItemResult {
                created_path: format!("{parent}\\{name}"),
            })
        }

        fn create_file(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
            Ok(CreateItemResult {
                created_path: format!("{parent}\\{name}"),
            })
        }

        fn delete_items(&self, targets: &[String], _permanent: bool) -> AppResult<BatchOpResult> {
            let mut ex = self.existing.lock().unwrap();
            ex.retain(|p| !targets.iter().any(|t| path_is_same_or_descendant(p, t)));
            Ok(BatchOpResult {
                succeeded: targets.to_vec(),
                failed: vec![],
            })
        }

        fn read_file_preview(&self, path: &str, _max_bytes: u64) -> AppResult<FileContentDto> {
            Ok(FileContentDto {
                path: path.to_string(),
                kind: qterminal_protocol::FilePreviewKind::Text,
                content: Some("hello".to_string()),
                mime_type: Some("text/plain".to_string()),
                size_bytes: 5,
                is_read_only: false,
                line_ending: "LF".to_string(),
                encoding: "UTF-8".to_string(),
            })
        }

        fn write_text_file(&self, path: &str, content: &str) -> AppResult<WriteFileResult> {
            Ok(WriteFileResult {
                path: path.to_string(),
                bytes_written: content.len() as u64,
                modified_ms: 1_700_000_000_000,
            })
        }

        fn open_default(&self, _path: &str) -> AppResult<()> {
            Ok(())
        }

        fn reveal_in_os(&self, _path: &str) -> AppResult<()> {
            Ok(())
        }

        fn path_exists(&self, path: &str) -> bool {
            self.existing
                .lock()
                .unwrap()
                .iter()
                .any(|p| p.eq_ignore_ascii_case(path))
        }
    }

    struct FakeClipboard(Mutex<Option<ClipboardFiles>>);

    impl ClipboardPort for FakeClipboard {
        fn set_files(&self, paths: &[String], effect: ClipboardFileEffect) -> AppResult<()> {
            *self.0.lock().unwrap() = Some(ClipboardFiles {
                paths: paths.to_vec(),
                effect,
            });
            Ok(())
        }

        fn get_files(&self) -> AppResult<Option<ClipboardFiles>> {
            Ok(self.0.lock().unwrap().clone())
        }
    }

    struct FakeWatcher {
        watches: Mutex<BTreeMap<String, String>>,
        suspended_calls: Mutex<Vec<Vec<String>>>,
    }

    impl WatcherPort for FakeWatcher {
        fn watch_dir(&self, watch_id: &str, path: &str) -> AppResult<()> {
            self.watches
                .lock()
                .unwrap()
                .insert(watch_id.to_string(), path.to_string());
            Ok(())
        }

        fn unwatch_dir(&self, watch_id: &str) -> AppResult<()> {
            self.watches.lock().unwrap().remove(watch_id);
            Ok(())
        }

        fn suspend_watches_under(&self, target_paths: &[String]) -> Vec<(String, String)> {
            self.suspended_calls
                .lock()
                .unwrap()
                .push(target_paths.to_vec());
            let mut map = self.watches.lock().unwrap();
            let matching_ids: Vec<String> = map
                .iter()
                .filter(|(_, watched)| {
                    target_paths
                        .iter()
                        .any(|t| path_is_same_or_descendant(watched, t))
                })
                .map(|(id, _)| id.clone())
                .collect();
            let mut removed = Vec::new();
            for id in matching_ids {
                if let Some(path) = map.remove(&id) {
                    removed.push((id, path));
                }
            }
            removed
        }
    }

    struct FakeIcons;

    impl IconPort for FakeIcons {
        fn get_icon_png(&self, _icon_key: &str, _size: u32) -> AppResult<Vec<u8>> {
            Ok(vec![137, 80, 78, 71])
        }
    }

    #[test]
    fn delete_suspends_and_drops_deleted_watch_while_keeping_unrelated_watch() {
        let fs = Arc::new(FakeFs {
            existing: Mutex::new(vec!["C:\\Work\\Sub".into(), "C:\\Other".into()]),
            entries: vec![],
        });
        let watcher = Arc::new(FakeWatcher {
            watches: Mutex::new(BTreeMap::new()),
            suspended_calls: Mutex::new(vec![]),
        });
        let svc = ExplorerService::new(
            fs,
            Arc::new(FakeClipboard(Mutex::new(None))),
            watcher.clone(),
            Arc::new(FakeIcons),
        );

        svc.watch_dir("w1", "C:\\Work\\Sub").unwrap();
        svc.watch_dir("w2", "C:\\Other").unwrap();

        svc.delete_items(&["C:\\Work".into()], true).unwrap();

        let remaining = watcher.watches.lock().unwrap();
        assert!(!remaining.contains_key("w1"));
        assert_eq!(remaining.get("w2").map(String::as_str), Some("C:\\Other"));
    }

    #[test]
    fn rename_rejects_invalid_windows_filename_before_touching_fs() {
        let fs = Arc::new(FakeFs {
            existing: Mutex::new(vec![]),
            entries: vec![],
        });
        let svc = ExplorerService::new(
            fs,
            Arc::new(FakeClipboard(Mutex::new(None))),
            Arc::new(FakeWatcher {
                watches: Mutex::new(BTreeMap::new()),
                suspended_calls: Mutex::new(vec![]),
            }),
            Arc::new(FakeIcons),
        );

        let err = svc.rename_item("C:\\Work\\a.txt", "bad:name.txt").unwrap_err();
        assert_eq!(err.code, AppErrorCode::InvalidArgument);
    }

    #[test]
    fn list_dir_applies_natural_sort_with_folders_first() {
        let fs = Arc::new(FakeFs {
            existing: Mutex::new(vec![]),
            entries: vec![
                FileEntry {
                    name: "item10.txt".into(),
                    path: "C:\\item10.txt".into(),
                    extension: "txt".into(),
                    kind: EntryKind::File,
                    size_bytes: 1,
                    modified_ms: 0,
                    is_hidden: false,
                    is_read_only: false,
                    is_system: false,
                    icon_key: "ext:txt".into(),
                },
                FileEntry {
                    name: "item2.txt".into(),
                    path: "C:\\item2.txt".into(),
                    extension: "txt".into(),
                    kind: EntryKind::File,
                    size_bytes: 1,
                    modified_ms: 0,
                    is_hidden: false,
                    is_read_only: false,
                    is_system: false,
                    icon_key: "ext:txt".into(),
                },
                FileEntry {
                    name: "docs".into(),
                    path: "C:\\docs".into(),
                    extension: String::new(),
                    kind: EntryKind::Directory,
                    size_bytes: 0,
                    modified_ms: 0,
                    is_hidden: false,
                    is_read_only: false,
                    is_system: false,
                    icon_key: "dir".into(),
                },
            ],
        });
        let svc = ExplorerService::new(
            fs,
            Arc::new(FakeClipboard(Mutex::new(None))),
            Arc::new(FakeWatcher {
                watches: Mutex::new(BTreeMap::new()),
                suspended_calls: Mutex::new(vec![]),
            }),
            Arc::new(FakeIcons),
        );

        let listing = svc.list_dir("C:\\", false).unwrap();
        let names: Vec<&str> = listing.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["docs", "item2.txt", "item10.txt"]);
    }
}
