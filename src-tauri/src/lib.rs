mod commands;
mod protocol_icon;
mod state;

use std::sync::Arc;

use qterminal_protocol::ElevatedHelperDisconnectedEvent;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::state::AppState;

const FS_DIR_CHANGED_EVENT: &str = "fs:dir-changed";
const ELEVATED_HELPER_DISCONNECTED_EVENT: &str = "elevated-helper:disconnected";
const EXTERNAL_APP_STATUS_CHANGED_EVENT: &str = "external-app:status-changed";

/// In Release builds, disable WebView2 browser accelerator keys so Edge shortcuts
/// (Ctrl+Shift+P, Ctrl+Shift+T, Ctrl+W, Ctrl+Tab, Alt+Arrows, F5, F7) reach our
/// ScanCode router. Debug builds keep them enabled for DevTools (F12 / Ctrl+Shift+I).
const fn allow_browser_accelerator_keys() -> bool {
    cfg!(debug_assertions)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .register_uri_scheme_protocol(
            protocol_icon::ICON_PROTOCOL_SCHEME,
            protocol_icon::handle_icon_request,
        )
        .setup(|app| {
            let fs_emitter = app.handle().clone();
            let helper_emitter = app.handle().clone();
            let ext_app_emitter = app.handle().clone();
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
            );
            app.manage(app_state);

            let _main_window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("QTerminal")
                .inner_size(1440.0, 900.0)
                .min_inner_size(640.0, 420.0)
                .browser_accelerator_keys(allow_browser_accelerator_keys())
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::system_health,
            commands::explorer::explorer_list_dir,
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
            commands::terminal::terminal_write,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_kill,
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
