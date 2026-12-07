use std::collections::BTreeMap;
use std::sync::Arc;

use qterminal_core::PresetService;
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, ExternalAppApplyReport, Preset, PresetSummary,
    TrackedProcessDto,
};
use tauri::State;

use crate::state::AppState;

async fn run_blocking<T, F>(service: Arc<PresetService>, task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&PresetService) -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(&service))
        .await
        .map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(e.to_string())
        })?
}

#[tauri::command]
pub async fn preset_list(state: State<'_, AppState>) -> AppResult<Vec<PresetSummary>> {
    run_blocking(state.preset_service.clone(), |svc| svc.list_presets()).await
}

#[tauri::command]
pub async fn preset_get(state: State<'_, AppState>, id: String) -> AppResult<Preset> {
    run_blocking(state.preset_service.clone(), move |svc| svc.get_preset(&id)).await
}

#[tauri::command]
pub async fn preset_save(state: State<'_, AppState>, preset: Preset) -> AppResult<()> {
    run_blocking(state.preset_service.clone(), move |svc| {
        svc.save_preset(preset)
    })
    .await
}

#[tauri::command]
pub async fn preset_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    run_blocking(state.preset_service.clone(), move |svc| {
        svc.delete_preset(&id)
    })
    .await
}

#[tauri::command]
pub async fn preset_apply_external_apps(
    state: State<'_, AppState>,
    prev_preset_id: Option<String>,
    next_preset: Preset,
    template_vars: BTreeMap<String, String>,
) -> AppResult<ExternalAppApplyReport> {
    run_blocking(state.preset_service.clone(), move |svc| {
        svc.apply_external_apps(prev_preset_id.as_deref(), &next_preset, &template_vars)
    })
    .await
}

#[tauri::command]
pub async fn external_app_list_tracked(
    state: State<'_, AppState>,
) -> AppResult<Vec<TrackedProcessDto>> {
    run_blocking(state.preset_service.clone(), |svc| {
        Ok(svc.list_tracked_processes())
    })
    .await
}

#[tauri::command]
pub async fn external_app_stop(
    state: State<'_, AppState>,
    pid: u32,
    force: bool,
) -> AppResult<()> {
    run_blocking(state.preset_service.clone(), move |svc| {
        svc.stop_external_app(pid, force)
    })
    .await
}
