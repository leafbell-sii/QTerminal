use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const PRESET_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SplitDirectionDto {
    Horizontal,
    Vertical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PaneViewModeDto {
    Explorer,
    Terminal,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PaneKindDto {
    #[default]
    Normal,
    SessionList,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum LayoutNodeDto {
    Leaf {
        pane_id: String,
    },
    Split {
        id: String,
        direction: SplitDirectionDto,
        ratio: f64,
        first: Box<LayoutNodeDto>,
        second: Box<LayoutNodeDto>,
    },
}

impl LayoutNodeDto {
    pub fn leaf_count(&self) -> usize {
        match self {
            Self::Leaf { .. } => 1,
            Self::Split { first, second, .. } => first.leaf_count() + second.leaf_count(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PresetTabDto {
    pub id: String,
    pub active_view: PaneViewModeDto,
    pub path: String,
    pub shell_profile_id: String,
    pub elevated: bool,
    pub sync_locked: bool,
    pub keep_alive_on_switch: bool,
    #[serde(default)]
    pub startup_command: Option<String>,
    #[serde(default = "default_true")]
    pub startup_command_wait_for_prompt: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub custom_title: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PresetPaneDto {
    pub active_tab_id: String,
    pub tabs: Vec<PresetTabDto>,
    #[serde(default)]
    pub kind: PaneKindDto,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum DuplicatePolicy {
    SkipIfRunning,
    AllowMultiple,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum OnPresetSwitchPolicy {
    Keep,
    CloseGraceful,
    Terminate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExternalAppConfig {
    pub id: String,
    pub name: String,
    pub executable: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    pub duplicate_policy: DuplicatePolicy,
    pub on_preset_switch: OnPresetSwitchPolicy,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Preset {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub updated_at_iso: String,
    #[serde(default)]
    pub trusted_startup_commands: bool,
    pub layout: LayoutNodeDto,
    pub panes: BTreeMap<String, PresetPaneDto>,
    #[serde(default)]
    pub external_apps: Vec<ExternalAppConfig>,
}

impl Preset {
    pub fn summary(&self) -> PresetSummary {
        PresetSummary {
            id: self.id.clone(),
            name: self.name.clone(),
            description: self.description.clone(),
            updated_at_iso: self.updated_at_iso.clone(),
            pane_count: self.layout.leaf_count() as u32,
            external_app_count: self.external_apps.len() as u32,
            trusted_startup_commands: self.trusted_startup_commands,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PresetSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub updated_at_iso: String,
    pub pane_count: u32,
    pub external_app_count: u32,
    pub trusted_startup_commands: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TrackedProcessDto {
    pub preset_id: String,
    pub app_id: String,
    pub app_name: String,
    pub executable: String,
    pub pid: u32,
    pub running: bool,
    pub on_preset_switch: OnPresetSwitchPolicy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ExternalAppActionStatus {
    Launched,
    SkippedRunning,
    Kept,
    ClosedGraceful,
    GracefulTimeout,
    Terminated,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExternalAppActionOutcome {
    pub app_id: String,
    pub app_name: String,
    pub status: ExternalAppActionStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pid: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub message_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExternalAppApplyReport {
    pub previous_actions: Vec<ExternalAppActionOutcome>,
    pub launched_actions: Vec<ExternalAppActionOutcome>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExternalAppStatusChangedEvent {
    pub preset_id: String,
    pub app_id: String,
    pub pid: u32,
    pub running: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_node_dto_serializes_as_camel_case_tagged_union() {
        let node = LayoutNodeDto::Split {
            id: "root".to_string(),
            direction: SplitDirectionDto::Vertical,
            ratio: 0.55,
            first: Box::new(LayoutNodeDto::Leaf {
                pane_id: "pane-1".to_string(),
            }),
            second: Box::new(LayoutNodeDto::Leaf {
                pane_id: "pane-2".to_string(),
            }),
        };

        let json = serde_json::to_value(&node).unwrap();
        assert_eq!(json["type"], "split");
        assert_eq!(json["direction"], "vertical");
        assert_eq!(json["first"]["type"], "leaf");
        assert_eq!(json["first"]["paneId"], "pane-1");
        assert_eq!(node.leaf_count(), 2);
    }

    #[test]
    fn external_app_policies_serialize_snake_case() {
        assert_eq!(
            serde_json::to_value(DuplicatePolicy::SkipIfRunning).unwrap(),
            "skip_if_running"
        );
        assert_eq!(
            serde_json::to_value(OnPresetSwitchPolicy::CloseGraceful).unwrap(),
            "close_graceful"
        );
    }

    #[test]
    fn preset_pane_dto_defaults_kind_to_normal_when_missing() {
        let json = r#"{"activeTabId":"t1","tabs":[]}"#;
        let pane: PresetPaneDto = serde_json::from_str(json).unwrap();
        assert_eq!(pane.kind, PaneKindDto::Normal);

        let session_pane = PresetPaneDto {
            active_tab_id: "t1".to_string(),
            tabs: vec![],
            kind: PaneKindDto::SessionList,
        };
        let serialized = serde_json::to_value(&session_pane).unwrap();
        assert_eq!(serialized["kind"], "session_list");
    }

    #[test]
    fn preset_tab_dto_defaults_custom_title_to_none_when_missing() {
        let json = r#"{
            "id":"t1","activeView":"terminal","path":"C:\\","shellProfileId":"auto:pwsh",
            "elevated":false,"syncLocked":false,"keepAliveOnSwitch":true
        }"#;
        let tab: PresetTabDto = serde_json::from_str(json).unwrap();
        assert_eq!(tab.custom_title, None);
    }
}
