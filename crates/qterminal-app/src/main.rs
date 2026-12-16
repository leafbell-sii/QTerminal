#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dispatch;
mod i18n;
mod platform;
mod state;
mod terminal_pool;
mod viewmodel;

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use qterminal_core::commands::CommandInvocation;
use qterminal_core::ConfigService;
use qterminal_infra::JsonStorageAdapter;
use qterminal_term_ui::input::VtModifiers;
use slint::{ComponentHandle, Timer, TimerMode};

use crate::platform::winit_bridge::{self, WinitInputEvent};
use crate::state::AppController;
use crate::terminal_pool::TerminalPool;
use crate::viewmodel::{parse_template, sync_ui};

pub mod generated {
    #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)]
    slint::include_modules!();
}
use generated::AppWindow;

type SharedCtrl = Rc<RefCell<AppController>>;
type SharedPool = Rc<RefCell<TerminalPool>>;

fn refresh(app: &AppWindow, ctrl: &SharedCtrl, pool: &SharedPool) {
    let mut c = ctrl.borrow_mut();
    let mut p = pool.borrow_mut();
    c.ensure_terminal_spawned(&mut p);
    sync_ui(app, &c, &mut p);
}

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

fn bind_workspace_callbacks(app: &AppWindow, ctrl: &SharedCtrl, pool: &SharedPool) {
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_viewport_resized(move |w, h| {
        {
            let mut st = c.borrow_mut();
            st.viewport_width = f64::from(w);
            st.viewport_height = f64::from(h);
        }
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_select_workspace(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::WorkspaceSelect {
            workspace_id: id.to_string(),
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_new_workspace(move || {
        c.borrow_mut().dispatch(CommandInvocation::WorkspaceNew {
            name: None,
            template: None,
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_apply_template(move |tpl| {
        c.borrow_mut()
            .dispatch(CommandInvocation::LayoutApplyTemplate {
                template: parse_template(tpl.as_str()),
            });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_toggle_theme(move || {
        {
            let mut st = c.borrow_mut();
            st.dark_mode = !st.dark_mode;
        }
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
}

fn bind_pane_callbacks(app: &AppWindow, ctrl: &SharedCtrl, pool: &SharedPool) {
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_focus_pane(move |id| {
        if let Some(ws) = c.borrow_mut().active_workspace_mut() {
            ws.focused_pane_id = id.to_string();
        }
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_toggle_mode(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::PaneToggleMode {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_toggle_zoom(move |id| {
        c.borrow_mut().dispatch(CommandInvocation::PaneToggleZoom {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_split_pane(move |id, horiz| {
        c.borrow_mut().dispatch(CommandInvocation::PaneSplit {
            pane_id: Some(id.to_string()),
            direction: AppController::split_direction_flag(horiz),
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_close_pane(move |id| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().kill_session(&sid);
        }
        c.borrow_mut().dispatch(CommandInvocation::PaneClose {
            pane_id: Some(id.to_string()),
        });
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (c, p) = (Rc::clone(ctrl), Rc::clone(pool));
    app.on_popout_wt(move |id| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow().popout_wt(&sid);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_scroll_terminal(move |id, delta| {
        if let Some(sid) = c.borrow().session_id_for_pane(id.as_str()) {
            p.borrow_mut().scroll_lines(&sid, delta);
            if let Some(a) = weak.upgrade() {
                refresh(&a, &c, &p);
            }
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_update_split_ratio(move |id, ratio| {
        c.borrow_mut().update_ratio(id.as_str(), f64::from(ratio));
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
    let (weak, c, p) = (app.as_weak(), Rc::clone(ctrl), Rc::clone(pool));
    app.on_reset_split_ratio(move |id| {
        c.borrow_mut().reset_ratio(id.as_str());
        if let Some(a) = weak.upgrade() {
            refresh(&a, &c, &p);
        }
    });
}

fn main() -> Result<(), slint::PlatformError> {
    let storage = Arc::new(JsonStorageAdapter::resolve_default());
    let config_service = ConfigService::new(storage);
    let bundle = config_service.load_all().ok();

    let data_dir = bundle
        .as_ref()
        .map(|b| PathBuf::from(&b.data_dir))
        .unwrap_or_else(|| PathBuf::from("."));
    let (font_family, font_size, line_height, scrollback) = bundle
        .as_ref()
        .map(|b| {
            let fam = b
                .settings
                .font
                .terminal_family
                .split(',')
                .next()
                .unwrap_or("Cascadia Mono")
                .trim()
                .to_string();
            (
                fam,
                b.settings.font.terminal_size_px as f32,
                b.settings.font.terminal_line_height as f32,
                b.settings.terminal.scrollback_lines as usize,
            )
        })
        .unwrap_or_else(|| ("Cascadia Mono".to_string(), 13.0, 1.2, 5000));

    let default_dir = std::env::var("USERPROFILE")
        .ok()
        .or_else(|| bundle.as_ref().and_then(|b| b.known_folders.desktop.clone()))
        .unwrap_or_else(|| r"C:\".to_string());

    let ctrl = Rc::new(RefCell::new(AppController::from_bundle(
        bundle.as_ref(),
        default_dir,
    )));
    let pool = Rc::new(RefCell::new(TerminalPool::new(
        data_dir,
        &font_family,
        font_size,
        line_height,
        scrollback,
    )));

    let app = AppWindow::new()?;
    refresh(&app, &ctrl, &pool);

    // Winit physical ScanCode + Korean IME + Terminal VT input bridge
    {
        let (weak, c, p) = (app.as_weak(), Rc::clone(&ctrl), Rc::clone(&pool));
        winit_bridge::attach_winit_input_bridge(app.window(), move |input| match input {
            WinitInputEvent::ImeCommit(text) => {
                if let Some(sid) = c.borrow().focused_terminal_session_id() {
                    p.borrow_mut().send_committed_text(&sid, &text);
                    return true;
                }
                false
            }
            WinitInputEvent::KeyDown { event, text } => {
                let handled = c.borrow_mut().handle_key_event(event.clone());
                if handled {
                    if let Some(a) = weak.upgrade() {
                        refresh(&a, &c, &p);
                    }
                    return true;
                }
                if !event.is_composing {
                    if let Some(sid) = c.borrow().focused_terminal_session_id() {
                        p.borrow_mut().send_key(
                            &sid,
                            &event.code,
                            text.as_deref(),
                            VtModifiers {
                                ctrl: event.ctrl_key,
                                alt: event.alt_key,
                                shift: event.shift_key,
                            },
                        );
                        return true;
                    }
                }
                false
            }
        });
    }

    // 60 FPS PTY drain & dirty-surface render timer
    let pty_timer = Timer::default();
    {
        let (weak, c, p) = (app.as_weak(), Rc::clone(&ctrl), Rc::clone(&pool));
        pty_timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
            let changed = p.borrow_mut().drain_events();
            if changed {
                if let Some(a) = weak.upgrade() {
                    let ctrl_ref = c.borrow();
                    let mut pool_mut = p.borrow_mut();
                    sync_ui(&a, &ctrl_ref, &mut pool_mut);
                }
            }
        });
    }

    bind_window_callbacks(&app);
    bind_workspace_callbacks(&app, &ctrl, &pool);
    bind_pane_callbacks(&app, &ctrl, &pool);

    app.run()
}
