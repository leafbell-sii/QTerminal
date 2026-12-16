use qterminal_protocol::{
    AppResult, BatchOpResult, ClipboardFileEffect, ClipboardFiles, ConflictPolicy,
    CreateItemResult, DirListing, DriveInfo, ExternalDragResult, FileContentDto, GitDirStatusDto,
    KnownFoldersDto, RenameItemResult, WriteFileResult,
};

pub trait FileSystemPort: Send + Sync {
    fn list_dir(&self, path: &str, include_hidden: bool) -> AppResult<DirListing>;
    fn list_drives(&self) -> AppResult<Vec<DriveInfo>>;
    fn copy_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult>;
    fn move_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult>;
    fn rename_item(&self, from: &str, new_name: &str) -> AppResult<RenameItemResult>;
    fn create_dir(&self, parent: &str, name: &str) -> AppResult<CreateItemResult>;
    fn create_file(&self, parent: &str, name: &str) -> AppResult<CreateItemResult>;
    fn delete_items(&self, targets: &[String], permanent: bool) -> AppResult<BatchOpResult>;
    fn read_file_preview(&self, path: &str, max_bytes: u64) -> AppResult<FileContentDto>;
    fn write_text_file(&self, path: &str, content: &str) -> AppResult<WriteFileResult>;
    fn open_default(&self, path: &str) -> AppResult<()>;
    fn reveal_in_os(&self, path: &str) -> AppResult<()>;
    fn path_exists(&self, path: &str) -> bool;
}

pub trait ClipboardPort: Send + Sync {
    fn set_files(&self, paths: &[String], effect: ClipboardFileEffect) -> AppResult<()>;
    fn get_files(&self) -> AppResult<Option<ClipboardFiles>>;
}

pub trait WatcherPort: Send + Sync {
    fn watch_dir(&self, watch_id: &str, path: &str) -> AppResult<()>;
    fn unwatch_dir(&self, watch_id: &str) -> AppResult<()>;
    /// Temporarily releases all watches whose watched path is the same as or under
    /// any path in `target_paths`, returning the `(watch_id, path)` pairs that were released.
    fn suspend_watches_under(&self, target_paths: &[String]) -> Vec<(String, String)>;
}

pub trait IconPort: Send + Sync {
    fn get_icon_png(&self, icon_key: &str, size: u32) -> AppResult<Vec<u8>>;
}

pub trait ThumbnailPort: Send + Sync {
    fn get_thumbnail_png(
        &self,
        path: &str,
        size: u32,
        mtime_ms: i64,
        file_size: u64,
    ) -> AppResult<Vec<u8>>;
}

pub trait ExternalDragPort: Send + Sync {
    fn start_drag(&self, paths: &[String]) -> AppResult<ExternalDragResult>;
}

pub trait KnownFoldersPort: Send + Sync {
    fn get_known_folders(&self) -> KnownFoldersDto;
}

pub trait GitStatusPort: Send + Sync {
    fn get_dir_status(&self, path: &str) -> AppResult<GitDirStatusDto>;
}
