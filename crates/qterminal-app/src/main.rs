#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dispatch;
mod explorer_callbacks;
mod explorer_controller;
mod explorer_format;
mod i18n;
mod modal_callbacks;
mod platform;
mod state;
mod terminal_pool;
mod ui_callbacks;
mod viewmodel;

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use qterminal_core::ConfigService;
use qterminal_infra::JsonStorageAdapter;
use qterminal_term_ui::input::VtModifiers;
use slint::{ComponentHandle, Timer, TimerMode};

use crate::explorer_callbacks::{bind_explorer_callbacks, refresh_all};
use crate::explorer_controller::ExplorerController;
use crate::modal_callbacks::bind_modal_callbacks;
use crate::platform::winit_bridge::{self, WinitInputEvent};
use crate::state::AppController;
use crate::terminal_pool::TerminalPool;
use crate::ui_callbacks::{bind_pane_callbacks, bind_window_callbacks, bind_workspace_callbacks};
use crate::viewmodel::sync_ui;

pub mod generated {
    #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)]
    slint::include_modules!();
}
use generated::AppWindow;

fn main() -> Result<(), slint::PlatformError> {
    let storage = Arc::new(JsonStorageAdapter::resolve_default());
    let config_service = Arc::new(ConfigService::new(storage));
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
    let explorer = Rc::new(RefCell::new(ExplorerController::new(
        bundle.as_ref().map(|b| b.file_colors.clone()),
    )));

    let app = AppWindow::new()?;
    refresh_all(&app, &ctrl, &pool, &explorer);

    {
        let (weak, c, p, e) = (
            app.as_weak(),
            Rc::clone(&ctrl),
            Rc::clone(&pool),
            Rc::clone(&explorer),
        );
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
                        refresh_all(&a, &c, &p, &e);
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

    let frame_timer = Timer::default();
    {
        let (weak, c, p, e) = (
            app.as_weak(),
            Rc::clone(&ctrl),
            Rc::clone(&pool),
            Rc::clone(&explorer),
        );
        frame_timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
            let pty_changed = p.borrow_mut().drain_events();
            let dirty_panes = e.borrow_mut().drain_dirty_watches();
            let fs_changed = !dirty_panes.is_empty();
            if fs_changed {
                let ctrl_ref = c.borrow();
                let mut exp_mut = e.borrow_mut();
                for pane_id in dirty_panes {
                    if let Some(path) = ctrl_ref.pane_path(&pane_id) {
                        exp_mut.refresh_pane(&pane_id, &path, false);
                    }
                }
            }
            if pty_changed || fs_changed {
                if let Some(a) = weak.upgrade() {
                    let ctrl_ref = c.borrow();
                    let mut pool_mut = p.borrow_mut();
                    let mut exp_mut = e.borrow_mut();
                    sync_ui(&a, &ctrl_ref, &mut pool_mut, &mut exp_mut);
                }
            }
        });
    }

    bind_window_callbacks(&app);
    bind_workspace_callbacks(&app, &ctrl, &pool, &explorer);
    bind_pane_callbacks(&app, &ctrl, &pool, &explorer);
    bind_explorer_callbacks(&app, &ctrl, &pool, &explorer);
    bind_modal_callbacks(&app, &ctrl, &pool, &explorer, &config_service);

    app.run()
}
