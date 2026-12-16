use qterminal_core::commands::{CommandInvocation, CycleDirection};
use qterminal_core::layout::{
    collect_pane_ids, create_layout_from_template, find_fallback_focus_pane_id,
    find_neighbor_in_direction, get_pane_at_index, infer_template_from_layout,
    next_unique_pane_id, next_unique_split_id, remove_pane, split_pane, LayoutTemplateId,
    PaneState, DEFAULT_SPLIT_RATIO,
};
use qterminal_core::workspace::derive_next_workspace_name;
use qterminal_protocol::PaneViewModeDto;

use crate::state::AppController;

impl AppController {
    pub fn dispatch(&mut self, invocation: CommandInvocation) {
        match invocation {
            CommandInvocation::PaneToggleMode { pane_id } => {
                let mut next_view = None;
                let mut target_id = String::new();
                if let Some(ws) = self.active_workspace_mut() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    target_id = target.clone();
                    if let Some(pane) = ws.panes.get_mut(&target) {
                        if let Some(tab) =
                            pane.tabs.iter_mut().find(|t| t.id == pane.active_tab_id)
                        {
                            tab.active_view = match tab.active_view {
                                PaneViewModeDto::Explorer => PaneViewModeDto::Terminal,
                                PaneViewModeDto::Terminal => PaneViewModeDto::Explorer,
                            };
                            next_view = Some(tab.active_view);
                        }
                    }
                }
                if let Some(view) = next_view {
                    let mode_label = match view {
                        PaneViewModeDto::Explorer => self.i18n.t("pane.explorer"),
                        PaneViewModeDto::Terminal => self.i18n.t("pane.terminal"),
                    };
                    self.status_text = format!("{target_id} · {mode_label}");
                }
            }
            CommandInvocation::PaneFocusIndex { index } => {
                if let Some(ws) = self.active_workspace_mut() {
                    if let Some(target) = get_pane_at_index(&ws.root, index) {
                        ws.focused_pane_id = target;
                    }
                }
            }
            CommandInvocation::PaneFocusDirection { direction } => {
                if let Some(ws) = self.active_workspace_mut() {
                    if let Some(neighbor) =
                        find_neighbor_in_direction(&ws.root, &ws.focused_pane_id, direction)
                    {
                        ws.focused_pane_id = neighbor;
                    }
                }
            }
            CommandInvocation::PaneToggleZoom { pane_id } => {
                if let Some(ws) = self.active_workspace_mut() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    if ws.zoomed_pane_id.as_deref() == Some(target.as_str()) {
                        ws.zoomed_pane_id = None;
                    } else {
                        ws.zoomed_pane_id = Some(target);
                    }
                }
            }
            CommandInvocation::PaneSplit { pane_id, direction } => {
                let Some((target, new_pane_id, split_id, inherited_path)) =
                    self.active_workspace().map(|ws| {
                        let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                        let existing: Vec<String> = ws.panes.keys().cloned().collect();
                        let new_id = next_unique_pane_id(existing.iter().map(String::as_str));
                        let split_id = next_unique_split_id(&ws.root);
                        let path = ws
                            .panes
                            .get(&target)
                            .and_then(|p| p.tabs.first())
                            .map(|t| t.path.clone())
                            .unwrap_or_else(|| r"C:\".to_string());
                        (target, new_id, split_id, path)
                    })
                else {
                    return;
                };
                let new_pane = self.make_pane(new_pane_id.clone(), &inherited_path);
                if let Some(ws) = self.active_workspace_mut() {
                    ws.root = split_pane(
                        &ws.root,
                        &target,
                        &new_pane_id,
                        direction,
                        &split_id,
                        DEFAULT_SPLIT_RATIO,
                    );
                    ws.panes.insert(new_pane_id.clone(), new_pane);
                    ws.focused_pane_id = new_pane_id;
                    ws.zoomed_pane_id = None;
                    ws.active_template = infer_template_from_layout(&ws.root);
                }
            }
            CommandInvocation::PaneClose { pane_id } => {
                if let Some(ws) = self.active_workspace_mut() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    if collect_pane_ids(&ws.root).len() <= 1 {
                        return;
                    }
                    let fallback = find_fallback_focus_pane_id(&ws.root, &target);
                    if let Some(next_root) = remove_pane(&ws.root, &target) {
                        ws.root = next_root;
                        ws.panes.remove(&target);
                        if ws.zoomed_pane_id.as_deref() == Some(target.as_str()) {
                            ws.zoomed_pane_id = None;
                        }
                        if let Some(fb) = fallback {
                            ws.focused_pane_id = fb;
                        }
                        ws.active_template = infer_template_from_layout(&ws.root);
                    }
                }
            }
            CommandInvocation::LayoutApplyTemplate { template } => {
                let next_root = create_layout_from_template(template);
                let next_ids = collect_pane_ids(&next_root);
                let missing: Vec<String> = self
                    .active_workspace()
                    .map(|ws| {
                        next_ids
                            .iter()
                            .filter(|id| !ws.panes.contains_key(*id))
                            .cloned()
                            .collect()
                    })
                    .unwrap_or_default();
                let new_panes: Vec<(String, PaneState)> = missing
                    .into_iter()
                    .map(|id| {
                        let pane = self.make_pane(id.clone(), r"C:\");
                        (id, pane)
                    })
                    .collect();
                if let Some(ws) = self.active_workspace_mut() {
                    for (id, pane) in new_panes {
                        ws.panes.insert(id, pane);
                    }
                    ws.root = next_root;
                    ws.active_template = template;
                    ws.zoomed_pane_id = None;
                    if !next_ids.contains(&ws.focused_pane_id) {
                        if let Some(first) = next_ids.first() {
                            ws.focused_pane_id = first.clone();
                        }
                    }
                }
            }
            CommandInvocation::WorkspaceNew { name, template } => {
                let ws_name = name
                    .unwrap_or_else(|| derive_next_workspace_name(&self.workspaces, "세션"));
                let tpl = template.unwrap_or(LayoutTemplateId::Quad2x2);
                let ws = self.build_workspace(ws_name, tpl, r"C:\");
                self.active_workspace_id = ws.id.clone();
                self.workspaces.push(ws);
            }
            CommandInvocation::WorkspaceSelect { workspace_id }
                if self.workspaces.iter().any(|w| w.id == workspace_id) =>
            {
                self.active_workspace_id = workspace_id;
            }
            CommandInvocation::WorkspaceClose { workspace_id } => {
                let target = workspace_id.unwrap_or_else(|| self.active_workspace_id.clone());
                let _ = self.close_workspace(&target);
            }
            CommandInvocation::WorkspaceCycle { direction } => {
                if self.workspaces.len() > 1 {
                    let cur = self
                        .workspaces
                        .iter()
                        .position(|w| w.id == self.active_workspace_id)
                        .unwrap_or(0);
                    let len = self.workspaces.len() as isize;
                    let delta = match direction {
                        CycleDirection::Next => 1,
                        CycleDirection::Prev => -1,
                    };
                    let next = (cur as isize + delta).rem_euclid(len) as usize;
                    self.active_workspace_id = self.workspaces[next].id.clone();
                }
            }
            CommandInvocation::WorkspaceFocusIndex { index } => {
                if let Some(ws) = self.workspaces.get(index) {
                    self.active_workspace_id = ws.id.clone();
                }
            }
            CommandInvocation::TabNew { pane_id, .. } => {
                let target = pane_id.or_else(|| {
                    self.active_workspace().map(|w| w.focused_pane_id.clone())
                });
                if let Some(pid) = target {
                    self.add_pane_tab(&pid);
                }
            }
            CommandInvocation::TabClose { pane_id, tab_id } => {
                let target_pane = pane_id.or_else(|| {
                    self.active_workspace().map(|w| w.focused_pane_id.clone())
                });
                if let Some(pid) = target_pane {
                    let tid = tab_id.or_else(|| {
                        self.active_workspace()
                            .and_then(|w| w.panes.get(&pid))
                            .map(|p| p.active_tab_id.clone())
                    });
                    if let Some(tid) = tid {
                        let _ = self.close_pane_tab(&pid, &tid);
                    }
                }
            }
            CommandInvocation::TabCycle { pane_id, direction } => {
                let target = pane_id.or_else(|| {
                    self.active_workspace().map(|w| w.focused_pane_id.clone())
                });
                let delta = match direction {
                    CycleDirection::Next => 1,
                    CycleDirection::Prev => -1,
                };
                if let Some(pid) = target {
                    self.cycle_pane_tab(&pid, delta);
                }
            }
            CommandInvocation::PresetOpenPalette => {
                self.settings_open = false;
                self.palette_open = !self.palette_open;
                self.palette_query.clear();
            }
            CommandInvocation::ModalClose => {
                self.palette_open = false;
                self.settings_open = false;
            }
            CommandInvocation::ExplorerOpenFilter { pane_id } => {
                if let Some(ws) = self.active_workspace() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    self.pending_filter_toggle = Some(target);
                }
            }
            CommandInvocation::TerminalCopy { .. } => {
                self.pending_terminal_copy = true;
            }
            CommandInvocation::TerminalPaste { .. } => {
                self.pending_terminal_paste = true;
            }
            CommandInvocation::SyncToggleLock { pane_id } => {
                if let Some(ws) = self.active_workspace_mut() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    if let Some(pane) = ws.panes.get_mut(&target) {
                        if let Some(tab) =
                            pane.tabs.iter_mut().find(|t| t.id == pane.active_tab_id)
                        {
                            tab.sync_locked = !tab.sync_locked;
                            let locked = tab.sync_locked;
                            self.status_text = if locked {
                                "경로 동기화 잠금 (Locked)".to_string()
                            } else {
                                "경로 동기화 활성 (Synced)".to_string()
                            };
                        }
                    }
                }
            }
            CommandInvocation::TerminalToggleBroadcast => {
                if let Some(ws) = self.active_workspace_mut() {
                    ws.broadcast_enabled = !ws.broadcast_enabled;
                    let on = ws.broadcast_enabled;
                    self.status_text = if on {
                        "브로드캐스트 입력 활성화".to_string()
                    } else {
                        "브로드캐스트 입력 해제".to_string()
                    };
                }
            }
            CommandInvocation::TerminalOpenShellMenu { pane_id } => {
                if let Some(ws) = self.active_workspace() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    self.pending_shell_menu_pane = Some(target);
                }
            }
            CommandInvocation::TerminalKillActive { pane_id } => {
                if let Some(ws) = self.active_workspace() {
                    let target = pane_id.unwrap_or_else(|| ws.focused_pane_id.clone());
                    self.pending_kill_pane = Some(target);
                }
            }
            CommandInvocation::TerminalOpenBackgroundManager => {
                self.pending_bg_manager = true;
            }
            _ => {}
        }
    }
}
