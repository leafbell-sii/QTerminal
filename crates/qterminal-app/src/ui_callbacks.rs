use std::rc::Rc;
use std::sync::Arc;

use qterminal_core::commands::CommandInvocation;
use qterminal_core::ConfigService;
use qterminal_infra::WinClipboardAdapter;
use slint::ComponentHandle;

use crate::explorer_callbacks::{refresh_all, SharedCtrl, SharedExplorer, SharedPool};
use crate::generated::AppWindow;
use crate::platform::window_state::WindowStateTracker;
use crate::platform::winit_bridge;
use crate::session_persistence::export_session_state;
use crate::state::AppController;
use crate::viewmodel::parse_template;

pub fn bind_window_callbacks(
    app: &AppWindow,
    tracker: Arc<WindowStateTracker>,
    ctrl: &SharedCtrl,
    config_service: &Arc<ConfigService>,
) {
    let weak = app.as_weak();
    app.on_drag_window(move || {
        if let Some(a) = weak.upgrade() {
            winit_bridge::start_window_drag(a.window());
        }
    });
    let weak = app.as_weak();
    app.on_toggle_maximize(move || {
        if let Some(a) = weak.upgrade() {
            let max = winit_bridge::toggle_window_maximize(a.window());
            a.set_is_maximized(max);
        }
    });
    let weak = app.as_weak();
    app.on_minimize_window(move || {
        if let Some(a) = weak.upgrade() {
            winit_bridge::minimize_window(a.window());
        }
    });
    let (weak, c, cfg) = (app.as_weak(), Rc::clone(ctrl), Arc::clone(config_service));
    app.on_close_window(move || {
        let session = {
            let st = c.borrow();
            export_session_state(&st.workspaces, &st.active_workspace_id)
        };
        let _ = cfg.save_session(session);
        if let Some(a) = weak.upgrade() {
            winit_bridge::flush_window_state(a.window(), &tracker);
            let _ = a.hide();
        }
    });
}

pub fn bind_workspace_callbacks(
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
    app.on_viewport_resized(move |w, h| {
        {
            let mut st = c.borrow_mut();
            st.viewport_width = f64::from(w);
            st.viewport_height = f64::from(h);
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
    app.on_select_workspace(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::WorkspaceSelect {
            workspace_id: id.to_string(),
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
    app.on_close_workspace(move |id| {
        let sids = c.borrow_mut().close_workspace(id.as_str());
        for sid in sids {
            p.borrow_mut().kill_session(&sid);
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
    app.on_new_workspace(move || {
        c.borrow_mut().dispatch(CommandInvocation::WorkspaceNew {
            name: None,
            template: None,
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
    app.on_apply_template(move |tpl| {
        c.borrow_mut()
            .dispatch(CommandInvocation::LayoutApplyTemplate {
                template: parse_template(tpl.as_str()),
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
    app.on_toggle_theme(move || {
        {
            let mut st = c.borrow_mut();
            st.dark_mode = !st.dark_mode;
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
}

pub fn bind_pane_callbacks(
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
    app.on_focus_pane(move |id| {
        if let Some(ws) = c.borrow_mut().active_workspace_mut() {
            ws.focused_pane_id = id.to_string();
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
    app.on_select_tab(move |pane_id, tab_id| {
        c.borrow_mut()
            .select_pane_tab(pane_id.as_str(), tab_id.as_str());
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
    app.on_new_tab(move |pane_id| {
        c.borrow_mut().add_pane_tab(pane_id.as_str());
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
    app.on_close_tab(move |pane_id, tab_id| {
        if let Some(sid) = c
            .borrow_mut()
            .close_pane_tab(pane_id.as_str(), tab_id.as_str())
        {
            p.borrow_mut().kill_session(&sid);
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
    app.on_toggle_mode(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::PaneToggleMode {
            pane_id: Some(id.to_string()),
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
    app.on_toggle_zoom(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::PaneToggleZoom {
            pane_id: Some(id.to_string()),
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
    app.on_split_pane(move |id, horiz| {
        c.borrow_mut().dispatch(CommandInvocation::PaneSplit {
            pane_id: Some(id.to_string()),
            direction: AppController::split_direction_flag(horiz),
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
    app.on_close_pane(move |id| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().kill_session(&sid);
        }
        c.borrow_mut().dispatch(CommandInvocation::PaneClose {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
    let (c, p) = (Rc::clone(ctrl), Rc::clone(pool));
    app.on_popout_wt(move |id| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow().popout_wt(&sid);
        }
    });
    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_scroll_terminal(move |id, delta| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().scroll_lines(&sid, delta);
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
    app.on_terminal_select_start(move |id, x, y| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().begin_selection(&sid, x, y);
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
    app.on_terminal_select_move(move |id, x, y| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().update_selection(&sid, x, y);
            if let Some(a) = weak.upgrade() {
                refresh_all(&a, &c, &p, &e);
            }
        }
    });
    let (c, p) = (Rc::clone(ctrl), Rc::clone(pool));
    app.on_terminal_paste(move |id| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            if let Some(text) = WinClipboardAdapter::get_text() {
                p.borrow_mut().paste_text(&sid, &text);
            }
        }
    });
    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_update_split_ratio(move |id, ratio| {
        c.borrow_mut().update_ratio(id.as_str(), f64::from(ratio));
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
    app.on_reset_split_ratio(move |id| {
        c.borrow_mut().reset_ratio(id.as_str());
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
}
