pub mod operations;
pub mod types;

pub use operations::{
    collect_workspace_running_sessions, collect_workspace_session_ids, derive_next_workspace_name,
    find_tab_across_workspaces, find_tab_by_id_across_workspaces,
    reconcile_persisted_sessions_across_workspaces, reorder_workspaces,
    resolve_next_active_workspace_id,
};
pub use types::{
    ReconcileWorkspacesResult, SessionStatusMeta, WorkspaceId, WorkspaceRunningSummary,
    WorkspaceSession, WorkspaceSessionBinding, WorkspaceTabLocation,
};
