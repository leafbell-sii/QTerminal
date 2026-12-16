use std::collections::{BTreeMap, BTreeSet, HashSet};

use qterminal_core::layout::{
    collect_pane_ids, compute_layout_slots, create_layout_from_template, reset_split_ratio,
    resolve_pane_tab_label, update_split_ratio, ComputedLayoutSlots, LayoutTemplateId, PaneState,
    PaneTab, DEFAULT_SPLITTER_THICKNESS_PX,
};
use qterminal_core::shortcuts::{
    apply_keybinding_overrides, default_keybindings, resolve_keybinding, KeyEventLike,
    KeybindingEntry, ShortcutContext, ShortcutMatchResult,
};
use qterminal_core::workspace::WorkspaceSession;
use qterminal_protocol::{
    AllConfigBundle, PaneKindDto, PaneViewModeDto, SplitDirectionDto, ThemeMode, UiDensity,
};

use crate::i18n::I18nCatalog;
use crate::session_persistence::restore_workspaces_from_session;

pub struct AppController {
    pub workspaces: Vec<WorkspaceSession>,
    pub active_workspace_id: String,
    pub keybindings: Vec<KeybindingEntry>,
    pub i18n: I18nCatalog,
    pub viewport_width: f64,
    pub viewport_height: f64,
    pub dark_mode: bool,
    pub comfortable: bool,
    pub show_hidden: bool,
    pub palette_open: bool,
    pub palette_query: String,
    pub settings_open: bool,
    pub settings: qterminal_protocol::AppSettings,
    pub status_text: String,
    pub default_shell_profile_id: String,
    pub ime_preedit: String,
    pub pending_filter_toggle: Option<String>,
    pub pending_terminal_copy: bool,
    pub pending_terminal_paste: bool,
    pub pending_shell_menu_pane: Option<String>,
    pub pending_kill_pane: Option<String>,
    pub pending_bg_manager: bool,
    next_ws_seq: usize,
    next_tab_seq: usize,
}

impl AppController {
    pub fn from_bundle(
        bundle: Option<&AllConfigBundle>,
        default_dir: String,
        default_shell_profile_id: String,
    ) -> Self {
        let (settings, keybindings) = match bundle {
            Some(b) => (
                b.settings.clone(),
                apply_keybinding_overrides(&default_keybindings(), &b.keybindings.overrides),
            ),
            None => (qterminal_protocol::AppSettings::default(), default_keybindings()),
        };
        let dark_mode = settings.theme == ThemeMode::Dark;
        let comfortable = settings.ui_density == UiDensity::Comfortable;
        let show_hidden = settings.explorer.show_hidden_files;
        let i18n = I18nCatalog::new(settings.locale);
        let ready_text = i18n.t("app.title").to_string();
        let mut ctrl = Self {
            workspaces: Vec::new(),
            active_workspace_id: String::new(),
            keybindings,
            i18n,
            viewport_width: 1440.0,
            viewport_height: 844.0,
            dark_mode,
            comfortable,
            show_hidden,
            palette_open: false,
            palette_query: String::new(),
            settings_open: false,
            settings,
            status_text: ready_text,
            default_shell_profile_id,
            ime_preedit: String::new(),
            pending_filter_toggle: None,
            pending_terminal_copy: false,
            pending_terminal_paste: false,
            pending_shell_menu_pane: None,
            pending_kill_pane: None,
            pending_bg_manager: false,
            next_ws_seq: 1,
            next_tab_seq: 1,
        };
        if let Some((restored_ws, active_id)) = bundle
            .and_then(|b| b.session.as_ref())
            .and_then(|s| restore_workspaces_from_session(s, &default_dir, &ctrl.default_shell_profile_id))
        {
            ctrl.next_ws_seq = restored_ws.len() + 1;
            ctrl.next_tab_seq = restored_ws
                .iter()
                .flat_map(|w| w.panes.values())
                .map(|p| p.tabs.len())
                .sum::<usize>()
                + 1;
            ctrl.workspaces = restored_ws;
            ctrl.active_workspace_id = active_id;
        } else {
            let ws = ctrl.build_workspace(
                "세션 1".to_string(),
                LayoutTemplateId::Quad2x2,
                &default_dir,
            );
            ctrl.active_workspace_id = ws.id.clone();
            ctrl.workspaces.push(ws);
        }
        ctrl
    }

    pub(crate) fn make_tab(&mut self, path: &str) -> PaneTab {
        let tab_id = format!("tab-{}", self.next_tab_seq);
        self.next_tab_seq += 1;
        PaneTab {
            id: tab_id,
            active_view: PaneViewModeDto::Explorer,
            path: path.to_string(),
            history: vec![path.to_string()],
            history_index: 0,
            terminal_session_id: None,
            shell_profile_id: self.default_shell_profile_id.clone(),
            elevated: false,
            sync_locked: false,
            keep_alive_on_switch: true,
            pending_sync_path: None,
            startup_command: None,
            startup_command_wait_for_prompt: true,
            custom_title: None,
        }
    }

    pub fn select_pane_tab(&mut self, pane_id: &str, tab_id: &str) {
        if let Some(ws) = self.active_workspace_mut() {
            if let Some(pane) = ws.panes.get_mut(pane_id) {
                if pane.tabs.iter().any(|t| t.id == tab_id) {
                    pane.active_tab_id = tab_id.to_string();
                }
            }
        }
    }

    pub fn add_pane_tab(&mut self, pane_id: &str) {
        let inherited_path = self
            .pane_path(pane_id)
            .unwrap_or_else(|| r"C:\".to_string());
        let tab = self.make_tab(&inherited_path);
        let new_id = tab.id.clone();
        if let Some(ws) = self.active_workspace_mut() {
            if let Some(pane) = ws.panes.get_mut(pane_id) {
                pane.tabs.push(tab);
                pane.active_tab_id = new_id;
            }
        }
    }

    pub fn close_pane_tab(&mut self, pane_id: &str, tab_id: &str) -> Option<String> {
        let ws = self.active_workspace_mut()?;
        let pane = ws.panes.get_mut(pane_id)?;
        if pane.tabs.len() <= 1 {
            return None;
        }
        let pos = pane.tabs.iter().position(|t| t.id == tab_id)?;
        let removed = pane.tabs.remove(pos);
        if pane.active_tab_id == tab_id {
            let next_idx = pos.min(pane.tabs.len().saturating_sub(1));
            pane.active_tab_id = pane.tabs[next_idx].id.clone();
        }
        removed.terminal_session_id
    }

    pub fn cycle_pane_tab(&mut self, pane_id: &str, delta: isize) {
        if let Some(ws) = self.active_workspace_mut() {
            if let Some(pane) = ws.panes.get_mut(pane_id) {
                if pane.tabs.len() <= 1 {
                    return;
                }
                let cur = pane
                    .tabs
                    .iter()
                    .position(|t| t.id == pane.active_tab_id)
                    .unwrap_or(0);
                let len = pane.tabs.len() as isize;
                let next = (cur as isize + delta).rem_euclid(len) as usize;
                pane.active_tab_id = pane.tabs[next].id.clone();
            }
        }
    }

    pub fn close_workspace(&mut self, workspace_id: &str) -> Vec<String> {
        if self.workspaces.len() <= 1 {
            return Vec::new();
        }
        let Some(pos) = self.workspaces.iter().position(|w| w.id == workspace_id) else {
            return Vec::new();
        };
        let removed = self.workspaces.remove(pos);
        if self.active_workspace_id == workspace_id {
            let next_idx = pos.min(self.workspaces.len().saturating_sub(1));
            self.active_workspace_id = self.workspaces[next_idx].id.clone();
        }
        removed
            .panes
            .values()
            .flat_map(|p| p.tabs.iter())
            .filter_map(|t| t.terminal_session_id.clone())
            .collect()
    }

    pub(crate) fn make_pane(&mut self, pane_id: String, path: &str) -> PaneState {
        let tab_id = format!("tab-{}", self.next_tab_seq);
        self.next_tab_seq += 1;
        PaneState {
            id: pane_id,
            kind: PaneKindDto::Normal,
            active_tab_id: tab_id.clone(),
            tabs: vec![PaneTab {
                id: tab_id,
                active_view: PaneViewModeDto::Explorer,
                path: path.to_string(),
                history: vec![path.to_string()],
                history_index: 0,
                terminal_session_id: None,
                shell_profile_id: self.default_shell_profile_id.clone(),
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

    pub(crate) fn build_workspace(
        &mut self,
        name: String,
        template: LayoutTemplateId,
        default_dir: &str,
    ) -> WorkspaceSession {
        let ws_id = format!("ws-{}", self.next_ws_seq);
        self.next_ws_seq += 1;
        let root = create_layout_from_template(template);
        let pane_ids = collect_pane_ids(&root);
        let mut panes = BTreeMap::new();
        for pane_id in &pane_ids {
            panes.insert(pane_id.clone(), self.make_pane(pane_id.clone(), default_dir));
        }
        let focused_pane_id = pane_ids
            .first()
            .cloned()
            .unwrap_or_else(|| "pane-1".to_string());
        WorkspaceSession {
            id: ws_id,
            name,
            root,
            active_template: template,
            panes,
            focused_pane_id,
            zoomed_pane_id: None,
            broadcast_enabled: false,
            broadcast_excluded_pane_ids: BTreeSet::new(),
            active_preset_id: None,
        }
    }

    pub fn active_workspace(&self) -> Option<&WorkspaceSession> {
        self.workspaces
            .iter()
            .find(|w| w.id == self.active_workspace_id)
            .or_else(|| self.workspaces.first())
    }

    pub fn active_workspace_mut(&mut self) -> Option<&mut WorkspaceSession> {
        let target = self.active_workspace_id.clone();
        self.workspaces.iter_mut().find(|w| w.id == target)
    }

    pub fn compute_slots(&self) -> ComputedLayoutSlots {
        let Some(ws) = self.active_workspace() else {
            return ComputedLayoutSlots::default();
        };
        compute_layout_slots(
            &ws.root,
            ws.zoomed_pane_id.as_deref(),
            self.viewport_width,
            self.viewport_height,
            DEFAULT_SPLITTER_THICKNESS_PX,
        )
    }

    pub fn active_contexts(&self) -> HashSet<ShortcutContext> {
        let mut ctx = HashSet::from([ShortcutContext::Global]);
        if self.palette_open || self.settings_open {
            ctx.insert(ShortcutContext::Modal);
            return ctx;
        }
        if let Some(ws) = self.active_workspace() {
            if let Some(pane) = ws.panes.get(&ws.focused_pane_id) {
                if let Some(tab) = pane
                    .tabs
                    .iter()
                    .find(|t| t.id == pane.active_tab_id)
                    .or_else(|| pane.tabs.first())
                {
                    match tab.active_view {
                        PaneViewModeDto::Explorer => {
                            ctx.insert(ShortcutContext::Explorer);
                        }
                        PaneViewModeDto::Terminal => {
                            ctx.insert(ShortcutContext::Terminal);
                        }
                    }
                }
            }
        }
        ctx
    }

    pub fn handle_key_event(&mut self, event: KeyEventLike) -> bool {
        let contexts = self.active_contexts();
        match resolve_keybinding(&event, &contexts, &self.keybindings) {
            ShortcutMatchResult::Matched { binding, .. } => {
                self.dispatch(binding.invocation);
                true
            }
            ShortcutMatchResult::NotMatched { .. } => false,
        }
    }

    pub fn update_ratio(&mut self, split_id: &str, ratio: f64) {
        if let Some(ws) = self.active_workspace_mut() {
            ws.root = update_split_ratio(&ws.root, split_id, ratio);
        }
    }

    pub fn reset_ratio(&mut self, split_id: &str) {
        if let Some(ws) = self.active_workspace_mut() {
            ws.root = reset_split_ratio(&ws.root, split_id);
        }
    }

    pub fn pane_tab_label_with_title(
        &self,
        pane: &PaneState,
        session_title: Option<&str>,
    ) -> String {
        let Some(tab) = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())
        else {
            return pane.id.clone();
        };
        resolve_pane_tab_label(
            tab.active_view,
            &tab.path,
            tab.custom_title.as_deref(),
            session_title,
        )
    }

    pub fn focused_terminal_session_id(&self) -> Option<String> {
        let ws = self.active_workspace()?;
        let pane = ws.panes.get(&ws.focused_pane_id)?;
        let tab = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())?;
        if tab.active_view == PaneViewModeDto::Terminal {
            tab.terminal_session_id.clone()
        } else {
            None
        }
    }

    pub fn session_id_for_pane(&self, pane_id: &str) -> Option<String> {
        let ws = self.active_workspace()?;
        let pane = ws.panes.get(pane_id)?;
        let tab = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())?;
        tab.terminal_session_id.clone()
    }

    pub fn pane_path(&self, pane_id: &str) -> Option<String> {
        let ws = self.active_workspace()?;
        let pane = ws.panes.get(pane_id)?;
        let tab = pane
            .tabs
            .iter()
            .find(|t| t.id == pane.active_tab_id)
            .or_else(|| pane.tabs.first())?;
        Some(tab.path.clone())
    }

    /// Updates a pane's active tab path and returns `(session_id, sync_locked)` for optional `sync_cd`.
    pub fn navigate_pane(&mut self, pane_id: &str, new_path: String) -> (Option<String>, bool) {
        if let Some(ws) = self.active_workspace_mut() {
            if let Some(pane) = ws.panes.get_mut(pane_id) {
                let idx = pane
                    .tabs
                    .iter()
                    .position(|t| t.id == pane.active_tab_id)
                    .unwrap_or(0);
                if let Some(tab) = pane.tabs.get_mut(idx) {
                    if !tab.path.eq_ignore_ascii_case(&new_path) {
                        tab.history.truncate(tab.history_index + 1);
                        tab.path = new_path.clone();
                        tab.history.push(new_path);
                        tab.history_index = tab.history.len().saturating_sub(1);
                    }
                    return (tab.terminal_session_id.clone(), tab.sync_locked);
                }
            }
        }
        (None, true)
    }

    pub fn navigate_history(
        &mut self,
        pane_id: &str,
        delta: isize,
    ) -> Option<(String, Option<String>, bool)> {
        let ws = self.active_workspace_mut()?;
        let pane = ws.panes.get_mut(pane_id)?;
        let idx = pane
            .tabs
            .iter()
            .position(|t| t.id == pane.active_tab_id)
            .unwrap_or(0);
        let tab = pane.tabs.get_mut(idx)?;
        let next_idx = tab.history_index as isize + delta;
        if next_idx < 0 || next_idx as usize >= tab.history.len() {
            return None;
        }
        tab.history_index = next_idx as usize;
        tab.path = tab.history[tab.history_index].clone();
        Some((tab.path.clone(), tab.terminal_session_id.clone(), tab.sync_locked))
    }

    pub fn ensure_terminal_spawned(&mut self, pool: &mut crate::terminal_pool::TerminalPool) {
        let slots = self.compute_slots();
        let mut to_spawn = Vec::new();
        if let Some(ws) = self.active_workspace() {
            for slot in &slots.panes {
                if let Some(pane) = ws.panes.get(&slot.pane_id) {
                    if let Some(tab) = pane
                        .tabs
                        .iter()
                        .find(|t| t.id == pane.active_tab_id)
                        .or_else(|| pane.tabs.first())
                    {
                        if tab.active_view == PaneViewModeDto::Terminal
                            && tab.terminal_session_id.is_none()
                        {
                            to_spawn.push((
                                slot.pane_id.clone(),
                                tab.id.clone(),
                                tab.shell_profile_id.clone(),
                                tab.path.clone(),
                                tab.elevated,
                                (slot.width - 2.0).max(200.0),
                                (slot.height - 58.0).max(120.0),
                            ));
                        }
                    }
                }
            }
        }
        for (pane_id, tab_id, profile_id, cwd, elevated, w, h) in to_spawn {
            match pool.spawn_session(&pane_id, &tab_id, &profile_id, &cwd, elevated, w, h) {
                Ok(sid) => {
                    if let Some(ws) = self.active_workspace_mut() {
                        if let Some(pane) = ws.panes.get_mut(&pane_id) {
                            if let Some(tab) = pane.tabs.iter_mut().find(|t| t.id == tab_id) {
                                tab.terminal_session_id = Some(sid);
                            }
                        }
                    }
                }
                Err(err) => {
                    self.status_text = format!("Terminal spawn failed: {err}");
                }
            }
        }
    }

    pub fn take_pending_filter_toggle(&mut self) -> Option<String> {
        self.pending_filter_toggle.take()
    }

    pub fn apply_terminal_cwd_updates(
        &mut self,
        updates: &[(String, String)],
    ) -> Vec<(String, String)> {
        let mut synced = Vec::new();
        if updates.is_empty() {
            return synced;
        }
        for ws in &mut self.workspaces {
            for (pane_id, pane) in &mut ws.panes {
                for tab in &mut pane.tabs {
                    if tab.sync_locked {
                        continue;
                    }
                    if let Some(ref sid) = tab.terminal_session_id {
                        if let Some((_, new_cwd)) = updates.iter().find(|(s, _)| s == sid) {
                            if !tab.path.eq_ignore_ascii_case(new_cwd) {
                                tab.path = new_cwd.clone();
                                synced.push((pane_id.clone(), new_cwd.clone()));
                            }
                        }
                    }
                }
            }
        }
        synced
    }

    pub fn active_terminal_input_targets(&self) -> Vec<String> {
        let Some(ws) = self.active_workspace() else {
            return Vec::new();
        };
        if ws.broadcast_enabled {
            let mut ids = Vec::new();
            for (pane_id, pane) in &ws.panes {
                if ws.broadcast_excluded_pane_ids.contains(pane_id) {
                    continue;
                }
                if let Some(tab) = pane
                    .tabs
                    .iter()
                    .find(|t| t.id == pane.active_tab_id)
                    .or_else(|| pane.tabs.first())
                {
                    if tab.active_view == PaneViewModeDto::Terminal {
                        if let Some(ref sid) = tab.terminal_session_id {
                            ids.push(sid.clone());
                        }
                    }
                }
            }
            if !ids.is_empty() {
                return ids;
            }
        }
        self.focused_terminal_session_id().into_iter().collect()
    }

    pub fn clear_pane_session(&mut self, pane_id: &str) {
        if let Some(ws) = self.active_workspace_mut() {
            if let Some(pane) = ws.panes.get_mut(pane_id) {
                let idx = pane
                    .tabs
                    .iter()
                    .position(|t| t.id == pane.active_tab_id)
                    .unwrap_or(0);
                if let Some(tab) = pane.tabs.get_mut(idx) {
                    tab.terminal_session_id = None;
                    tab.active_view = PaneViewModeDto::Explorer;
                }
            }
        }
    }

    pub fn clear_session_by_id(&mut self, session_id: &str) {
        for ws in &mut self.workspaces {
            for pane in ws.panes.values_mut() {
                for tab in &mut pane.tabs {
                    if tab.terminal_session_id.as_deref() == Some(session_id) {
                        tab.terminal_session_id = None;
                        tab.active_view = PaneViewModeDto::Explorer;
                    }
                }
            }
        }
    }

    pub fn split_direction_flag(horizontal: bool) -> SplitDirectionDto {
        if horizontal {
            SplitDirectionDto::Horizontal
        } else {
            SplitDirectionDto::Vertical
        }
    }
}
