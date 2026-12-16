use std::collections::{BTreeMap, BTreeSet};

use qterminal_core::layout::{
    collect_pane_ids, infer_template_from_layout, LayoutNode, PaneState, PaneTab,
};
use qterminal_core::workspace::WorkspaceSession;
use qterminal_protocol::{
    LayoutNodeDto, PaneKindDto, PresetPaneDto, PresetTabDto, SessionState, WindowBounds,
    WorkspaceSessionDto, SESSION_SCHEMA_VERSION,
};

fn node_from_dto(dto: &LayoutNodeDto) -> LayoutNode {
    match dto {
        LayoutNodeDto::Leaf { pane_id } => LayoutNode::Leaf {
            pane_id: pane_id.clone(),
        },
        LayoutNodeDto::Split {
            id,
            direction,
            ratio,
            first,
            second,
        } => LayoutNode::Split {
            id: id.clone(),
            direction: *direction,
            ratio: *ratio,
            first: Box::new(node_from_dto(first)),
            second: Box::new(node_from_dto(second)),
        },
    }
}

fn node_to_dto(node: &LayoutNode) -> LayoutNodeDto {
    match node {
        LayoutNode::Leaf { pane_id } => LayoutNodeDto::Leaf {
            pane_id: pane_id.clone(),
        },
        LayoutNode::Split {
            id,
            direction,
            ratio,
            first,
            second,
        } => LayoutNodeDto::Split {
            id: id.clone(),
            direction: *direction,
            ratio: *ratio,
            first: Box::new(node_to_dto(first)),
            second: Box::new(node_to_dto(second)),
        },
    }
}

pub fn restore_workspaces_from_session(
    session: &SessionState,
    default_dir: &str,
    default_shell: &str,
) -> Option<(Vec<WorkspaceSession>, String)> {
    if session.workspaces.is_empty() {
        return None;
    }
    let mut out = Vec::with_capacity(session.workspaces.len());
    for ws_dto in &session.workspaces {
        let root = node_from_dto(&ws_dto.layout);
        let pane_ids = collect_pane_ids(&root);
        if pane_ids.is_empty() {
            continue;
        }
        let mut panes = BTreeMap::new();
        for pane_id in &pane_ids {
            let mut tabs = Vec::new();
            let (kind, active_tab_id) = if let Some(p_dto) = ws_dto.panes.get(pane_id) {
                for (i, t_dto) in p_dto.tabs.iter().enumerate() {
                    let path = if t_dto.path.trim().is_empty() {
                        default_dir.to_string()
                    } else {
                        t_dto.path.clone()
                    };
                    let shell_id = if t_dto.shell_profile_id.trim().is_empty() {
                        default_shell.to_string()
                    } else {
                        t_dto.shell_profile_id.clone()
                    };
                    tabs.push(PaneTab {
                        id: if t_dto.id.is_empty() {
                            format!("tab-{pane_id}-{}", i + 1)
                        } else {
                            t_dto.id.clone()
                        },
                        active_view: t_dto.active_view,
                        path: path.clone(),
                        history: vec![path],
                        history_index: 0,
                        terminal_session_id: None,
                        shell_profile_id: shell_id,
                        elevated: t_dto.elevated,
                        sync_locked: t_dto.sync_locked,
                        keep_alive_on_switch: true,
                        pending_sync_path: None,
                        startup_command: t_dto.startup_command.clone(),
                        startup_command_wait_for_prompt: t_dto.startup_command_wait_for_prompt,
                        custom_title: t_dto.custom_title.clone(),
                    });
                }
                (p_dto.kind, p_dto.active_tab_id.clone())
            } else {
                (PaneKindDto::Normal, String::new())
            };

            if tabs.is_empty() {
                tabs.push(PaneTab {
                    id: format!("tab-{pane_id}-1"),
                    active_view: qterminal_protocol::PaneViewModeDto::Explorer,
                    path: default_dir.to_string(),
                    history: vec![default_dir.to_string()],
                    history_index: 0,
                    terminal_session_id: None,
                    shell_profile_id: default_shell.to_string(),
                    elevated: false,
                    sync_locked: false,
                    keep_alive_on_switch: true,
                    pending_sync_path: None,
                    startup_command: None,
                    startup_command_wait_for_prompt: true,
                    custom_title: None,
                });
            }
            let active_id = if tabs.iter().any(|t| t.id == active_tab_id) {
                active_tab_id
            } else {
                tabs[0].id.clone()
            };
            panes.insert(
                pane_id.clone(),
                PaneState {
                    id: pane_id.clone(),
                    kind,
                    active_tab_id: active_id,
                    tabs,
                },
            );
        }

        let focused = if pane_ids.contains(&ws_dto.active_pane_id) {
            ws_dto.active_pane_id.clone()
        } else {
            pane_ids[0].clone()
        };
        let active_template = infer_template_from_layout(&root);
        out.push(WorkspaceSession {
            id: ws_dto.id.clone(),
            name: ws_dto.name.clone(),
            root,
            active_template,
            panes,
            focused_pane_id: focused,
            zoomed_pane_id: ws_dto.zoomed_pane_id.clone(),
            broadcast_enabled: false,
            broadcast_excluded_pane_ids: BTreeSet::new(),
            active_preset_id: ws_dto.active_preset_id.clone(),
        });
    }
    if out.is_empty() {
        return None;
    }
    let active_ws = if out.iter().any(|w| w.id == session.active_workspace_id) {
        session.active_workspace_id.clone()
    } else {
        out[0].id.clone()
    };
    Some((out, active_ws))
}

pub fn export_session_state(
    workspaces: &[WorkspaceSession],
    active_workspace_id: &str,
) -> SessionState {
    let ws_dtos = workspaces
        .iter()
        .map(|ws| {
            let mut panes = BTreeMap::new();
            for (pane_id, pane) in &ws.panes {
                let tabs = pane
                    .tabs
                    .iter()
                    .map(|t| PresetTabDto {
                        id: t.id.clone(),
                        active_view: t.active_view,
                        path: t.path.clone(),
                        shell_profile_id: t.shell_profile_id.clone(),
                        elevated: t.elevated,
                        sync_locked: t.sync_locked,
                        keep_alive_on_switch: t.keep_alive_on_switch,
                        startup_command: t.startup_command.clone(),
                        startup_command_wait_for_prompt: t.startup_command_wait_for_prompt,
                        custom_title: t.custom_title.clone(),
                    })
                    .collect();
                panes.insert(
                    pane_id.clone(),
                    PresetPaneDto {
                        kind: pane.kind,
                        active_tab_id: pane.active_tab_id.clone(),
                        tabs,
                    },
                );
            }
            WorkspaceSessionDto {
                id: ws.id.clone(),
                name: ws.name.clone(),
                active_preset_id: ws.active_preset_id.clone(),
                active_pane_id: ws.focused_pane_id.clone(),
                zoomed_pane_id: ws.zoomed_pane_id.clone(),
                layout: node_to_dto(&ws.root),
                panes,
            }
        })
        .collect();

    SessionState {
        schema_version: SESSION_SCHEMA_VERSION,
        active_workspace_id: active_workspace_id.to_string(),
        workspaces: ws_dtos,
        window: WindowBounds::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use qterminal_core::layout::{create_layout_from_template, LayoutTemplateId};

    #[test]
    fn roundtrips_workspaces_through_session_state() {
        let root = create_layout_from_template(LayoutTemplateId::DualHorizontal);
        let mut panes = BTreeMap::new();
        for pid in collect_pane_ids(&root) {
            panes.insert(
                pid.clone(),
                PaneState {
                    id: pid.clone(),
                    kind: PaneKindDto::Normal,
                    active_tab_id: format!("t-{pid}"),
                    tabs: vec![PaneTab {
                        id: format!("t-{pid}"),
                        active_view: qterminal_protocol::PaneViewModeDto::Explorer,
                        path: r"C:\Users".to_string(),
                        history: vec![r"C:\Users".to_string()],
                        history_index: 0,
                        terminal_session_id: None,
                        shell_profile_id: "auto:cmd".to_string(),
                        elevated: false,
                        sync_locked: true,
                        keep_alive_on_switch: true,
                        pending_sync_path: None,
                        startup_command: None,
                        startup_command_wait_for_prompt: true,
                        custom_title: Some("Custom".to_string()),
                    }],
                },
            );
        }
        let ws = WorkspaceSession {
            id: "ws-1".to_string(),
            name: "Main".to_string(),
            root,
            active_template: LayoutTemplateId::DualHorizontal,
            panes,
            focused_pane_id: "pane-1".to_string(),
            zoomed_pane_id: None,
            broadcast_enabled: false,
            broadcast_excluded_pane_ids: BTreeSet::new(),
            active_preset_id: None,
        };
        let exported = export_session_state(&[ws], "ws-1");
        let (restored, active) =
            restore_workspaces_from_session(&exported, r"C:\", "auto:cmd").unwrap_or_default();
        assert_eq!(active, "ws-1");
        assert_eq!(restored.len(), 1);
        assert_eq!(restored[0].name, "Main");
        assert_eq!(restored[0].panes["pane-1"].tabs[0].custom_title.as_deref(), Some("Custom"));
    }
}
