use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use qterminal_core::explorer::{sort_entries, SortField, SortOrder};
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
use slint::{Color, Image, ModelRc, SharedString, VecModel};

use crate::explorer_format::{
    format_modified_ms, format_size, git_status_code, is_markdown_path, parse_hex_color,
    render_markdown_plain,
};
use crate::generated::FileEntryItem;
use crate::icon_bridge::IconBridge;

#[derive(Clone)]
pub struct PaneExplorerCache {
    pub dir_path: String,
    pub entries: Vec<FileEntry>,
    pub git_branch: String,
    pub git_by_name: HashMap<String, GitFileStatus>,
    pub selected_path: Option<String>,
    pub preview_title: Option<String>,
    pub preview_path: Option<String>,
    pub preview_body: Option<String>,
    pub preview_image: Option<Image>,
    pub sort_field: SortField,
    pub sort_order: SortOrder,
    pub filter_open: bool,
    pub filter_query: String,
    pub grid_mode: bool,
    pub cached_model: Option<(bool, ModelRc<FileEntryItem>)>,
}

pub struct ExplorerController {
    service: ExplorerService,
    color_matcher: FileColorMatcher,
    icons: IconBridge,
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
            icons: IconBridge::new(),
            panes: HashMap::new(),
            dirty_watches,
        }
    }

    pub(crate) fn service(&self) -> &ExplorerService {
        &self.service
    }

    pub fn selected_path(&self, pane_id: &str) -> Option<String> {
        self.panes
            .get(pane_id)
            .and_then(|c| c.selected_path.clone())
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
        let preview_path = prev.and_then(|p| p.preview_path.clone());
        let preview_body = prev.and_then(|p| p.preview_body.clone());
        let preview_image = prev.and_then(|p| p.preview_image.clone());
        let sort_field = prev.map(|p| p.sort_field).unwrap_or(SortField::Name);
        let sort_order = prev.map(|p| p.sort_order).unwrap_or(SortOrder::Asc);
        let filter_open = prev.is_some_and(|p| p.filter_open);
        let filter_query = prev.map(|p| p.filter_query.clone()).unwrap_or_default();
        let grid_mode = prev.is_some_and(|p| p.grid_mode);

        let mut entries = listing.entries;
        sort_entries(&mut entries, sort_field, sort_order, true);

        self.panes.insert(
            pane_id.to_string(),
            PaneExplorerCache {
                dir_path: listing.path,
                entries,
                git_branch,
                git_by_name,
                selected_path,
                preview_title,
                preview_path,
                preview_body,
                preview_image,
                sort_field,
                sort_order,
                filter_open,
                filter_query,
                grid_mode,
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
        let lower = entry_path.to_ascii_lowercase();
        let is_image_ext = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".ico"]
            .iter()
            .any(|ext| lower.ends_with(ext));
        if is_image_ext {
            if let Ok(img) = Image::load_from_path(std::path::Path::new(entry_path)) {
                let title = entry_path
                    .rsplit(['\\', '/'])
                    .next()
                    .unwrap_or(entry_path)
                    .to_string();
                if let Some(cache) = self.panes.get_mut(pane_id) {
                    cache.preview_title = Some(title);
                    cache.preview_path = Some(entry_path.to_string());
                    cache.preview_body = None;
                    cache.preview_image = Some(img);
                }
                return None;
            }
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
                    cache.preview_path = Some(entry_path.to_string());
                    cache.preview_body = Some(body);
                    cache.preview_image = None;
                }
                return None;
            }
        }
        let _ = self.service.open_default(entry_path);
        None
    }

    pub fn save_preview(&mut self, pane_id: &str, content: &str) -> Result<String, String> {
        let path = self
            .panes
            .get(pane_id)
            .and_then(|c| c.preview_path.clone())
            .ok_or_else(|| "열린 파일이 없습니다".to_string())?;
        self.service
            .write_text_file(&path, content)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        if let Some(cache) = self.panes.get_mut(pane_id) {
            cache.preview_body = Some(content.to_string());
        }
        Ok(format!("저장 완료: {path}"))
    }

    pub fn close_preview(&mut self, pane_id: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            cache.preview_title = None;
            cache.preview_path = None;
            cache.preview_body = None;
            cache.preview_image = None;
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

    pub fn preview_for(&self, pane_id: &str) -> (String, String, String, bool, Image) {
        self.panes
            .get(pane_id)
            .and_then(|c| {
                let title = c.preview_title.clone()?;
                let path = c.preview_path.clone().unwrap_or_default();
                let body = c.preview_body.clone().unwrap_or_default();
                match &c.preview_image {
                    Some(img) => Some((title, path, body, true, img.clone())),
                    None => Some((title, path, body, false, Image::default())),
                }
            })
            .unwrap_or_else(|| (String::new(), String::new(), String::new(), false, Image::default()))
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

    pub fn toggle_sort(&mut self, pane_id: &str, field_name: &str) {
        let target = match field_name {
            "modified" => SortField::Modified,
            "size" => SortField::Size,
            _ => SortField::Name,
        };
        if let Some(cache) = self.panes.get_mut(pane_id) {
            if cache.sort_field == target {
                cache.sort_order = match cache.sort_order {
                    SortOrder::Asc => SortOrder::Desc,
                    SortOrder::Desc => SortOrder::Asc,
                };
            } else {
                cache.sort_field = target;
                cache.sort_order = SortOrder::Asc;
            }
            sort_entries(&mut cache.entries, cache.sort_field, cache.sort_order, true);
            cache.cached_model = None;
        }
    }

    pub fn toggle_filter(&mut self, pane_id: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            cache.filter_open = !cache.filter_open;
            if !cache.filter_open && !cache.filter_query.is_empty() {
                cache.filter_query.clear();
                cache.cached_model = None;
            }
        }
    }

    pub fn set_filter_query(&mut self, pane_id: &str, query: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            if cache.filter_query != query {
                cache.filter_query = query.to_string();
                cache.cached_model = None;
            }
        }
    }

    pub fn list_drives(&self) -> Vec<qterminal_protocol::DriveInfo> {
        self.service.list_drives().unwrap_or_default()
    }

    pub fn toggle_grid_mode(&mut self, pane_id: &str) {
        if let Some(cache) = self.panes.get_mut(pane_id) {
            cache.grid_mode = !cache.grid_mode;
        }
    }

    pub fn is_grid_mode(&self, pane_id: &str) -> bool {
        self.panes.get(pane_id).is_some_and(|c| c.grid_mode)
    }

    pub fn sort_and_filter_state(&self, pane_id: &str) -> (&'static str, bool, bool, String) {
        let Some(cache) = self.panes.get(pane_id) else {
            return ("name", true, false, String::new());
        };
        let field = match cache.sort_field {
            SortField::Modified => "modified",
            SortField::Size => "size",
            _ => "name",
        };
        (
            field,
            cache.sort_order == SortOrder::Asc,
            cache.filter_open,
            cache.filter_query.clone(),
        )
    }

    pub fn build_entry_model(&mut self, pane_id: &str, dark_mode: bool) -> ModelRc<FileEntryItem> {
        let Some(cache) = self.panes.get(pane_id) else {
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
        let query = cache.filter_query.trim().to_lowercase();
        let mut items = Vec::with_capacity(cache.entries.len());
        for e in &cache.entries {
            if !query.is_empty() && !e.name.to_lowercase().contains(&query) {
                continue;
            }
            let is_dir = e.kind == EntryKind::Directory;
            let color = self
                .color_matcher
                .match_entry(e)
                .and_then(|m| parse_hex_color(&m.color))
                .unwrap_or(default_color);
            let git_status = cache.git_by_name.get(&e.name.to_lowercase()).copied();
            let git_badge = git_status.map(git_status_code).unwrap_or("");
            let git_ignored = git_status == Some(GitFileStatus::Ignored);
            let selected = cache.selected_path.as_deref() == Some(e.path.as_str());
            let (has_icon, icon) = match self.icons.resolve(&self.service, &e.icon_key) {
                Some(img) => (true, img),
                None => (false, Image::default()),
            };
            items.push(FileEntryItem {
                name: SharedString::from(e.name.as_str()),
                path: SharedString::from(e.path.as_str()),
                is_dir,
                has_icon,
                icon,
                size_text: SharedString::from(if is_dir {
                    String::new()
                } else {
                    format_size(e.size_bytes)
                }),
                modified_text: SharedString::from(format_modified_ms(e.modified_ms)),
                ext_text: SharedString::from(if is_dir {
                    "DIR"
                } else {
                    e.extension.as_str()
                }),
                git_badge: SharedString::from(git_badge),
                git_ignored,
                name_color: color,
                selected,
            });
        }
        let model = ModelRc::new(VecModel::from(items));
        if let Some(cache_mut) = self.panes.get_mut(pane_id) {
            cache_mut.cached_model = Some((dark_mode, model.clone()));
        }
        model
    }
}
