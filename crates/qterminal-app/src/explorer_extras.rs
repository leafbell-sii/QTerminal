use std::rc::Rc;
use std::sync::Arc;

use qterminal_core::ConfigService;
use qterminal_protocol::FavoriteNode;
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};

use crate::explorer_callbacks::{refresh_all, SharedCtrl, SharedExplorer, SharedPool};
use crate::explorer_format::format_size;
use crate::generated::{AppWindow, DriveEntryItem, FavoriteEntryItem};

fn flatten_favorites(nodes: &[FavoriteNode], out: &mut Vec<FavoriteEntryItem>) {
    for node in nodes {
        match node {
            FavoriteNode::Bookmark { id, label, path } => {
                out.push(FavoriteEntryItem {
                    id: SharedString::from(id.as_str()),
                    label: SharedString::from(label.as_str()),
                    path: SharedString::from(path.as_str()),
                });
            }
            FavoriteNode::Folder { children, .. } => {
                flatten_favorites(children, out);
            }
        }
    }
}

fn remove_favorite_recursive(nodes: &mut Vec<FavoriteNode>, target_id: &str) -> bool {
    let before = nodes.len();
    nodes.retain(|n| match n {
        FavoriteNode::Bookmark { id, .. } | FavoriteNode::Folder { id, .. } => id != target_id,
    });
    if nodes.len() != before {
        return true;
    }
    for node in nodes.iter_mut() {
        if let FavoriteNode::Folder { children, .. } = node {
            if remove_favorite_recursive(children, target_id) {
                return true;
            }
        }
    }
    false
}

pub fn populate_favorites(app: &AppWindow, nodes: &[FavoriteNode]) {
    let mut items = Vec::new();
    flatten_favorites(nodes, &mut items);
    app.set_favorite_items(ModelRc::new(VecModel::from(items)));
}

pub fn bind_explorer_extra_callbacks(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
    config_service: &Arc<ConfigService>,
) {
    let (weak, e) = (app.as_weak(), Rc::clone(explorer));
    app.on_explorer_open_drives(move |pane_id| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        let drives: Vec<DriveEntryItem> = e
            .borrow()
            .list_drives()
            .into_iter()
            .map(|d| DriveEntryItem {
                root_path: SharedString::from(d.root_path),
                label: SharedString::from(if d.label.is_empty() {
                    format!("{:?}", d.drive_type)
                } else {
                    d.label
                }),
                space_text: SharedString::from(if d.total_bytes > 0 {
                    format!(
                        "{} / {}",
                        format_size(d.free_bytes),
                        format_size(d.total_bytes)
                    )
                } else {
                    String::new()
                }),
            })
            .collect();
        a.set_drive_items(ModelRc::new(VecModel::from(drives)));
        a.set_drive_picker_pane_id(pane_id);
        a.set_drive_picker_open(true);
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_drive_selected(move |pane_id, root_path| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        a.set_drive_picker_open(false);
        let show_hidden = c.borrow().show_hidden;
        let path_str = root_path.to_string();
        let (sid, locked) = c
            .borrow_mut()
            .navigate_pane(pane_id.as_str(), path_str.clone());
        e.borrow_mut()
            .refresh_pane(pane_id.as_str(), &path_str, show_hidden);
        if let (Some(sid), false) = (sid, locked) {
            p.borrow().sync_cd(&sid, &path_str);
        }
        refresh_all(&a, &c, &p, &e);
    });

    let (weak, c) = (app.as_weak(), Rc::clone(ctrl));
    app.on_explorer_open_favorites(move |pane_id| {
        if let Some(a) = weak.upgrade() {
            populate_favorites(&a, &c.borrow().settings.explorer.favorites);
            a.set_favorites_pane_id(pane_id);
            a.set_favorites_open(true);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_favorite_opened(move |pane_id, fav_path| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        a.set_favorites_open(false);
        let show_hidden = c.borrow().show_hidden;
        let path_str = fav_path.to_string();
        let (sid, locked) = c
            .borrow_mut()
            .navigate_pane(pane_id.as_str(), path_str.clone());
        e.borrow_mut()
            .refresh_pane(pane_id.as_str(), &path_str, show_hidden);
        if let (Some(sid), false) = (sid, locked) {
            p.borrow().sync_cd(&sid, &path_str);
        }
        refresh_all(&a, &c, &p, &e);
    });

    let (weak, c, cfg) = (app.as_weak(), Rc::clone(ctrl), Arc::clone(config_service));
    app.on_favorite_add_current(move |pane_id| {
        let Some(path) = c.borrow().pane_path(pane_id.as_str()) else {
            return;
        };
        let label = path
            .trim_end_matches(['\\', '/'])
            .rsplit(['\\', '/'])
            .next()
            .filter(|s| !s.is_empty())
            .unwrap_or(&path)
            .to_string();
        let id = format!("fav-{}", std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0));
        {
            let mut st = c.borrow_mut();
            st.settings
                .explorer
                .favorites
                .push(FavoriteNode::Bookmark { id, label, path });
            let _ = cfg.save_settings(st.settings.clone());
        }
        if let Some(a) = weak.upgrade() {
            populate_favorites(&a, &c.borrow().settings.explorer.favorites);
        }
    });

    let (weak, c, cfg) = (app.as_weak(), Rc::clone(ctrl), Arc::clone(config_service));
    app.on_favorite_removed(move |fav_id| {
        {
            let mut st = c.borrow_mut();
            if remove_favorite_recursive(&mut st.settings.explorer.favorites, fav_id.as_str()) {
                let _ = cfg.save_settings(st.settings.clone());
            }
        }
        if let Some(a) = weak.upgrade() {
            populate_favorites(&a, &c.borrow().settings.explorer.favorites);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_toggle_view_mode(move |pane_id| {
        e.borrow_mut().toggle_grid_mode(pane_id.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
}
