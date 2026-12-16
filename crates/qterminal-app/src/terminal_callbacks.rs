use std::rc::Rc;

use qterminal_core::commands::CommandInvocation;
use qterminal_protocol::PaneViewModeDto;
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};

use crate::explorer_callbacks::{refresh_all, SharedCtrl, SharedExplorer, SharedPool};
use crate::generated::{AppWindow, BgTerminalItem, ShellProfileItem};
use crate::terminal_pool::TerminalPool;

pub fn populate_shell_profiles(app: &AppWindow, pool: &TerminalPool) {
    let items: Vec<ShellProfileItem> = pool
        .list_profiles()
        .into_iter()
        .map(|p| ShellProfileItem {
            id: SharedString::from(p.id),
            label: SharedString::from(p.name),
        })
        .collect();
    app.set_shell_profiles(ModelRc::new(VecModel::from(items)));
}

pub fn populate_bg_terminals(app: &AppWindow, pool: &TerminalPool) {
    let items: Vec<BgTerminalItem> = pool
        .list_sessions()
        .into_iter()
        .map(|s| BgTerminalItem {
            session_id: SharedString::from(s.session_id),
            label: SharedString::from(s.title.unwrap_or_else(|| s.shell_profile_id.clone())),
            cwd: SharedString::from(s.cwd),
            status: SharedString::from(format!("{:?}", s.status)),
            elevated: s.elevated,
        })
        .collect();
    app.set_bg_terminals(ModelRc::new(VecModel::from(items)));
}

pub fn open_shell_menu(app: &AppWindow, pool: &TerminalPool, pane_id: &str) {
    populate_shell_profiles(app, pool);
    app.set_shell_menu_pane_id(SharedString::from(pane_id));
    app.set_shell_menu_open(true);
}

pub fn open_bg_manager(app: &AppWindow, pool: &TerminalPool) {
    populate_bg_terminals(app, pool);
    app.set_bg_terminals_open(true);
}

pub fn bind_terminal_callbacks(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
) {
    let (weak, p) = (app.as_weak(), Rc::clone(pool));
    app.on_open_shell_menu(move |pane_id| {
        if let Some(a) = weak.upgrade() {
            open_shell_menu(&a, &p.borrow(), pane_id.as_str());
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_spawn_shell_profile(move |pane_id, profile_id, elevated| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        a.set_shell_menu_open(false);
        let pid = pane_id.as_str();
        if let Some(old_sid) = c.borrow().session_id_for_pane(pid) {
            p.borrow_mut().kill_session(&old_sid);
        }
        {
            let mut st = c.borrow_mut();
            if let Some(ws) = st.active_workspace_mut() {
                if let Some(pane) = ws.panes.get_mut(pid) {
                    let idx = pane
                        .tabs
                        .iter()
                        .position(|t| t.id == pane.active_tab_id)
                        .unwrap_or(0);
                    if let Some(tab) = pane.tabs.get_mut(idx) {
                        tab.active_view = PaneViewModeDto::Terminal;
                        tab.shell_profile_id = profile_id.to_string();
                        tab.elevated = elevated;
                        tab.terminal_session_id = None;
                    }
                }
            }
        }
        refresh_all(&a, &c, &p, &e);
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_kill_terminal(move |pane_id| {
        let pid = pane_id.as_str();
        if let Some(sid) = c.borrow().session_id_for_pane(pid) {
            p.borrow_mut().kill_session(&sid);
        }
        c.borrow_mut().clear_pane_session(pid);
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
    app.on_toggle_sync_lock(move |pane_id| {
        c.borrow_mut().dispatch(CommandInvocation::SyncToggleLock {
            pane_id: Some(pane_id.to_string()),
        });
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
    app.on_toggle_broadcast(move || {
        c.borrow_mut()
            .dispatch(CommandInvocation::TerminalToggleBroadcast);
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, p) = (app.as_weak(), Rc::clone(pool));
    app.on_bg_refresh(move || {
        if let Some(a) = weak.upgrade() {
            populate_bg_terminals(&a, &p.borrow());
        }
    });

    let p = Rc::clone(pool);
    app.on_bg_popout(move |sid| {
        p.borrow().popout_wt(sid.as_str());
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_bg_kill(move |sid| {
        p.borrow_mut().kill_session(sid.as_str());
        c.borrow_mut().clear_session_by_id(sid.as_str());
        if let Some(a) = weak.upgrade() {
            populate_bg_terminals(&a, &p.borrow());
            refresh_all(&a, &c, &p, &e);
        }
    });
}
