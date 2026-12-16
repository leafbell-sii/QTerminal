use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::layout::{LayoutNode, LayoutTemplateId, PaneId, PaneState, TabId};

pub type WorkspaceId = String;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSession {
    pub id: WorkspaceId,
    pub name: String,
    pub root: LayoutNode,
    pub active_template: LayoutTemplateId,
    pub panes: BTreeMap<PaneId, PaneState>,
    pub focused_pane_id: PaneId,
    pub zoomed_pane_id: Option<PaneId>,
    pub broadcast_enabled: bool,
    #[serde(default)]
    pub broadcast_excluded_pane_ids: BTreeSet<PaneId>,
    pub active_preset_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceTabLocation {
    pub workspace_id: WorkspaceId,
    pub pane_id: PaneId,
    pub tab_id: TabId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceSessionBinding {
    pub workspace_id: WorkspaceId,
    pub pane_id: PaneId,
    pub tab_id: TabId,
    pub session_id: String,
    pub cwd: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReconcileWorkspacesResult {
    pub bindings: Vec<WorkspaceSessionBinding>,
    pub detached_session_ids: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WorkspaceRunningSummary {
    pub running_session_ids: Vec<String>,
    pub elevated_session_ids: Vec<String>,
    pub all_session_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SessionStatusMeta {
    pub running: bool,
    pub elevated: bool,
}
