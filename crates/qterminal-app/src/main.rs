#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dispatch;
mod explorer_callbacks;
mod explorer_controller;
mod explorer_extras;
mod explorer_format;
mod explorer_modal_callbacks;
mod explorer_ops;
mod i18n;
mod icon_bridge;
mod modal_callbacks;
mod platform;
mod session_persistence;
mod state;
mod terminal_callbacks;
mod terminal_pool;
mod ui_callbacks;
mod viewmodel;

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use qterminal_core::ConfigService;
use qterminal_infra::{JsonStorageAdapter, WinClipboardAdapter};
use qterminal_term_ui::input::VtModifiers;
use slint::{ComponentHandle, Timer, TimerMode};

use crate::explorer_callbacks::{bind_explorer_callbacks, refresh_all};
use crate::explorer_controller::ExplorerController;
use crate::explorer_extras::bind_explorer_extra_callbacks;
use crate::explorer_modal_callbacks::{bind_explorer_modal_callbacks, open_rename_prompt};
use crate::modal_callbacks::bind_modal_callbacks;
use crate::platform::fonts::resolve_installed_fonts;
use crate::platform::window_state::WindowStateTracker;
use crate::platform::winit_bridge::{self, WinitInputEvent};
use crate::state::AppController;
use crate::terminal_callbacks::{bind_terminal_callbacks, open_bg_manager, open_shell_menu};
use crate::terminal_pool::TerminalPool;
use crate::ui_callbacks::{bind_pane_callbacks, bind_workspace_callbacks, bind_window_callbacks};
use crate::viewmodel::sync_ui;

pub mod generated {
    #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)]
    slint::include_modules!();
}
use generated::{AppWindow, Tokens};

fn main() -> Result<(), slint::PlatformError> {
    let storage = Arc::new(JsonStorageAdapter::resolve_default());
    let config_service = Arc::new(ConfigService::new(storage));
    let bundle = config_service.load_all().ok();

    let data_dir = bundle
        .as_ref()
        .map(|b| PathBuf::from(&b.data_dir))
        .unwrap_or_else(|| PathBuf::from("."));
    let preferred_mono = bundle
        .as_ref()
        .map(|b| b.settings.font.terminal_family.as_str());
    let resolved_fonts = resolve_installed_fonts(preferred_mono);
    let (font_size, line_height, scrollback) = bundle
        .as_ref()
        .map(|b| {
            (
                b.settings.font.terminal_size_px as f32,
                b.settings.font.terminal_line_height as f32,
                b.settings.terminal.scrollback_lines as usize,
            )
        })
        .unwrap_or((13.0, 1.2, 5000));

    let default_dir = std::env::var("USERPROFILE")
        .ok()
        .or_else(|| bundle.as_ref().and_then(|b| b.known_folders.desktop.clone()))
        .unwrap_or_else(|| r"C:\".to_string());

    let pool = Rc::new(RefCell::new(TerminalPool::new(
        data_dir,
        &resolved_fonts.mono_family,
        font_size,
        line_height,
        scrollback,
    )));
    let preferred_shell = bundle
        .as_ref()
        .map(|b| b.settings.terminal.default_shell_profile_id.as_str());
    let default_shell = pool.borrow().resolve_default_shell_profile(preferred_shell);

    let ctrl = Rc::new(RefCell::new(AppController::from_bundle(
        bundle.as_ref(),
        default_dir,
        default_shell,
    )));
    let explorer = Rc::new(RefCell::new(ExplorerController::new(
        bundle.as_ref().map(|b| b.file_colors.clone()),
    )));
    let window_tracker = WindowStateTracker::new(Arc::clone(&config_service));

    let app = AppWindow::new()?;
    {
        let tokens = app.global::<Tokens>();
        tokens.set_font_ui(slint::SharedString::from(resolved_fonts.ui_family.as_str()));
        tokens.set_font_mono(slint::SharedString::from(resolved_fonts.mono_family.as_str()));
    }
    refresh_all(&app, &ctrl, &pool, &explorer);

    {
        let (weak, c, p, e) = (
            app.as_weak(),
            Rc::clone(&ctrl),
            Rc::clone(&pool),
            Rc::clone(&explorer),
        );
        winit_bridge::attach_winit_input_bridge(
            app.window(),
            Arc::clone(&window_tracker),
            move |input| match input {
                WinitInputEvent::MaximizedChanged(max) => {
                    if let Some(a) = weak.upgrade() {
                        a.set_is_maximized(max);
                    }
                    false
                }
                WinitInputEvent::ImePreedit(text) => {
                    let changed = {
                        let mut st = c.borrow_mut();
                        if st.ime_preedit != text {
                            st.ime_preedit = text;
                            true
                        } else {
                            false
                        }
                    };
                    if changed {
                        if let Some(a) = weak.upgrade() {
                            refresh_all(&a, &c, &p, &e);
                        }
                    }
                    false
                }
                WinitInputEvent::DroppedFile(path) => {
                    let path_str = path.to_string_lossy().into_owned();
                    if let Some(sid) = c.borrow().focused_terminal_session_id() {
                        p.borrow_mut().insert_dropped_paths(&sid, &[path_str]);
                        return true;
                    }
                    let focused_id = c
                        .borrow()
                        .active_workspace()
                        .map(|w| w.focused_pane_id.clone());
                    if let Some(pane_id) = focused_id {
                        let dest = c.borrow().pane_path(&pane_id);
                        let show_hidden = c.borrow().show_hidden;
                        if let Some(dest_dir) = dest {
                            let msg = e.borrow_mut().copy_dropped_files(
                                &pane_id,
                                &dest_dir,
                                &[path_str],
                                show_hidden,
                            );
                            c.borrow_mut().status_text = match msg {
                                Ok(s) | Err(s) => s,
                            };
                            if let Some(a) = weak.upgrade() {
                                refresh_all(&a, &c, &p, &e);
                            }
                            return true;
                        }
                    }
                    false
                }
                WinitInputEvent::ImeCommit(text) => {
                    let targets = c.borrow().active_terminal_input_targets();
                    if !targets.is_empty() {
                        p.borrow_mut().send_committed_text_targets(&targets, &text);
                        return true;
                    }
                    false
                }
                WinitInputEvent::KeyDown { event, text } => {
                    if event.code == "F2"
                        && !event.ctrl_key
                        && !event.alt_key
                        && !event.shift_key
                        && !event.is_composing
                        && c.borrow().focused_terminal_session_id().is_none()
                    {
                        let focused = c
                            .borrow()
                            .active_workspace()
                            .map(|w| w.focused_pane_id.clone());
                        if let Some(pane_id) = focused {
                            if let Some(sel) = e.borrow().selected_path(&pane_id) {
                                if let Some(a) = weak.upgrade() {
                                    open_rename_prompt(&a, &pane_id, &sel);
                                    return true;
                                }
                            }
                        }
                    }
                    let handled = c.borrow_mut().handle_key_event(event.clone());
                    if handled {
                        let toggle_filter_pane = c.borrow_mut().take_pending_filter_toggle();
                        if let Some(pane_id) = toggle_filter_pane {
                            e.borrow_mut().toggle_filter(&pane_id);
                        }
                        let do_copy = std::mem::take(&mut c.borrow_mut().pending_terminal_copy);
                        if do_copy {
                            if let Some(sid) = c.borrow().focused_terminal_session_id() {
                                if let Some(text) = p.borrow_mut().copy_selection(&sid) {
                                    let _ = WinClipboardAdapter::set_text(&text);
                                    c.borrow_mut().status_text = "터미널 선택 복사 완료".to_string();
                                }
                            }
                        }
                        let do_paste = std::mem::take(&mut c.borrow_mut().pending_terminal_paste);
                        if do_paste {
                            if let Some(sid) = c.borrow().focused_terminal_session_id() {
                                if let Some(text) = WinClipboardAdapter::get_text() {
                                    p.borrow_mut().paste_text(&sid, &text);
                                }
                            }
                        }
                        let shell_pane = c.borrow_mut().pending_shell_menu_pane.take();
                        let kill_pane = c.borrow_mut().pending_kill_pane.take();
                        let open_bg = std::mem::take(&mut c.borrow_mut().pending_bg_manager);
                        if let Some(pid) = kill_pane {
                            if let Some(sid) = c.borrow().session_id_for_pane(&pid) {
                                p.borrow_mut().kill_session(&sid);
                            }
                            c.borrow_mut().clear_pane_session(&pid);
                        }
                        if let Some(a) = weak.upgrade() {
                            if let Some(pid) = shell_pane {
                                open_shell_menu(&a, &p.borrow(), &pid);
                            }
                            if open_bg {
                                open_bg_manager(&a, &p.borrow());
                            }
                            refresh_all(&a, &c, &p, &e);
                        }
                        return true;
                    }
                    if !event.is_composing {
                        let targets = c.borrow().active_terminal_input_targets();
                        if !targets.is_empty() {
                            p.borrow_mut().send_key_targets(
                                &targets,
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
            },
        );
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
            let (pty_changed, cwd_updates) = p.borrow_mut().drain_events();
            if !cwd_updates.is_empty() {
                let synced = c.borrow_mut().apply_terminal_cwd_updates(&cwd_updates);
                let show_hidden = c.borrow().show_hidden;
                let mut exp_mut = e.borrow_mut();
                for (pane_id, new_dir) in synced {
                    exp_mut.refresh_pane(&pane_id, &new_dir, show_hidden);
                }
            }
            let dirty_panes = e.borrow_mut().drain_dirty_watches();
            let fs_changed = !dirty_panes.is_empty();
            if fs_changed {
                let ctrl_ref = c.borrow();
                let mut exp_mut = e.borrow_mut();
                for pane_id in dirty_panes {
                    if let Some(path) = ctrl_ref.pane_path(&pane_id) {
                        exp_mut.refresh_pane(&pane_id, &path, ctrl_ref.show_hidden);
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

    bind_window_callbacks(&app, window_tracker, &ctrl, &config_service);
    bind_workspace_callbacks(&app, &ctrl, &pool, &explorer);
    bind_pane_callbacks(&app, &ctrl, &pool, &explorer);
    bind_explorer_callbacks(&app, &ctrl, &pool, &explorer);
    bind_explorer_extra_callbacks(&app, &ctrl, &pool, &explorer, &config_service);
    bind_explorer_modal_callbacks(&app, &ctrl, &pool, &explorer);
    bind_terminal_callbacks(&app, &ctrl, &pool, &explorer);
    bind_modal_callbacks(&app, &ctrl, &pool, &explorer, &config_service);

    app.run()
}
