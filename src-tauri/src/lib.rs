mod commands;
mod protocol_icon;
mod state;

use std::sync::Arc;

use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::state::AppState;

const FS_DIR_CHANGED_EVENT: &str = "fs:dir-changed";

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
            let emitter = app.handle().clone();
            let app_state = AppState::bootstrap(Arc::new(move |evt| {
                let _ = emitter.emit(FS_DIR_CHANGED_EVENT, evt);
            }));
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
            commands::terminal::shell_list_profiles,
            commands::terminal::terminal_spawn,
            commands::terminal::terminal_write,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_kill,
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
