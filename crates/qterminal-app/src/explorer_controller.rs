use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use qterminal_core::explorer_ui::get_parent_dir_path;
use qterminal_core::{default_file_color_config, ExplorerService, FileColorMatcher};
use qterminal_infra::{
    FsAdapter, GitCliAdapter, IconCacheAdapter, WatcherAdapter, WinClipboardAdapter,
    WinOleDragAdapter, WinThumbnailAdapter,
};
use qterminal_protocol::{
    ClipboardFileEffect, ConflictPolicy, EntryKind, FileColorConfig, FileEntry, FilePreviewKind,
    GitFileStatus,
};
use slint::{Color, ModelRc, SharedString, VecModel};

use crate::explorer_format::{
    format_size, git_status_code, is_markdown_path, parse_hex_color, render_markdown_plain,
};
use crate::generated::FileEntryItem;

#[derive(Clone, Default)]
pub struct PaneExplorerCache {
    pub dir_path: String,
    pub entries: Vec<FileEntry>,
    pub git_branch: String,
    pub git_by_name: HashMap<String, GitFileStatus>,
    pub selected_path: Option<String>,
    pub preview_title: Option<String>,
    pub preview_body: Option<String>,
    pub cached_model: Option<(bool, ModelRc<FileEntryItem>)>,
}

pub struct ExplorerController {
    service: ExplorerService,
    color_matcher: FileColorMatcher,
    panes: HashMap<String, PaneExplorerCache>,
    dirty_watches: Arc<Mutex<Vec<String>>>,
}

impl ExplorerController {
    pub fn new(file_colors: Option<FileColorConfig>) -> Self {
        let dirty_watches: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let dirty_cb = Arc::clone(&dirty_watches);
        let watcher = WatcherAdapter::new(Arc::new(move |ev| {
            if let Ok(mut q) = dirty_cb.lock() {
                q.push(ev.watch_id);
            }
        }));
        let service = ExplorerService::new(
            Arc::new(FsAdapter::new()),
            Arc::new(WinClipboardAdapter::new()),
            Arc::new(watcher),
            Arc::new(IconCacheAdapter::new()),
        )
        .with_thumbnail_port(Arc::new(WinThumbnailAdapter::new()))
        .with_external_drag(Arc::new(WinOleDragAdapter::new()))
        .with_git_port(Arc::new(GitCliAdapter::new()));

        let config = file_colors.unwrap_or_else(default_file_color_config);
        Self {
            service,
            color_matcher: FileColorMatcher::new(config),
            panes: HashMap::new(),
            dirty_watches,
        }
    }

    pub fn drain_dirty_watches(&mut self) -> Vec<String> {
        match self.dirty_watches.lock() {
            Ok(mut q) if !q.is_empty() => std::mem::take(&mut *q),
            _ => Vec::new(),
        }
    }

    pub fn ensure_loaded(&mut self, pane_id: &str, dir_path: &str, show_hidden: bool) {
        let already_same = self
            .panes
            .get(pane_id)
            .is_some_and(|c| c.dir_path.eq_ignore_ascii_case(dir_path));
        if !already_same {
            self.refresh_pane(pane_id, dir_path, show_hidden);
        }
    }

    pub fn refresh_pane(&mut self, pane_id: &str, dir_path: &str, show_hidden: bool) {
        let Ok(listing) = self.service.list_dir(dir_path, show_hidden) else {
            return;
        };
        let _ = self.service.watch_dir(pane_id, &listing.path);
        let mut git_branch = String::new();
        let mut git_by_name = HashMap::new();
        if let Ok(git) = self.service.get_git_status(&listing.path) {
            if let Some(branch) = git.branch {
                git_branch = branch;
            }
            for item in git.entries {
                if let Some(leaf) = item.path.rsplit(['\\', '/']).next() {
                    git_by_name.insert(leaf.to_lowercase(), item.status);
                }
            }
        }
        let prev = self.panes.get(pane_id);
        let selected_path = prev.and_then(|p| p.selected_path.clone());
        let preview_title = prev.and_then(|p| p.preview_title.clone());
        let preview_body = prev.and_then(|p| p.preview_body.clone());

        self.panes.insert(
            pane_id.to_string(),
            PaneExplorerCache {
                dir_path: listing.path,
                entries: listing.entries,
                git_branch,
                git_by_name,
                selected_path,
                preview_title,
                preview_body,
                cached_model: None,
            },
        );
    }

    pub fn select_entry(&mut self, pane_id: &str, entry_path: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            if cache.selected_path.as_deref() != Some(entry_path) {
                cache.selected_path = Some(entry_path.to_string());
                cache.cached_model = None;
            }
        }
    }

    pub fn open_entry(&mut self, pane_id: &str, entry_path: &str) -> Option<String> {
        let kind = self
            .panes
            .get(pane_id)
            .and_then(|c| c.entries.iter().find(|e| e.path == entry_path))
            .map(|e| e.kind);
        if kind == Some(EntryKind::Directory) {
            return Some(entry_path.to_string());
        }
        if let Ok(preview) = self.service.read_file_preview(entry_path, None) {
            if preview.kind == FilePreviewKind::Text {
                let raw = preview.content.unwrap_or_default();
                let body = if is_markdown_path(entry_path) {
                    render_markdown_plain(&raw)
                } else {
                    raw
                };
                let title = entry_path
                    .rsplit(['\\', '/'])
                    .next()
                    .unwrap_or(entry_path)
                    .to_string();
                if let Some(cache) = self.panes.get_mut(pane_id) {
                    cache.preview_title = Some(title);
                    cache.preview_body = Some(body);
                }
                return None;
            }
        }
        let _ = self.service.open_default(entry_path);
        None
    }

    pub fn close_preview(&mut self, pane_id: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            cache.preview_title = None;
            cache.preview_body = None;
        }
    }

    pub fn navigate_up(current_path: &str) -> Option<String> {
        let parent = get_parent_dir_path(current_path);
        if parent.is_empty() || parent.eq_ignore_ascii_case(current_path) {
            None
        } else {
            Some(parent)
        }
    }

    pub fn copy_selected(&self, pane_id: &str) -> Result<String, String> {
        let path = self
            .panes
            .get(pane_id)
            .and_then(|c| c.selected_path.as_ref())
            .ok_or_else(|| "No item selected".to_string())?;
        self.service
            .clipboard_set(std::slice::from_ref(path), ClipboardFileEffect::Copy)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        Ok(format!("Copied: {path}"))
    }

    pub fn paste_into(
        &mut self,
        pane_id: &str,
        dest_dir: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let Some(clip) = self
            .service
            .clipboard_get()
            .map_err(|e| e.detail.unwrap_or(e.message_key))?
        else {
            return Err("Clipboard has no files".to_string());
        };
        let count = clip.paths.len();
        match clip.effect {
            ClipboardFileEffect::Copy => {
                self.service
                    .copy_items(&clip.paths, dest_dir, ConflictPolicy::Rename)
                    .map_err(|e| e.detail.unwrap_or(e.message_key))?;
            }
            ClipboardFileEffect::Cut => {
                self.service
                    .move_items(&clip.paths, dest_dir, ConflictPolicy::Rename)
                    .map_err(|e| e.detail.unwrap_or(e.message_key))?;
            }
        }
        self.refresh_pane(pane_id, dest_dir, show_hidden);
        Ok(format!("Pasted {count} item(s)"))
    }

    pub fn delete_selected(
        &mut self,
        pane_id: &str,
        dir_path: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let path = self
            .panes
            .get(pane_id)
            .and_then(|c| c.selected_path.as_ref())
            .cloned()
            .ok_or_else(|| "No item selected".to_string())?;
        self.service
            .delete_items(std::slice::from_ref(&path), false)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dir_path, show_hidden);
        Ok(format!("Moved to Recycle Bin: {path}"))
    }

    pub fn create_new_folder(
        &mut self,
        pane_id: &str,
        dir_path: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let mut idx = 1usize;
        let existing: Vec<String> = self
            .panes
            .get(pane_id)
            .map(|c| c.entries.iter().map(|e| e.name.to_lowercase()).collect())
            .unwrap_or_default();
        let name = loop {
            let candidate = if idx == 1 {
                "New Folder".to_string()
            } else {
                format!("New Folder ({idx})")
            };
            if !existing.contains(&candidate.to_lowercase()) {
                break candidate;
            }
            idx += 1;
        };
        self.service
            .create_dir(dir_path, &name)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dir_path, show_hidden);
        Ok(format!("Created folder: {name}"))
    }

    pub fn git_branch(&self, pane_id: &str) -> &str {
        self.panes
            .get(pane_id)
            .map(|c| c.git_branch.as_str())
            .unwrap_or("")
    }

    pub fn preview_for(&self, pane_id: &str) -> (String, String) {
        self.panes
            .get(pane_id)
            .and_then(|c| {
                Some((
                    c.preview_title.clone()?,
                    c.preview_body.clone().unwrap_or_default(),
                ))
            })
            .unwrap_or_default()
    }

    pub fn refresh_all_loaded(&mut self, show_hidden: bool) {
        let targets: Vec<(String, String)> = self
            .panes
            .iter()
            .map(|(id, c)| (id.clone(), c.dir_path.clone()))
            .collect();
        for (pane_id, dir_path) in targets {
            self.refresh_pane(&pane_id, &dir_path, show_hidden);
        }
    }

    pub fn build_entry_model(&mut self, pane_id: &str, dark_mode: bool) -> ModelRc<FileEntryItem> {
        let Some(cache) = self.panes.get_mut(pane_id) else {
            return ModelRc::new(VecModel::default());
        };
        if let Some((cached_dark, ref model)) = cache.cached_model {
            if cached_dark == dark_mode {
                return model.clone();
            }
        }
        let default_color = if dark_mode {
            Color::from_rgb_u8(0xe6, 0xed, 0xf3)
        } else {
            Color::from_rgb_u8(0x11, 0x18, 0x27)
        };
        let items: Vec<FileEntryItem> = cache
            .entries
            .iter()
            .map(|e| {
                let is_dir = e.kind == EntryKind::Directory;
                let color = self
                    .color_matcher
                    .match_entry(e)
                    .and_then(|m| parse_hex_color(&m.color))
                    .unwrap_or(default_color);
                let git_badge = cache
                    .git_by_name
                    .get(&e.name.to_lowercase())
                    .map(|s| git_status_code(*s))
                    .unwrap_or("");
                let selected = cache.selected_path.as_deref() == Some(e.path.as_str());
                FileEntryItem {
                    name: SharedString::from(e.name.as_str()),
                    path: SharedString::from(e.path.as_str()),
                    is_dir,
                    size_text: SharedString::from(if is_dir {
                        String::new()
                    } else {
                        format_size(e.size_bytes)
                    }),
                    ext_text: SharedString::from(if is_dir {
                        "DIR"
                    } else {
                        e.extension.as_str()
                    }),
                    git_badge: SharedString::from(git_badge),
                    name_color: color,
                    selected,
                }
            })
            .collect();
        let model = ModelRc::new(VecModel::from(items));
        cache.cached_model = Some((dark_mode, model.clone()));
        model
    }
}
