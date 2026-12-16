use std::collections::BTreeMap;

use qterminal_protocol::{
    ExternalAppConfig, PaneKindDto, PaneViewModeDto, Preset, PresetPaneDto, PresetTabDto,
    SessionState, WindowBounds, WorkspaceSessionDto, PRESET_SCHEMA_VERSION, SESSION_SCHEMA_VERSION,
};

use crate::layout::{LayoutNode, PaneId, PaneState, PaneTab};
use crate::workspace::WorkspaceSession;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupCommandPreview {
    pub pane_id: String,
    pub tab_id: String,
    pub command: String,
}

pub fn panes_to_dto(panes: &BTreeMap<PaneId, PaneState>) -> BTreeMap<String, PresetPaneDto> {
    panes
        .iter()
        .map(|(pane_id, pane)| {
            let tabs = pane
                .tabs
                .iter()
                .map(|tab| PresetTabDto {
                    id: tab.id.clone(),
                    active_view: tab.active_view,
                    path: tab.path.clone(),
                    shell_profile_id: tab.shell_profile_id.clone(),
                    elevated: tab.elevated,
                    sync_locked: tab.sync_locked,
                    keep_alive_on_switch: tab.keep_alive_on_switch,
                    startup_command: tab.startup_command.clone(),
                    startup_command_wait_for_prompt: tab.startup_command_wait_for_prompt,
                    custom_title: tab.custom_title.clone(),
                })
                .collect();
            (
                pane_id.clone(),
                PresetPaneDto {
                    active_tab_id: pane.active_tab_id.clone(),
                    tabs,
                    kind: pane.kind,
                },
            )
        })
        .collect()
}

pub fn dto_to_panes(
    panes_dto: &BTreeMap<String, PresetPaneDto>,
    run_startup_commands: bool,
) -> BTreeMap<PaneId, PaneState> {
    panes_dto
        .iter()
        .map(|(pane_id, pane_dto)| {
            let tabs: Vec<PaneTab> = pane_dto
                .tabs
                .iter()
                .map(|tab_dto| {
                    let has_startup = run_startup_commands
                        && tab_dto
                            .startup_command
                            .as_deref()
                            .is_some_and(|s| !s.trim().is_empty());
                    let should_spawn =
                        tab_dto.active_view == PaneViewModeDto::Terminal || has_startup;
                    PaneTab {
                        id: tab_dto.id.clone(),
                        active_view: tab_dto.active_view,
                        path: tab_dto.path.clone(),
                        history: vec![tab_dto.path.clone()],
                        history_index: 0,
                        terminal_session_id: if should_spawn {
                            Some(format!("pending-{}", tab_dto.id))
                        } else {
                            None
                        },
                        shell_profile_id: tab_dto.shell_profile_id.clone(),
                        elevated: tab_dto.elevated,
                        sync_locked: tab_dto.sync_locked,
                        keep_alive_on_switch: tab_dto.keep_alive_on_switch,
                        pending_sync_path: None,
                        startup_command: if run_startup_commands {
                            tab_dto.startup_command.clone()
                        } else {
                            None
                        },
                        startup_command_wait_for_prompt: tab_dto.startup_command_wait_for_prompt,
                        custom_title: tab_dto.custom_title.clone(),
                    }
                })
                .collect();
            let active_tab_id = if tabs.iter().any(|t| t.id == pane_dto.active_tab_id) {
                pane_dto.active_tab_id.clone()
            } else {
                tabs.first()
                    .map(|t| t.id.clone())
                    .unwrap_or_else(|| pane_dto.active_tab_id.clone())
            };
            (
                pane_id.clone(),
                PaneState {
                    id: pane_id.clone(),
                    kind: match pane_dto.kind {
                        PaneKindDto::SessionList => PaneKindDto::SessionList,
                        PaneKindDto::Normal => PaneKindDto::Normal,
                    },
                    tabs,
                    active_tab_id,
                },
            )
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub fn build_preset_from_workspace(
    id: String,
    name: String,
    description: String,
    updated_at_iso: String,
    trusted_startup_commands: bool,
    root: &LayoutNode,
    panes: &BTreeMap<PaneId, PaneState>,
    external_apps: Vec<ExternalAppConfig>,
) -> Preset {
    Preset {
        schema_version: PRESET_SCHEMA_VERSION,
        id,
        name,
        description,
        updated_at_iso,
        trusted_startup_commands,
        layout: root.clone(),
        panes: panes_to_dto(panes),
        external_apps,
    }
}

pub fn build_session_from_workspaces(
    active_workspace_id: String,
    workspaces: &[WorkspaceSession],
    window: Option<WindowBounds>,
) -> SessionState {
    let workspaces_dto: Vec<WorkspaceSessionDto> = workspaces
        .iter()
        .map(|ws| WorkspaceSessionDto {
            id: ws.id.clone(),
            name: ws.name.clone(),
            active_preset_id: ws.active_preset_id.clone(),
            active_pane_id: ws.focused_pane_id.clone(),
            zoomed_pane_id: ws.zoomed_pane_id.clone(),
            layout: ws.root.clone(),
            panes: panes_to_dto(&ws.panes),
        })
        .collect();

    SessionState {
        schema_version: SESSION_SCHEMA_VERSION,
        active_workspace_id,
        workspaces: workspaces_dto,
        window: window.unwrap_or_default(),
    }
}

pub fn collect_pane_template_vars(
    panes: &BTreeMap<PaneId, PaneState>,
) -> BTreeMap<String, String> {
    let mut vars = BTreeMap::new();
    for (pane_id, pane) in panes {
        if let Some(active_tab) = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())
        {
            vars.insert(format!("{pane_id}.path"), active_tab.path.clone());
        }
    }
    vars
}

pub fn collect_startup_commands(preset: &Preset) -> Vec<StartupCommandPreview> {
    let mut out = Vec::new();
    for (pane_id, pane) in &preset.panes {
        for tab in &pane.tabs {
            if let Some(cmd) = tab
                .startup_command
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                out.push(StartupCommandPreview {
                    pane_id: pane_id.clone(),
                    tab_id: tab.id.clone(),
                    command: cmd.to_string(),
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId};

    #[test]
    fn preset_snapshot_roundtrip_and_startup_commands() {
        let mut panes = BTreeMap::new();
        panes.insert(
            "pane-1".into(),
            PaneState {
                id: "pane-1".into(),
                kind: PaneKindDto::Normal,
                active_tab_id: "t1".into(),
                tabs: vec![PaneTab {
                    id: "t1".into(),
                    active_view: PaneViewModeDto::Explorer,
                    path: r"C:\Work".into(),
                    history: vec![r"C:\Work".into()],
                    history_index: 0,
                    terminal_session_id: None,
                    shell_profile_id: "auto:pwsh".into(),
                    elevated: false,
                    sync_locked: false,
                    keep_alive_on_switch: true,
                    pending_sync_path: None,
                    startup_command: Some("cargo watch".into()),
                    startup_command_wait_for_prompt: true,
                    custom_title: Some("Watcher".into()),
                }],
            },
        );
        let root = create_layout_from_template(LayoutTemplateId::Single);
        let preset = build_preset_from_workspace(
            "dev".into(),
            "Dev".into(),
            "".into(),
            "2026-12-16T00:00:00Z".into(),
            true,
            &root,
            &panes,
            vec![],
        );
        assert_eq!(collect_startup_commands(&preset).len(), 1);
        let restored = dto_to_panes(&preset.panes, true);
        let tab = &restored["pane-1"].tabs[0];
        assert_eq!(tab.terminal_session_id.as_deref(), Some("pending-t1"));
        assert_eq!(tab.custom_title.as_deref(), Some("Watcher"));
        assert_eq!(
            collect_pane_template_vars(&restored).get("pane-1.path").map(String::as_str),
            Some(r"C:\Work")
        );
    }
}
