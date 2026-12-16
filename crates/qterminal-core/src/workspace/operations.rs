use std::collections::{BTreeMap, HashSet};

use qterminal_protocol::BackgroundTerminalDto;

use super::types::{
    ReconcileWorkspacesResult, SessionStatusMeta, WorkspaceId, WorkspaceRunningSummary,
    WorkspaceSession, WorkspaceSessionBinding, WorkspaceTabLocation,
};

pub fn reorder_workspaces(
    workspaces: &[WorkspaceSession],
    from_index: usize,
    to_index: usize,
) -> Vec<WorkspaceSession> {
    if from_index >= workspaces.len() || to_index >= workspaces.len() || from_index == to_index {
        return workspaces.to_vec();
    }
    let mut next = workspaces.to_vec();
    let moved = next.remove(from_index);
    next.insert(to_index, moved);
    next
}

pub fn derive_next_workspace_name(workspaces: &[WorkspaceSession], prefix: &str) -> String {
    let used: HashSet<String> = workspaces
        .iter()
        .map(|w| w.name.trim().to_lowercase())
        .collect();
    let mut idx = workspaces.len() + 1;
    loop {
        let candidate = format!("{prefix} {idx}");
        if !used.contains(&candidate.to_lowercase()) {
            return candidate;
        }
        idx += 1;
    }
}

pub fn find_tab_across_workspaces(
    workspaces: &[WorkspaceSession],
    session_id: &str,
) -> Option<WorkspaceTabLocation> {
    for ws in workspaces {
        for (pane_id, pane) in &ws.panes {
            if let Some(tab) = pane
                .tabs
                .iter()
                .find(|t| t.terminal_session_id.as_deref() == Some(session_id))
            {
                return Some(WorkspaceTabLocation {
                    workspace_id: ws.id.clone(),
                    pane_id: pane_id.clone(),
                    tab_id: tab.id.clone(),
                });
            }
        }
    }
    None
}

pub fn find_tab_by_id_across_workspaces(
    workspaces: &[WorkspaceSession],
    tab_id: &str,
    preferred_pane_id: Option<&str>,
) -> Option<WorkspaceTabLocation> {
    for ws in workspaces {
        if let Some(pref) = preferred_pane_id {
            if let Some(pane) = ws.panes.get(pref) {
                if pane.tabs.iter().any(|t| t.id == tab_id) {
                    return Some(WorkspaceTabLocation {
                        workspace_id: ws.id.clone(),
                        pane_id: pref.to_string(),
                        tab_id: tab_id.to_string(),
                    });
                }
            }
        }
        for (pane_id, pane) in &ws.panes {
            if pane.tabs.iter().any(|t| t.id == tab_id) {
                return Some(WorkspaceTabLocation {
                    workspace_id: ws.id.clone(),
                    pane_id: pane_id.clone(),
                    tab_id: tab_id.to_string(),
                });
            }
        }
    }
    None
}

pub fn collect_workspace_session_ids(workspace: &WorkspaceSession) -> Vec<String> {
    let mut ids = Vec::new();
    for pane in workspace.panes.values() {
        for tab in &pane.tabs {
            if let Some(sid) = tab.terminal_session_id.as_deref() {
                if !sid.starts_with("pending-") {
                    ids.push(sid.to_string());
                }
            }
        }
    }
    ids
}

pub fn collect_workspace_running_sessions(
    workspace: &WorkspaceSession,
    sessions_map: &BTreeMap<String, SessionStatusMeta>,
) -> WorkspaceRunningSummary {
    let all_session_ids = collect_workspace_session_ids(workspace);
    let mut running_session_ids = Vec::new();
    let mut elevated_session_ids = Vec::new();

    for sid in &all_session_ids {
        if let Some(meta) = sessions_map.get(sid) {
            if meta.running {
                running_session_ids.push(sid.clone());
                if meta.elevated {
                    elevated_session_ids.push(sid.clone());
                }
            }
        }
    }

    WorkspaceRunningSummary {
        running_session_ids,
        elevated_session_ids,
        all_session_ids,
    }
}

pub fn reconcile_persisted_sessions_across_workspaces(
    workspaces: &[WorkspaceSession],
    sessions: &[BackgroundTerminalDto],
) -> ReconcileWorkspacesResult {
    let mut bindings = Vec::new();
    let mut detached_session_ids = Vec::new();
    let mut claimed_tabs = HashSet::new();

    for session in sessions {
        let matched = session.tab_id.as_deref().and_then(|tab_id| {
            find_tab_by_id_across_workspaces(workspaces, tab_id, session.pane_id.as_deref())
        });
        if let Some(loc) = matched {
            let key = format!("{}::{}::{}", loc.workspace_id, loc.pane_id, loc.tab_id);
            if claimed_tabs.insert(key) {
                bindings.push(WorkspaceSessionBinding {
                    workspace_id: loc.workspace_id,
                    pane_id: loc.pane_id,
                    tab_id: loc.tab_id,
                    session_id: session.session_id.clone(),
                    cwd: session.cwd.clone(),
                });
                continue;
            }
        }
        detached_session_ids.push(session.session_id.clone());
    }

    ReconcileWorkspacesResult {
        bindings,
        detached_session_ids,
    }
}

pub fn resolve_next_active_workspace_id(
    workspaces: &[WorkspaceSession],
    closing_id: &str,
) -> Option<WorkspaceId> {
    if workspaces.len() <= 1 {
        return None;
    }
    let idx = workspaces.iter().position(|w| w.id == closing_id)?;
    let remaining: Vec<&WorkspaceSession> =
        workspaces.iter().filter(|w| w.id != closing_id).collect();
    let target_idx = idx.min(remaining.len().saturating_sub(1));
    remaining.get(target_idx).map(|w| w.id.clone())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use qterminal_protocol::{PaneKindDto, PaneViewModeDto};

    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId, PaneState, PaneTab};

    fn sample_ws(id: &str, name: &str, tab_id: &str, session_id: Option<&str>) -> WorkspaceSession {
        let mut panes = BTreeMap::new();
        panes.insert(
            "pane-1".to_string(),
            PaneState {
                id: "pane-1".to_string(),
                kind: PaneKindDto::Normal,
                active_tab_id: tab_id.to_string(),
                tabs: vec![PaneTab {
                    id: tab_id.to_string(),
                    active_view: PaneViewModeDto::Terminal,
                    path: r"C:\".to_string(),
                    history: vec![r"C:\".to_string()],
                    history_index: 0,
                    terminal_session_id: session_id.map(str::to_string),
                    shell_profile_id: "auto:pwsh".to_string(),
                    elevated: false,
                    sync_locked: false,
                    keep_alive_on_switch: true,
                    pending_sync_path: None,
                    startup_command: None,
                    startup_command_wait_for_prompt: true,
                    custom_title: None,
                }],
            },
        );
        WorkspaceSession {
            id: id.to_string(),
            name: name.to_string(),
            root: create_layout_from_template(LayoutTemplateId::Single),
            active_template: LayoutTemplateId::Single,
            panes,
            focused_pane_id: "pane-1".to_string(),
            zoomed_pane_id: None,
            broadcast_enabled: false,
            broadcast_excluded_pane_ids: BTreeSet::new(),
            active_preset_id: None,
        }
    }

    #[test]
    fn reorder_and_derive_workspace_name() {
        let list = vec![
            sample_ws("w1", "세션 1", "t1", None),
            sample_ws("w2", "세션 2", "t2", None),
            sample_ws("w3", "세션 3", "t3", None),
        ];
        let reordered = reorder_workspaces(&list, 0, 2);
        let ids: Vec<&str> = reordered.iter().map(|w| w.id.as_str()).collect();
        assert_eq!(ids, vec!["w2", "w3", "w1"]);
        assert_eq!(derive_next_workspace_name(&list, "세션"), "세션 4");
        assert_eq!(
            resolve_next_active_workspace_id(&list, "w2"),
            Some("w3".to_string())
        );
        assert_eq!(
            resolve_next_active_workspace_id(&list[..1], "w1"),
            None
        );
    }

    #[test]
    fn running_sessions_excludes_pending_ids() {
        let ws = sample_ws("w1", "S1", "t1", Some("sess-1"));
        let mut map = BTreeMap::new();
        map.insert(
            "sess-1".to_string(),
            SessionStatusMeta {
                running: true,
                elevated: true,
            },
        );
        let summary = collect_workspace_running_sessions(&ws, &map);
        assert_eq!(summary.running_session_ids, vec!["sess-1"]);
        assert_eq!(summary.elevated_session_ids, vec!["sess-1"]);
    }
}
