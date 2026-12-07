#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use qterminal_core::{ExplorerService, IconPort};
use qterminal_infra::{FsAdapter, IconCacheAdapter, WatcherAdapter, WinClipboardAdapter};
use qterminal_protocol::{ConflictPolicy, FsDirChangedEvent};
use tempfile::tempdir;

fn make_service(events: Arc<Mutex<Vec<FsDirChangedEvent>>>) -> ExplorerService {
    let watcher = Arc::new(WatcherAdapter::new(Arc::new(move |evt| {
        events.lock().unwrap().push(evt);
    })));
    ExplorerService::new(
        Arc::new(FsAdapter::new()),
        Arc::new(WinClipboardAdapter::new()),
        watcher,
        Arc::new(IconCacheAdapter::new()),
    )
}

#[test]
fn fs_crud_copy_move_rename_and_conflict_policies() {
    let dir = tempdir().unwrap();
    let root = dir.path().to_string_lossy().to_string();
    let svc = make_service(Arc::new(Mutex::new(Vec::new())));

    let sub = svc.create_dir(&root, "alpha").unwrap();
    let dest = svc.create_dir(&root, "dest").unwrap();
    let file = svc.create_file(&sub.created_path, "note.txt").unwrap();
    fs::write(&file.created_path, b"hello").unwrap();

    // First copy succeeds.
    let copy1 = svc
        .copy_items(std::slice::from_ref(&file.created_path), &dest.created_path, ConflictPolicy::Skip)
        .unwrap();
    assert_eq!(copy1.succeeded.len(), 1);
    assert!(copy1.failed.is_empty());

    // Second copy with Rename creates "note (1).txt".
    let copy2 = svc
        .copy_items(
            std::slice::from_ref(&file.created_path),
            &dest.created_path,
            ConflictPolicy::Rename,
        )
        .unwrap();
    assert_eq!(copy2.succeeded.len(), 1);
    assert!(copy2.succeeded[0].ends_with("note (1).txt"));

    // Rename "note.txt" -> "renamed.txt".
    let renamed = svc.rename_item(&file.created_path, "renamed.txt").unwrap();
    assert!(renamed.new_path.ends_with("renamed.txt"));

    // Move "renamed.txt" to dest.
    let moved = svc
        .move_items(&[renamed.new_path], &dest.created_path, ConflictPolicy::Overwrite)
        .unwrap();
    assert_eq!(moved.succeeded.len(), 1);

    // Listing dest shows 3 files in natural order.
    let listing = svc.list_dir(&dest.created_path, false).unwrap();
    let names: Vec<&str> = listing.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, vec!["note (1).txt", "note.txt", "renamed.txt"]);
}

#[test]
fn deleting_and_renaming_watched_directory_does_not_lock_handle() {
    let dir = tempdir().unwrap();
    let root = dir.path().to_string_lossy().to_string();
    let events = Arc::new(Mutex::new(Vec::new()));
    let svc = make_service(events.clone());

    let watched_dir = svc.create_dir(&root, "watched").unwrap();
    svc.watch_dir("tab-1", &watched_dir.created_path).unwrap();

    // Trigger a debounced event.
    let _ = svc.create_file(&watched_dir.created_path, "ping.txt").unwrap();
    std::thread::sleep(Duration::from_millis(260));
    assert!(
        !events.lock().unwrap().is_empty(),
        "expected debounced fs:dir-changed event"
    );

    // Rename the watched directory while watch is active: must release handle first.
    let renamed = svc
        .rename_item(&watched_dir.created_path, "watched-renamed")
        .unwrap();
    assert!(renamed.new_path.ends_with("watched-renamed"));

    // Re-watch renamed directory, then permanently delete it without sharing violation.
    svc.watch_dir("tab-1", &renamed.new_path).unwrap();
    let deleted = svc.delete_items(std::slice::from_ref(&renamed.new_path), true).unwrap();
    assert_eq!(deleted.succeeded.len(), 1);
    assert!(deleted.failed.is_empty());
    assert!(!std::path::Path::new(&renamed.new_path).exists());
}

#[test]
fn icon_cache_extracts_valid_png_for_folder_and_extension() {
    let cache = IconCacheAdapter::new();
    let dir_png = cache.get_icon_png("dir", 16).unwrap();
    assert!(dir_png.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]));

    let txt_png = cache.get_icon_png("ext:txt", 16).unwrap();
    assert!(txt_png.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]));

    // Second call hits LRU cache and returns identical bytes.
    let txt_png_cached = cache.get_icon_png("ext:txt", 16).unwrap();
    assert_eq!(txt_png, txt_png_cached);
}

#[test]
fn list_drives_returns_at_least_one_windows_drive() {
    let svc = make_service(Arc::new(Mutex::new(Vec::new())));
    let drives = svc.list_drives().unwrap();
    assert!(!drives.is_empty());
}
