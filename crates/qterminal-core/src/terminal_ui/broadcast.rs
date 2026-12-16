use std::collections::{BTreeMap, BTreeSet, HashSet};

use qterminal_protocol::{PaneKindDto, PaneViewModeDto};

use crate::layout::{collect_pane_ids, LayoutNode, PaneId, PaneState};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BroadcastTarget {
    pub pane_id: PaneId,
    pub session_id: String,
}

/// Broadcast input is strictly restricted to currently visible normal panes whose active
/// tab is in `Terminal` view with a live PTY session, minus excluded panes.
pub fn resolve_broadcast_targets(
    root: &LayoutNode,
    panes: &BTreeMap<PaneId, PaneState>,
    zoomed_pane_id: Option<&str>,
    excluded_pane_ids: &BTreeSet<PaneId>,
    exited_session_ids: &HashSet<String>,
) -> Vec<BroadcastTarget> {
    let visible_pane_ids: Vec<PaneId> = match zoomed_pane_id {
        Some(zoomed) => vec![zoomed.to_string()],
        None => collect_pane_ids(root),
    };

    let mut targets = Vec::new();
    for pane_id in visible_pane_ids {
        if excluded_pane_ids.contains(&pane_id) {
            continue;
        }
        let Some(pane) = panes.get(&pane_id) else {
            continue;
        };
        if pane.kind == PaneKindDto::SessionList {
            continue;
        }
        let Some(active_tab) = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())
        else {
            continue;
        };
        if active_tab.active_view != PaneViewModeDto::Terminal {
            continue;
        }
        let Some(session_id) = active_tab.terminal_session_id.as_deref() else {
            continue;
        };
        if session_id.starts_with("pending-") || exited_session_ids.contains(session_id) {
            continue;
        }
        targets.push(BroadcastTarget {
            pane_id,
            session_id: session_id.to_string(),
        });
    }
    targets
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId, PaneTab};

    fn make_pane(id: &str, view: PaneViewModeDto, sid: Option<&str>, kind: PaneKindDto) -> PaneState {
        PaneState {
            id: id.to_string(),
            kind,
            active_tab_id: "t1".to_string(),
            tabs: vec![PaneTab {
                id: "t1".to_string(),
                active_view: view,
                path: r"C:\".to_string(),
                history: vec![r"C:\".to_string()],
                history_index: 0,
                terminal_session_id: sid.map(str::to_string),
                shell_profile_id: "auto:pwsh".to_string(),
                elevated: false,
                sync_locked: false,
                keep_alive_on_switch: true,
                pending_sync_path: None,
                startup_command: None,
                startup_command_wait_for_prompt: true,
                custom_title: None,
            }],
        }
    }

    #[test]
    fn broadcast_excludes_explorer_session_list_excluded_and_exited() {
        let root = create_layout_from_template(LayoutTemplateId::Quad2x2);
        let mut panes = BTreeMap::new();
        panes.insert("pane-1".into(), make_pane("pane-1", PaneViewModeDto::Terminal, Some("s1"), PaneKindDto::Normal));
        panes.insert("pane-2".into(), make_pane("pane-2", PaneViewModeDto::Explorer, Some("s2"), PaneKindDto::Normal));
        panes.insert("pane-3".into(), make_pane("pane-3", PaneViewModeDto::Terminal, Some("s3"), PaneKindDto::SessionList));
        panes.insert("pane-4".into(), make_pane("pane-4", PaneViewModeDto::Terminal, Some("s4"), PaneKindDto::Normal));

        let mut exited = HashSet::new();
        exited.insert("s4".to_string());
        let targets = resolve_broadcast_targets(&root, &panes, None, &BTreeSet::new(), &exited);
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].session_id, "s1");
    }
}
