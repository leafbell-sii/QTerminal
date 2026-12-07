mod commands;
mod protocol_icon;
mod state;

use tauri::{WebviewUrl, WebviewWindowBuilder};

use crate::state::AppState;

/// In Release builds, disable WebView2 browser accelerator keys so Edge shortcuts
/// (Ctrl+Shift+P, Ctrl+Shift+T, Ctrl+W, Ctrl+Tab, Alt+Arrows, F5, F7) reach our
/// ScanCode router. Debug builds keep them enabled for DevTools (F12 / Ctrl+Shift+I).
const fn allow_browser_accelerator_keys() -> bool {
    cfg!(debug_assertions)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> tauri::Result<()> {
    let app_state = AppState::bootstrap();

    tauri::Builder::default()
        .manage(app_state)
        .register_uri_scheme_protocol(
            protocol_icon::ICON_PROTOCOL_SCHEME,
            protocol_icon::handle_icon_request,
        )
        .setup(|app| {
            let _main_window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("QTerminal")
                .inner_size(1440.0, 900.0)
                .min_inner_size(640.0, 420.0)
                .browser_accelerator_keys(allow_browser_accelerator_keys())
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![commands::system::system_health])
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
