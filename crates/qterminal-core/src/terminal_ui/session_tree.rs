use std::collections::HashSet;

use qterminal_protocol::{BackgroundTerminalDto, PaneKindDto, PaneViewModeDto};

use crate::layout::{collect_pane_ids, resolve_pane_tab_label};
use crate::workspace::WorkspaceSession;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionTreeItem {
    pub workspace_id: String,
    pub workspace_name: String,
    pub pane_id: String,
    pub pane_index: usize,
    pub tab_id: String,
    pub label: String,
    pub cwd: String,
    pub session_id: Option<String>,
    pub running: bool,
    pub elevated: bool,
    pub persistent: bool,
    pub has_unread_notification: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionTreeWorkspaceGroup {
    pub workspace_id: String,
    pub workspace_name: String,
    pub is_active_workspace: bool,
    pub items: Vec<SessionTreeItem>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SessionTreeSnapshot {
    pub groups: Vec<SessionTreeWorkspaceGroup>,
    pub detached_sessions: Vec<BackgroundTerminalDto>,
}

pub fn build_session_tree(
    workspaces: &[WorkspaceSession],
    active_workspace_id: &str,
    background_sessions: &[BackgroundTerminalDto],
    unread_session_ids: &HashSet<String>,
) -> SessionTreeSnapshot {
    let mut attached_ids = HashSet::new();
    let mut groups = Vec::with_capacity(workspaces.len());

    for ws in workspaces {
        let pane_order = collect_pane_ids(&ws.root);
        let mut items = Vec::new();
        for (idx, pane_id) in pane_order.iter().enumerate() {
            let Some(pane) = ws.panes.get(pane_id) else {
                continue;
            };
            if pane.kind == PaneKindDto::SessionList {
                continue;
            }
            for tab in &pane.tabs {
                let sid = tab
                    .terminal_session_id
                    .as_deref()
                    .filter(|s| !s.starts_with("pending-"));
                let bg = sid.and_then(|id| {
                    attached_ids.insert(id.to_string());
                    background_sessions.iter().find(|s| s.session_id == id)
                });
                let is_terminal = tab.active_view == PaneViewModeDto::Terminal;
                if !is_terminal && bg.is_none() {
                    continue;
                }
                let session_title = bg.and_then(|s| s.title.as_deref());
                let label = resolve_pane_tab_label(
                    tab.active_view,
                    &tab.path,
                    tab.custom_title.as_deref(),
                    session_title,
                );
                let is_active = ws.id == active_workspace_id
                    && ws.focused_pane_id == *pane_id
                    && pane.active_tab_id == tab.id;
                items.push(SessionTreeItem {
                    workspace_id: ws.id.clone(),
                    workspace_name: ws.name.clone(),
                    pane_id: pane_id.clone(),
                    pane_index: idx + 1,
                    tab_id: tab.id.clone(),
                    label,
                    cwd: bg.map(|s| s.cwd.clone()).unwrap_or_else(|| tab.path.clone()),
                    session_id: sid.map(str::to_string),
                    running: bg.is_some(),
                    elevated: bg.map(|s| s.elevated).unwrap_or(tab.elevated),
                    persistent: bg.map(|s| s.persistent).unwrap_or(false),
                    has_unread_notification: sid.is_some_and(|id| unread_session_ids.contains(id)),
                    is_active,
                });
            }
        }
        groups.push(SessionTreeWorkspaceGroup {
            workspace_id: ws.id.clone(),
            workspace_name: ws.name.clone(),
            is_active_workspace: ws.id == active_workspace_id,
            items,
        });
    }

    let detached_sessions = background_sessions
        .iter()
        .filter(|s| !attached_ids.contains(&s.session_id))
        .cloned()
        .collect();

    SessionTreeSnapshot {
        groups,
        detached_sessions,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use qterminal_protocol::{PromptState, ShellKind, TerminalSessionStatus};

    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId, PaneState, PaneTab};

    #[test]
    fn builds_grouped_tree_and_identifies_detached_sessions() {
        let mut panes = BTreeMap::new();
        panes.insert(
            "pane-1".into(),
            PaneState {
                id: "pane-1".into(),
                kind: PaneKindDto::Normal,
                active_tab_id: "t1".into(),
                tabs: vec![PaneTab {
                    id: "t1".into(),
                    active_view: PaneViewModeDto::Terminal,
                    path: r"C:\Work".into(),
                    history: vec![r"C:\Work".into()],
                    history_index: 0,
                    terminal_session_id: Some("s1".into()),
                    shell_profile_id: "auto:pwsh".into(),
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
        let ws = WorkspaceSession {
            id: "w1".into(),
            name: "Main".into(),
            root: create_layout_from_template(LayoutTemplateId::Single),
            active_template: LayoutTemplateId::Single,
            panes,
            focused_pane_id: "pane-1".into(),
            zoomed_pane_id: None,
            broadcast_enabled: false,
            broadcast_excluded_pane_ids: BTreeSet::new(),
            active_preset_id: None,
        };
        let bg = vec![
            BackgroundTerminalDto {
                session_id: "s1".into(),
                pid: 100,
                shell_profile_id: "auto:pwsh".into(),
                shell_kind: ShellKind::Pwsh,
                cwd: r"C:\Work".into(),
                initial_cwd: r"C:\Work".into(),
                elevated: false,
                status: TerminalSessionStatus::Running,
                exit_code: None,
                prompt_state: PromptState::Idle,
                created_at_ms: 1000,
                pane_id: Some("pane-1".into()),
                tab_id: Some("t1".into()),
                title: Some("claude".into()),
                attached: true,
                persistent: true,
            },
            BackgroundTerminalDto {
                session_id: "s-orphan".into(),
                pid: 200,
                shell_profile_id: "auto:cmd".into(),
                shell_kind: ShellKind::Cmd,
                cwd: r"C:\".into(),
                initial_cwd: r"C:\".into(),
                elevated: false,
                status: TerminalSessionStatus::Running,
                exit_code: None,
                prompt_state: PromptState::Idle,
                created_at_ms: 1000,
                pane_id: None,
                tab_id: None,
                title: None,
                attached: false,
                persistent: true,
            },
        ];

        let snap = build_session_tree(&[ws], "w1", &bg, &HashSet::new());
        assert_eq!(snap.groups.len(), 1);
        assert_eq!(snap.groups[0].items.len(), 1);
        assert_eq!(snap.groups[0].items[0].label, "claude");
        assert_eq!(snap.detached_sessions.len(), 1);
        assert_eq!(snap.detached_sessions[0].session_id, "s-orphan");
    }
}
