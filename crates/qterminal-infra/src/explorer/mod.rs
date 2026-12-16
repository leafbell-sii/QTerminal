pub mod clipboard_adapter;
pub mod error_map;
pub mod fs_adapter;
pub mod git_adapter;
pub mod icon_cache_adapter;
pub mod known_folders;
pub mod ole_drag_adapter;
pub mod thumbnail_adapter;
pub mod watcher_adapter;

pub use clipboard_adapter::WinClipboardAdapter;
pub use fs_adapter::FsAdapter;
pub use git_adapter::GitCliAdapter;
pub use icon_cache_adapter::IconCacheAdapter;
pub use known_folders::WinKnownFoldersAdapter;
pub use ole_drag_adapter::WinOleDragAdapter;
pub use thumbnail_adapter::WinThumbnailAdapter;
pub use watcher_adapter::{DirChangedCallback, WatcherAdapter};
