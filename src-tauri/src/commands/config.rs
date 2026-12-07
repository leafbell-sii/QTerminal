use std::sync::Arc;

use qterminal_core::ConfigService;
use qterminal_protocol::{
    AllConfigBundle, AppError, AppErrorCode, AppResult, AppSettings, FileColorConfig,
    KeybindingOverridesFile, SessionState,
};
use tauri::State;

use crate::state::AppState;

async fn run_blocking<T, F>(service: Arc<ConfigService>, task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&ConfigService) -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(&service))
        .await
        .map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(e.to_string())
        })?
}

#[tauri::command]
pub async fn settings_load_all(state: State<'_, AppState>) -> AppResult<AllConfigBundle> {
    let bundle = run_blocking(state.config_service.clone(), |svc| svc.load_all()).await?;
    state
        .terminal_manager
        .set_custom_profiles(bundle.settings.custom_shell_profiles.clone());
    Ok(bundle)
}

#[tauri::command]
pub async fn settings_save(state: State<'_, AppState>, settings: AppSettings) -> AppResult<()> {
    let custom_profiles = settings.custom_shell_profiles.clone();
    run_blocking(state.config_service.clone(), move |svc| {
        svc.save_settings(settings)
    })
    .await?;
    state.terminal_manager.set_custom_profiles(custom_profiles);
    Ok(())
}

#[tauri::command]
pub async fn keybindings_save(
    state: State<'_, AppState>,
    overrides: KeybindingOverridesFile,
) -> AppResult<()> {
    run_blocking(state.config_service.clone(), move |svc| {
        svc.save_keybindings(overrides)
    })
    .await
}

#[tauri::command]
pub async fn file_colors_save(
    state: State<'_, AppState>,
    config: FileColorConfig,
) -> AppResult<()> {
    run_blocking(state.config_service.clone(), move |svc| {
        svc.save_file_colors(config)
    })
    .await
}

#[tauri::command]
pub async fn session_save(state: State<'_, AppState>, session: SessionState) -> AppResult<()> {
    run_blocking(state.config_service.clone(), move |svc| {
        svc.save_session(session)
    })
    .await
}
