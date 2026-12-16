mod commands;
mod protocol_icon;
mod state;
mod window_state;

use std::sync::atomic::Ordering;
use std::sync::Arc;

use qterminal_protocol::{ElevatedHelperDisconnectedEvent, TerminalSessionsChangedEvent};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::state::AppState;

const FS_DIR_CHANGED_EVENT: &str = "fs:dir-changed";
const ELEVATED_HELPER_DISCONNECTED_EVENT: &str = "elevated-helper:disconnected";
const EXTERNAL_APP_STATUS_CHANGED_EVENT: &str = "external-app:status-changed";
const TERMINAL_SESSIONS_CHANGED_EVENT: &str = "terminal:sessions-changed";
const TERMINAL_NOTIFICATION_EVENT: &str = "terminal:notification";
const TERMINAL_FOCUS_SESSION_EVENT: &str = "terminal:focus-session";
const SLEEP_PREVENTION_CHANGED_EVENT: &str = "system:sleep-prevention-changed";
const WINDOW_CONFIRM_CLOSE_ELEVATED_EVENT: &str = "window:confirm-close-elevated";

/// In Release builds, disable WebView2 browser accelerator keys so Edge shortcuts
/// (Ctrl+Shift+P, Ctrl+Shift+T, Ctrl+W, Ctrl+Tab, Alt+Arrows, F5, F7) reach our
/// ScanCode router. Debug builds keep them enabled for DevTools (F12 / Ctrl+Shift+I).
const fn allow_browser_accelerator_keys() -> bool {
    cfg!(debug_assertions)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol(
            protocol_icon::ICON_PROTOCOL_SCHEME,
            protocol_icon::handle_icon_request_async,
        )
        .setup(|app| {
            let fs_emitter = app.handle().clone();
            let helper_emitter = app.handle().clone();
            let ext_app_emitter = app.handle().clone();
            let sessions_emitter = app.handle().clone();
            let notif_emitter = app.handle().clone();
            let notif_click_handle = app.handle().clone();
            let sleep_emitter = app.handle().clone();
            let app_state = AppState::bootstrap(
                Arc::new(move |evt| {
                    let _ = fs_emitter.emit(FS_DIR_CHANGED_EVENT, evt);
                }),
                Arc::new(move |reason, affected_session_ids| {
                    let _ = helper_emitter.emit(
                        ELEVATED_HELPER_DISCONNECTED_EVENT,
                        ElevatedHelperDisconnectedEvent {
                            reason,
                            affected_session_ids,
                        },
                    );
                }),
                Arc::new(move |evt| {
                    let _ = ext_app_emitter.emit(EXTERNAL_APP_STATUS_CHANGED_EVENT, evt);
                }),
                Arc::new(move |sessions| {
                    let _ = sessions_emitter.emit(
                        TERMINAL_SESSIONS_CHANGED_EVENT,
                        TerminalSessionsChangedEvent { sessions },
                    );
                }),
                Arc::new(move |evt| {
                    let _ = notif_emitter.emit(TERMINAL_NOTIFICATION_EVENT, evt);
                }),
                Arc::new(move |session_id| {
                    if let Some(win) = notif_click_handle.get_webview_window("main") {
                        let _ = win.unminimize();
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                    let _ = notif_click_handle.emit(TERMINAL_FOCUS_SESSION_EVENT, session_id);
                }),
                Arc::new(move |sleep_state| {
                    let _ = sleep_emitter.emit(SLEEP_PREVENTION_CHANGED_EVENT, sleep_state);
                }),
            );
            let config_service = Arc::clone(&app_state.config_service);
            app.manage(app_state);

            let main_window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("QTerminal")
                .inner_size(1440.0, 900.0)
                .min_inner_size(640.0, 420.0)
                .decorations(false)
                .visible(false)
                .browser_accelerator_keys(allow_browser_accelerator_keys())
                .build()?;

            let window_tracker = window_state::WindowStateTracker::restore_and_show(
                &main_window,
                config_service,
            );

            let close_handle = app.handle().clone();
            let event_window = main_window.clone();
            main_window.on_window_event(move |event| {
                window_tracker.handle_window_event(&event_window, event);
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = close_handle.state::<AppState>();
                    if !state.allow_elevated_close.load(Ordering::SeqCst)
                        && state.terminal_manager.has_active_elevated_sessions()
                    {
                        api.prevent_close();
                        let _ = close_handle.emit(WINDOW_CONFIRM_CLOSE_ELEVATED_EVENT, ());
                    } else {
                        state.power_service.release_all();
                        window_tracker.flush_sync(&event_window);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::system_health,
            commands::system::window_confirm_close,
            commands::system::system_notify_desktop,
            commands::system::system_set_session_prevent_sleep,
            commands::system::system_get_sleep_prevention_state,
            commands::explorer::explorer_list_dir,
            commands::explorer::explorer_get_git_status,
            commands::explorer::explorer_list_drives,
            commands::explorer::explorer_watch_dir,
            commands::explorer::explorer_unwatch_dir,
            commands::explorer::explorer_copy_items,
            commands::explorer::explorer_move_items,
            commands::explorer::explorer_rename_item,
            commands::explorer::explorer_create_dir,
            commands::explorer::explorer_create_file,
            commands::explorer::explorer_delete_items,
            commands::explorer::explorer_open_default,
            commands::explorer::explorer_reveal_in_os,
            commands::explorer::explorer_clipboard_set,
            commands::explorer::explorer_clipboard_get,
            commands::explorer::explorer_read_file_preview,
            commands::explorer::explorer_write_text_file,
            commands::explorer::explorer_start_external_drag,
            commands::terminal::shell_list_profiles,
            commands::terminal::terminal_spawn,
            commands::terminal::terminal_list_sessions,
            commands::terminal::terminal_attach,
            commands::terminal::terminal_detach,
            commands::terminal::terminal_popout_wt,
            commands::terminal::terminal_update_binding,
            commands::terminal::terminal_write,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_kill,
            commands::terminal::terminal_kill_all,
            commands::terminal::terminal_sync_cd,
            commands::terminal::terminal_format_drop_paths,
            commands::config::settings_load_all,
            commands::config::settings_save,
            commands::config::keybindings_save,
            commands::config::file_colors_save,
            commands::config::session_save,
            commands::preset::preset_list,
            commands::preset::preset_get,
            commands::preset::preset_save,
            commands::preset::preset_delete,
            commands::preset::preset_apply_external_apps,
            commands::preset::external_app_list_tracked,
            commands::preset::external_app_stop,
        ])
        .run(tauri::generate_context!())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_accelerator_keys_match_build_profile() {
        assert_eq!(allow_browser_accelerator_keys(), cfg!(debug_assertions));
    }
}
