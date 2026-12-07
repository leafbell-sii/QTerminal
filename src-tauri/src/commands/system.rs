use qterminal_protocol::{AppHealthDto, AppResult};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub fn system_health(state: State<'_, AppState>) -> AppResult<AppHealthDto> {
    state.system_service.health()
}
