use std::sync::atomic::Ordering;

use qterminal_protocol::{
    AppHealthDto, AppResult, DesktopNotificationRequest, SleepPreventionStateDto,
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::state::AppState;

const SLEEP_PREVENTION_CHANGED_EVENT: &str = "system:sleep-prevention-changed";

#[tauri::command]
pub fn system_health(state: State<'_, AppState>) -> AppResult<AppHealthDto> {
    state.system_service.health()
}

#[tauri::command]
pub fn window_confirm_close(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    state.allow_elevated_close.store(true, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
pub fn system_notify_desktop(
    app: AppHandle,
    state: State<'_, AppState>,
    request: DesktopNotificationRequest,
) -> AppResult<()> {
    let _ = state.desktop_notifications.show_toast(&request);
    if request.flash_taskbar {
        if let Some(win) = app.get_webview_window("main") {
            if let Ok(hwnd) = win.hwnd() {
                let _ = state.desktop_notifications.flash_taskbar_window(hwnd.0 as isize);
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn system_set_session_prevent_sleep(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    enabled: bool,
) -> AppResult<SleepPreventionStateDto> {
    let next = state
        .power_service
        .set_session_prevent_sleep(&session_id, enabled)?;
    let _ = app.emit(SLEEP_PREVENTION_CHANGED_EVENT, &next);
    Ok(next)
}

#[tauri::command]
pub fn system_get_sleep_prevention_state(
    state: State<'_, AppState>,
) -> AppResult<SleepPreventionStateDto> {
    Ok(state.power_service.state())
}
