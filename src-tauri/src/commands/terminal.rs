use std::sync::Arc;

use qterminal_core::TerminalManager;
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, BackgroundTerminalDto, PtyStreamEvent, ShellProfile,
    TerminalAttachResponse, TerminalFormatDropPathsResponse, TerminalSpawnRequest,
    TerminalSpawnResponse, TerminalSyncCdResponse,
};
use tauri::ipc::Channel;
use tauri::State;

use crate::state::AppState;

async fn run_blocking<T, F>(manager: Arc<TerminalManager>, task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&TerminalManager) -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(&manager))
        .await
        .map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(e.to_string())
        })?
}

#[tauri::command]
pub async fn shell_list_profiles(state: State<'_, AppState>) -> AppResult<Vec<ShellProfile>> {
    run_blocking(state.terminal_manager.clone(), |mgr| Ok(mgr.list_profiles())).await
}

#[tauri::command]
pub async fn terminal_spawn(
    state: State<'_, AppState>,
    request: TerminalSpawnRequest,
    on_event: Channel<PtyStreamEvent>,
) -> AppResult<TerminalSpawnResponse> {
    let sink = Arc::new(move |evt: PtyStreamEvent| {
        let _ = on_event.send(evt);
    });
    run_blocking(state.terminal_manager.clone(), move |mgr| {
        mgr.spawn(request, sink)
    })
    .await
}

#[tauri::command]
pub async fn terminal_list_sessions(
    state: State<'_, AppState>,
) -> AppResult<Vec<BackgroundTerminalDto>> {
    run_blocking(state.terminal_manager.clone(), |mgr| mgr.list_sessions()).await
}

#[tauri::command]
pub async fn terminal_attach(
    state: State<'_, AppState>,
    session_id: String,
    on_event: Channel<PtyStreamEvent>,
) -> AppResult<TerminalAttachResponse> {
    let sink = Arc::new(move |evt: PtyStreamEvent| {
        let _ = on_event.send(evt);
    });
    run_blocking(state.terminal_manager.clone(), move |mgr| {
        mgr.attach(&session_id, sink)
    })
    .await
}

#[tauri::command]
pub fn terminal_detach(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    state.terminal_manager.detach(&session_id)
}

#[tauri::command]
pub async fn terminal_popout_wt(
    state: State<'_, AppState>,
    session_id: String,
    title: Option<String>,
) -> AppResult<()> {
    run_blocking(state.terminal_manager.clone(), move |mgr| {
        mgr.popout_to_windows_terminal(&session_id, title.as_deref())
    })
    .await
}

#[tauri::command]
pub fn terminal_update_binding(
    state: State<'_, AppState>,
    session_id: String,
    pane_id: Option<String>,
    tab_id: Option<String>,
) -> AppResult<()> {
    state
        .terminal_manager
        .update_binding(&session_id, pane_id.as_deref(), tab_id.as_deref())
}

#[tauri::command]
pub fn terminal_write(
    state: State<'_, AppState>,
    session_ids: Vec<String>,
    data: String,
) -> AppResult<()> {
    state.terminal_manager.write(&session_ids, &data)
}

#[tauri::command]
pub fn terminal_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    state.terminal_manager.resize(&session_id, cols, rows)
}

#[tauri::command]
pub fn terminal_kill(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    state.terminal_manager.kill(&session_id)
}

#[tauri::command]
pub async fn terminal_kill_all(state: State<'_, AppState>) -> AppResult<u32> {
    run_blocking(state.terminal_manager.clone(), |mgr| mgr.kill_all()).await
}

#[tauri::command]
pub fn terminal_sync_cd(
    state: State<'_, AppState>,
    session_id: String,
    target_win_path: String,
    force: Option<bool>,
) -> AppResult<TerminalSyncCdResponse> {
    state
        .terminal_manager
        .sync_cd(&session_id, &target_win_path, force.unwrap_or(false))
}

#[tauri::command]
pub fn terminal_format_drop_paths(
    state: State<'_, AppState>,
    session_id: String,
    win_paths: Vec<String>,
) -> AppResult<TerminalFormatDropPathsResponse> {
    state
        .terminal_manager
        .format_drop_paths(&session_id, &win_paths)
}
