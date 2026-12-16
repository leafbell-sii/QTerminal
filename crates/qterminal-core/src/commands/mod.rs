use qterminal_protocol::{PaneKindDto, PaneViewModeDto, SplitDirectionDto};
use serde::{Deserialize, Serialize};

use crate::layout::{FocusDirection, LayoutTemplateId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CycleDirection {
    Next,
    Prev,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum CommandId {
    #[serde(rename = "pane.toggleMode")]
    PaneToggleMode,
    #[serde(rename = "pane.focusIndex")]
    PaneFocusIndex,
    #[serde(rename = "pane.focusDirection")]
    PaneFocusDirection,
    #[serde(rename = "pane.toggleZoom")]
    PaneToggleZoom,
    #[serde(rename = "pane.split")]
    PaneSplit,
    #[serde(rename = "pane.close")]
    PaneClose,
    #[serde(rename = "pane.setKind")]
    PaneSetKind,
    #[serde(rename = "tab.new")]
    TabNew,
    #[serde(rename = "tab.close")]
    TabClose,
    #[serde(rename = "tab.cycle")]
    TabCycle,
    #[serde(rename = "tab.rename")]
    TabRename,
    #[serde(rename = "workspace.new")]
    WorkspaceNew,
    #[serde(rename = "workspace.close")]
    WorkspaceClose,
    #[serde(rename = "workspace.select")]
    WorkspaceSelect,
    #[serde(rename = "workspace.focusIndex")]
    WorkspaceFocusIndex,
    #[serde(rename = "workspace.cycle")]
    WorkspaceCycle,
    #[serde(rename = "workspace.rename")]
    WorkspaceRename,
    #[serde(rename = "workspace.reorder")]
    WorkspaceReorder,
    #[serde(rename = "sync.toggleLock")]
    SyncToggleLock,
    #[serde(rename = "sync.applyPending")]
    SyncApplyPending,
    #[serde(rename = "terminal.toggleBroadcast")]
    TerminalToggleBroadcast,
    #[serde(rename = "terminal.openShellMenu")]
    TerminalOpenShellMenu,
    #[serde(rename = "terminal.killActive")]
    TerminalKillActive,
    #[serde(rename = "terminal.popoutWt")]
    TerminalPopoutWt,
    #[serde(rename = "terminal.togglePreventSleep")]
    TerminalTogglePreventSleep,
    #[serde(rename = "terminal.openBackgroundManager")]
    TerminalOpenBackgroundManager,
    #[serde(rename = "terminal.copy")]
    TerminalCopy,
    #[serde(rename = "terminal.paste")]
    TerminalPaste,
    #[serde(rename = "terminal.insertPaths")]
    TerminalInsertPaths,
    #[serde(rename = "preset.openPalette")]
    PresetOpenPalette,
    #[serde(rename = "preset.apply")]
    PresetApply,
    #[serde(rename = "layout.applyTemplate")]
    LayoutApplyTemplate,
    #[serde(rename = "explorer.navigate")]
    ExplorerNavigate,
    #[serde(rename = "explorer.openFilter")]
    ExplorerOpenFilter,
    #[serde(rename = "modal.close")]
    ModalClose,
}

impl CommandId {
    pub const ALL: &'static [CommandId] = &[
        Self::PaneToggleMode,
        Self::PaneFocusIndex,
        Self::PaneFocusDirection,
        Self::PaneToggleZoom,
        Self::PaneSplit,
        Self::PaneClose,
        Self::PaneSetKind,
        Self::TabNew,
        Self::TabClose,
        Self::TabCycle,
        Self::TabRename,
        Self::WorkspaceNew,
        Self::WorkspaceClose,
        Self::WorkspaceSelect,
        Self::WorkspaceFocusIndex,
        Self::WorkspaceCycle,
        Self::WorkspaceRename,
        Self::WorkspaceReorder,
        Self::SyncToggleLock,
        Self::SyncApplyPending,
        Self::TerminalToggleBroadcast,
        Self::TerminalOpenShellMenu,
        Self::TerminalKillActive,
        Self::TerminalPopoutWt,
        Self::TerminalTogglePreventSleep,
        Self::TerminalOpenBackgroundManager,
        Self::TerminalCopy,
        Self::TerminalPaste,
        Self::TerminalInsertPaths,
        Self::PresetOpenPalette,
        Self::PresetApply,
        Self::LayoutApplyTemplate,
        Self::ExplorerNavigate,
        Self::ExplorerOpenFilter,
        Self::ModalClose,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::PaneToggleMode => "pane.toggleMode",
            Self::PaneFocusIndex => "pane.focusIndex",
            Self::PaneFocusDirection => "pane.focusDirection",
            Self::PaneToggleZoom => "pane.toggleZoom",
            Self::PaneSplit => "pane.split",
            Self::PaneClose => "pane.close",
            Self::PaneSetKind => "pane.setKind",
            Self::TabNew => "tab.new",
            Self::TabClose => "tab.close",
            Self::TabCycle => "tab.cycle",
            Self::TabRename => "tab.rename",
            Self::WorkspaceNew => "workspace.new",
            Self::WorkspaceClose => "workspace.close",
            Self::WorkspaceSelect => "workspace.select",
            Self::WorkspaceFocusIndex => "workspace.focusIndex",
            Self::WorkspaceCycle => "workspace.cycle",
            Self::WorkspaceRename => "workspace.rename",
            Self::WorkspaceReorder => "workspace.reorder",
            Self::SyncToggleLock => "sync.toggleLock",
            Self::SyncApplyPending => "sync.applyPending",
            Self::TerminalToggleBroadcast => "terminal.toggleBroadcast",
            Self::TerminalOpenShellMenu => "terminal.openShellMenu",
            Self::TerminalKillActive => "terminal.killActive",
            Self::TerminalPopoutWt => "terminal.popoutWt",
            Self::TerminalTogglePreventSleep => "terminal.togglePreventSleep",
            Self::TerminalOpenBackgroundManager => "terminal.openBackgroundManager",
            Self::TerminalCopy => "terminal.copy",
            Self::TerminalPaste => "terminal.paste",
            Self::TerminalInsertPaths => "terminal.insertPaths",
            Self::PresetOpenPalette => "preset.openPalette",
            Self::PresetApply => "preset.apply",
            Self::LayoutApplyTemplate => "layout.applyTemplate",
            Self::ExplorerNavigate => "explorer.navigate",
            Self::ExplorerOpenFilter => "explorer.openFilter",
            Self::ModalClose => "modal.close",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|id| id.as_str() == raw)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CommandInvocation {
    PaneToggleMode { pane_id: Option<String> },
    PaneFocusIndex { index: usize },
    PaneFocusDirection { direction: FocusDirection },
    PaneToggleZoom { pane_id: Option<String> },
    PaneSplit { pane_id: Option<String>, direction: SplitDirectionDto },
    PaneClose { pane_id: Option<String> },
    PaneSetKind { pane_id: Option<String>, kind: PaneKindDto },
    TabNew { pane_id: Option<String>, initial_view: Option<PaneViewModeDto> },
    TabClose { pane_id: Option<String>, tab_id: Option<String> },
    TabCycle { pane_id: Option<String>, direction: CycleDirection },
    TabRename { pane_id: Option<String>, tab_id: Option<String>, title: Option<String> },
    WorkspaceNew { name: Option<String>, template: Option<LayoutTemplateId> },
    WorkspaceClose { workspace_id: Option<String> },
    WorkspaceSelect { workspace_id: String },
    WorkspaceFocusIndex { index: usize },
    WorkspaceCycle { direction: CycleDirection },
    WorkspaceRename { workspace_id: String, name: String },
    WorkspaceReorder { from_index: usize, to_index: usize },
    SyncToggleLock { pane_id: Option<String> },
    SyncApplyPending { pane_id: Option<String> },
    TerminalToggleBroadcast,
    TerminalOpenShellMenu { pane_id: Option<String> },
    TerminalKillActive { pane_id: Option<String> },
    TerminalPopoutWt { pane_id: Option<String>, session_id: Option<String> },
    TerminalTogglePreventSleep { pane_id: Option<String>, session_id: Option<String> },
    TerminalOpenBackgroundManager,
    TerminalCopy { pane_id: Option<String> },
    TerminalPaste { pane_id: Option<String> },
    TerminalInsertPaths { pane_id: String, paths: Vec<String> },
    PresetOpenPalette,
    PresetApply { preset_id: String },
    LayoutApplyTemplate { template: LayoutTemplateId },
    ExplorerNavigate { pane_id: String, tab_id: Option<String>, path: String },
    ExplorerOpenFilter { pane_id: Option<String> },
    ModalClose,
}

impl CommandInvocation {
    pub const fn command_id(&self) -> CommandId {
        match self {
            Self::PaneToggleMode { .. } => CommandId::PaneToggleMode,
            Self::PaneFocusIndex { .. } => CommandId::PaneFocusIndex,
            Self::PaneFocusDirection { .. } => CommandId::PaneFocusDirection,
            Self::PaneToggleZoom { .. } => CommandId::PaneToggleZoom,
            Self::PaneSplit { .. } => CommandId::PaneSplit,
            Self::PaneClose { .. } => CommandId::PaneClose,
            Self::PaneSetKind { .. } => CommandId::PaneSetKind,
            Self::TabNew { .. } => CommandId::TabNew,
            Self::TabClose { .. } => CommandId::TabClose,
            Self::TabCycle { .. } => CommandId::TabCycle,
            Self::TabRename { .. } => CommandId::TabRename,
            Self::WorkspaceNew { .. } => CommandId::WorkspaceNew,
            Self::WorkspaceClose { .. } => CommandId::WorkspaceClose,
            Self::WorkspaceSelect { .. } => CommandId::WorkspaceSelect,
            Self::WorkspaceFocusIndex { .. } => CommandId::WorkspaceFocusIndex,
            Self::WorkspaceCycle { .. } => CommandId::WorkspaceCycle,
            Self::WorkspaceRename { .. } => CommandId::WorkspaceRename,
            Self::WorkspaceReorder { .. } => CommandId::WorkspaceReorder,
            Self::SyncToggleLock { .. } => CommandId::SyncToggleLock,
            Self::SyncApplyPending { .. } => CommandId::SyncApplyPending,
            Self::TerminalToggleBroadcast => CommandId::TerminalToggleBroadcast,
            Self::TerminalOpenShellMenu { .. } => CommandId::TerminalOpenShellMenu,
            Self::TerminalKillActive { .. } => CommandId::TerminalKillActive,
            Self::TerminalPopoutWt { .. } => CommandId::TerminalPopoutWt,
            Self::TerminalTogglePreventSleep { .. } => CommandId::TerminalTogglePreventSleep,
            Self::TerminalOpenBackgroundManager => CommandId::TerminalOpenBackgroundManager,
            Self::TerminalCopy { .. } => CommandId::TerminalCopy,
            Self::TerminalPaste { .. } => CommandId::TerminalPaste,
            Self::TerminalInsertPaths { .. } => CommandId::TerminalInsertPaths,
            Self::PresetOpenPalette => CommandId::PresetOpenPalette,
            Self::PresetApply { .. } => CommandId::PresetApply,
            Self::LayoutApplyTemplate { .. } => CommandId::LayoutApplyTemplate,
            Self::ExplorerNavigate { .. } => CommandId::ExplorerNavigate,
            Self::ExplorerOpenFilter { .. } => CommandId::ExplorerOpenFilter,
            Self::ModalClose => CommandId::ModalClose,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_id_roundtrips_all_variants() {
        assert_eq!(CommandId::ALL.len(), 35);
        for &id in CommandId::ALL {
            assert_eq!(CommandId::parse(id.as_str()), Some(id));
            let json = serde_json::to_string(&id).unwrap();
            let parsed: CommandId = serde_json::from_str(&json).unwrap();
            assert_eq!(parsed, id);
        }
        assert_eq!(CommandId::parse("unknown.command"), None);
    }

    #[test]
    fn invocation_maps_to_expected_command_id() {
        let inv = CommandInvocation::PaneToggleMode {
            pane_id: Some("pane-1".to_string()),
        };
        assert_eq!(inv.command_id(), CommandId::PaneToggleMode);
    }
}
