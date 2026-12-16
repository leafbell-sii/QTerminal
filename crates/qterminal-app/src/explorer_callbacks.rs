use std::cell::RefCell;
use std::rc::Rc;

use slint::ComponentHandle;

use crate::explorer_controller::ExplorerController;
use crate::generated::AppWindow;
use crate::state::AppController;
use crate::terminal_pool::TerminalPool;
use crate::viewmodel::sync_ui;

pub type SharedCtrl = Rc<RefCell<AppController>>;
pub type SharedPool = Rc<RefCell<TerminalPool>>;
pub type SharedExplorer = Rc<RefCell<ExplorerController>>;

pub fn refresh_all(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
) {
    let mut c = ctrl.borrow_mut();
    let mut p = pool.borrow_mut();
    let mut e = explorer.borrow_mut();
    c.ensure_terminal_spawned(&mut p);
    sync_ui(app, &c, &mut p, &mut e);
}

pub fn bind_explorer_callbacks(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
) {
    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_navigate(move |pane_id, raw_path| {
        let target = raw_path.trim().to_string();
        if target.is_empty() {
            return;
        }
        let show_hidden = c.borrow().show_hidden;
        if std::path::Path::new(&target).is_dir() {
            let (sid, locked) = c.borrow_mut().navigate_pane(pane_id.as_str(), target.clone());
            e.borrow_mut().refresh_pane(pane_id.as_str(), &target, show_hidden);
            if let (Some(sid), false) = (sid, locked) {
                p.borrow().sync_cd(&sid, &target);
            }
        } else {
            c.borrow_mut().status_text = format!("경로를 찾을 수 없습니다: {target}");
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_back(move |pane_id| {
        let nav = c.borrow_mut().navigate_history(pane_id.as_str(), -1);
        if let Some((path, sid, locked)) = nav {
            let show_hidden = c.borrow().show_hidden;
            e.borrow_mut().refresh_pane(pane_id.as_str(), &path, show_hidden);
            if let (Some(sid), false) = (sid, locked) {
                p.borrow().sync_cd(&sid, &path);
            }
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_forward(move |pane_id| {
        let nav = c.borrow_mut().navigate_history(pane_id.as_str(), 1);
        if let Some((path, sid, locked)) = nav {
            let show_hidden = c.borrow().show_hidden;
            e.borrow_mut().refresh_pane(pane_id.as_str(), &path, show_hidden);
            if let (Some(sid), false) = (sid, locked) {
                p.borrow().sync_cd(&sid, &path);
            }
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_sort(move |pane_id, field| {
        e.borrow_mut().toggle_sort(pane_id.as_str(), field.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_toggle_filter(move |pane_id| {
        e.borrow_mut().toggle_filter(pane_id.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_filter_changed(move |pane_id, query| {
        e.borrow_mut()
            .set_filter_query(pane_id.as_str(), query.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_up(move |pane_id| {
        let cur = c.borrow().pane_path(pane_id.as_str());
        if let Some(parent) = cur.as_deref().and_then(ExplorerController::navigate_up) {
            let show_hidden = c.borrow().show_hidden;
            let (sid, locked) = c.borrow_mut().navigate_pane(pane_id.as_str(), parent.clone());
            e.borrow_mut().refresh_pane(pane_id.as_str(), &parent, show_hidden);
            if let (Some(sid), false) = (sid, locked) {
                p.borrow().sync_cd(&sid, &parent);
            }
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_refresh(move |pane_id| {
        if let Some(path) = c.borrow().pane_path(pane_id.as_str()) {
            let show_hidden = c.borrow().show_hidden;
            e.borrow_mut().refresh_pane(pane_id.as_str(), &path, show_hidden);
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_new_folder(move |pane_id| {
        if let Some(path) = c.borrow().pane_path(pane_id.as_str()) {
            let show_hidden = c.borrow().show_hidden;
            let msg = e
                .borrow_mut()
                .create_new_folder(pane_id.as_str(), &path, show_hidden);
            c.borrow_mut().status_text = match msg {
                Ok(s) | Err(s) => s,
            };
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_copy(move |pane_id| {
        let msg = e.borrow().copy_selected(pane_id.as_str());
        c.borrow_mut().status_text = match msg {
            Ok(s) | Err(s) => s,
        };
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_paste(move |pane_id| {
        if let Some(path) = c.borrow().pane_path(pane_id.as_str()) {
            let show_hidden = c.borrow().show_hidden;
            let msg = e.borrow_mut().paste_into(pane_id.as_str(), &path, show_hidden);
            c.borrow_mut().status_text = match msg {
                Ok(s) | Err(s) => s,
            };
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_delete(move |pane_id| {
        if let Some(path) = c.borrow().pane_path(pane_id.as_str()) {
            let show_hidden = c.borrow().show_hidden;
            let msg = e.borrow_mut().delete_selected(pane_id.as_str(), &path, show_hidden);
            c.borrow_mut().status_text = match msg {
                Ok(s) | Err(s) => s,
            };
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_select(move |pane_id, entry_path| {
        e.borrow_mut()
            .select_entry(pane_id.as_str(), entry_path.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_open(move |pane_id, entry_path| {
        let next_dir = e
            .borrow_mut()
            .open_entry(pane_id.as_str(), entry_path.as_str());
        if let Some(dir) = next_dir {
            let show_hidden = c.borrow().show_hidden;
            let (sid, locked) = c.borrow_mut().navigate_pane(pane_id.as_str(), dir.clone());
            e.borrow_mut().refresh_pane(pane_id.as_str(), &dir, show_hidden);
            if let (Some(sid), false) = (sid, locked) {
                p.borrow().sync_cd(&sid, &dir);
            }
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_save_preview(move |pane_id, content| {
        let msg = e
            .borrow_mut()
            .save_preview(pane_id.as_str(), content.as_str());
        c.borrow_mut().status_text = match msg {
            Ok(s) | Err(s) => s,
        };
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_close_preview(move |pane_id| {
        e.borrow_mut().close_preview(pane_id.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
}
