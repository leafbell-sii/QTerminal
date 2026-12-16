#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dispatch;
mod i18n;
mod platform;
mod state;
mod viewmodel;

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use qterminal_core::commands::CommandInvocation;
use qterminal_core::ConfigService;
use qterminal_infra::JsonStorageAdapter;
use slint::ComponentHandle;

use crate::platform::winit_bridge;
use crate::state::AppController;
use crate::viewmodel::{parse_template, sync_ui};

pub mod generated {
    #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)]
    slint::include_modules!();
}
use generated::AppWindow;

fn bind_window_callbacks(app: &AppWindow) {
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
    let weak = app.as_weak();
    app.on_close_window(move || {
        if let Some(a) = weak.upgrade() {
            let _ = a.hide();
        }
    });
}

fn bind_workspace_callbacks(app: &AppWindow, ctrl: &Rc<RefCell<AppController>>) {
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_viewport_resized(move |w, h| {
        let mut st = c.borrow_mut();
        st.viewport_width = f64::from(w);
        st.viewport_height = f64::from(h);
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_select_workspace(move |id| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::WorkspaceSelect {
            workspace_id: id.to_string(),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_new_workspace(move || {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::WorkspaceNew {
            name: None,
            template: None,
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_apply_template(move |tpl| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::LayoutApplyTemplate {
            template: parse_template(tpl.as_str()),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_toggle_theme(move || {
        let mut st = c.borrow_mut();
        st.dark_mode = !st.dark_mode;
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
}

fn bind_pane_callbacks(app: &AppWindow, ctrl: &Rc<RefCell<AppController>>) {
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_focus_pane(move |id| {
        let mut st = c.borrow_mut();
        if let Some(ws) = st.active_workspace_mut() {
            ws.focused_pane_id = id.to_string();
        }
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_toggle_mode(move |id| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::PaneToggleMode {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_toggle_zoom(move |id| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::PaneToggleZoom {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_split_pane(move |id, horiz| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::PaneSplit {
            pane_id: Some(id.to_string()),
            direction: AppController::split_direction_flag(horiz),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_close_pane(move |id| {
        let mut st = c.borrow_mut();
        st.dispatch(CommandInvocation::PaneClose {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_update_split_ratio(move |id, ratio| {
        let mut st = c.borrow_mut();
        st.update_ratio(id.as_str(), f64::from(ratio));
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
    let weak = app.as_weak();
    let c = Rc::clone(ctrl);
    app.on_reset_split_ratio(move |id| {
        let mut st = c.borrow_mut();
        st.reset_ratio(id.as_str());
        if let Some(a) = weak.upgrade() {
            sync_ui(&a, &st);
        }
    });
}

fn main() -> Result<(), slint::PlatformError> {
    let storage = Arc::new(JsonStorageAdapter::resolve_default());
    let config_service = ConfigService::new(storage);
    let bundle = config_service.load_all().ok();

    let default_dir = std::env::var("USERPROFILE")
        .ok()
        .or_else(|| bundle.as_ref().and_then(|b| b.known_folders.desktop.clone()))
        .unwrap_or_else(|| r"C:\".to_string());
    let ctrl = Rc::new(RefCell::new(AppController::from_bundle(
        bundle.as_ref(),
        default_dir,
    )));
    let app = AppWindow::new()?;

    sync_ui(&app, &ctrl.borrow());

    {
        let weak = app.as_weak();
        let ctrl = Rc::clone(&ctrl);
        winit_bridge::attach_winit_input_bridge(app.window(), move |key_ev| {
            let handled = ctrl.borrow_mut().handle_key_event(key_ev);
            if handled {
                if let Some(app) = weak.upgrade() {
                    sync_ui(&app, &ctrl.borrow());
                }
            }
            handled
        });
    }

    bind_window_callbacks(&app);
    bind_workspace_callbacks(&app, &ctrl);
    bind_pane_callbacks(&app, &ctrl);

    app.run()
}
