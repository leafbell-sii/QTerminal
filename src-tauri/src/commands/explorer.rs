use std::sync::Arc;

use qterminal_core::ExplorerService;
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, BatchOpResult, ClipboardFileEffect, ClipboardFiles,
    ConflictPolicy, CreateItemResult, DirListing, DriveInfo, ExternalDragResult, FileContentDto,
    GitDirStatusDto, RenameItemResult, WriteFileResult,
};
use tauri::{AppHandle, State};

use crate::state::AppState;

async fn run_blocking<T, F>(service: Arc<ExplorerService>, task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&ExplorerService) -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(&service))
        .await
        .map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(e.to_string())
        })?
}

#[tauri::command]
pub async fn explorer_list_dir(
    state: State<'_, AppState>,
    path: String,
    include_hidden: bool,
) -> AppResult<DirListing> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.list_dir(&path, include_hidden)
    })
    .await
}

#[tauri::command]
pub async fn explorer_get_git_status(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<GitDirStatusDto> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.get_git_status(&path)
    })
    .await
}

#[tauri::command]
pub async fn explorer_list_drives(state: State<'_, AppState>) -> AppResult<Vec<DriveInfo>> {
    run_blocking(state.explorer_service.clone(), |svc| svc.list_drives()).await
}

#[tauri::command]
pub fn explorer_watch_dir(
    state: State<'_, AppState>,
    watch_id: String,
    path: String,
) -> AppResult<()> {
    state.explorer_service.watch_dir(&watch_id, &path)
}

#[tauri::command]
pub fn explorer_unwatch_dir(state: State<'_, AppState>, watch_id: String) -> AppResult<()> {
    state.explorer_service.unwatch_dir(&watch_id)
}

#[tauri::command]
pub async fn explorer_copy_items(
    state: State<'_, AppState>,
    sources: Vec<String>,
    dest_dir: String,
    conflict_policy: ConflictPolicy,
) -> AppResult<BatchOpResult> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.copy_items(&sources, &dest_dir, conflict_policy)
    })
    .await
}

#[tauri::command]
pub async fn explorer_move_items(
    state: State<'_, AppState>,
    sources: Vec<String>,
    dest_dir: String,
    conflict_policy: ConflictPolicy,
) -> AppResult<BatchOpResult> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.move_items(&sources, &dest_dir, conflict_policy)
    })
    .await
}

#[tauri::command]
pub async fn explorer_rename_item(
    state: State<'_, AppState>,
    from: String,
    new_name: String,
) -> AppResult<RenameItemResult> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.rename_item(&from, &new_name)
    })
    .await
}

#[tauri::command]
pub fn explorer_create_dir(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> AppResult<CreateItemResult> {
    state.explorer_service.create_dir(&parent, &name)
}

#[tauri::command]
pub fn explorer_create_file(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> AppResult<CreateItemResult> {
    state.explorer_service.create_file(&parent, &name)
}

#[tauri::command]
pub async fn explorer_delete_items(
    state: State<'_, AppState>,
    targets: Vec<String>,
    permanent: bool,
) -> AppResult<BatchOpResult> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.delete_items(&targets, permanent)
    })
    .await
}

#[tauri::command]
pub fn explorer_open_default(state: State<'_, AppState>, path: String) -> AppResult<()> {
    state.explorer_service.open_default(&path)
}

#[tauri::command]
pub fn explorer_reveal_in_os(state: State<'_, AppState>, path: String) -> AppResult<()> {
    state.explorer_service.reveal_in_os(&path)
}

#[tauri::command]
pub fn explorer_clipboard_set(
    state: State<'_, AppState>,
    paths: Vec<String>,
    effect: ClipboardFileEffect,
) -> AppResult<()> {
    state.explorer_service.clipboard_set(&paths, effect)
}

#[tauri::command]
pub fn explorer_clipboard_get(state: State<'_, AppState>) -> AppResult<Option<ClipboardFiles>> {
    state.explorer_service.clipboard_get()
}

#[tauri::command]
pub async fn explorer_read_file_preview(
    state: State<'_, AppState>,
    path: String,
    max_bytes: Option<u64>,
) -> AppResult<FileContentDto> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.read_file_preview(&path, max_bytes)
    })
    .await
}

#[tauri::command]
pub async fn explorer_write_text_file(
    state: State<'_, AppState>,
    path: String,
    content: String,
) -> AppResult<WriteFileResult> {
    run_blocking(state.explorer_service.clone(), move |svc| {
        svc.write_text_file(&path, &content)
    })
    .await
}

#[tauri::command]
pub async fn explorer_start_external_drag(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> AppResult<ExternalDragResult> {
    let svc = state.explorer_service.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(svc.start_external_drag(&paths));
    })
    .map_err(|e| {
        AppError::new(AppErrorCode::InternalError, "error.internalError")
            .with_detail(e.to_string())
    })?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv().map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(e.to_string())
        })?
    })
    .await
    .map_err(|e| {
        AppError::new(AppErrorCode::InternalError, "error.internalError")
            .with_detail(e.to_string())
    })?
}
