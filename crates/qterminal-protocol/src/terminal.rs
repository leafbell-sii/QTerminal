use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ShellKind {
    Pwsh,
    WindowsPowershell,
    Cmd,
    GitBash,
    Wsl,
    Custom,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShellProfile {
    pub id: String,
    pub name: String,
    pub kind: ShellKind,
    pub executable: String,
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub wsl_distro: Option<String>,
    #[serde(default)]
    #[ts(type = "Record<string, string>")]
    pub env: BTreeMap<String, String>,
    pub default_elevated: bool,
    pub auto_discovered: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalSpawnRequest {
    pub shell_profile_id: String,
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    pub elevated: bool,
    pub enable_osc_sync: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "Record<string, string>")]
    pub extra_env: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub startup_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub startup_command_wait_for_prompt: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pane_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tab_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalSpawnResponse {
    pub session_id: String,
    pub pid: u32,
    pub elevated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CwdChangeSource {
    Osc99,
    Osc7,
    Fallback,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PromptState {
    Idle,
    Executing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum PtyStreamEvent {
    Output {
        data_base64: String,
    },
    CwdChanged {
        win_path: String,
        source: CwdChangeSource,
    },
    PromptState {
        state: PromptState,
    },
    TitleChanged {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        title: Option<String>,
    },
    Exited {
        exit_code: Option<i32>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SyncCdReason {
    BusyForeground,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalSyncCdResponse {
    pub applied: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reason: Option<SyncCdReason>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalFormatDropPathsResponse {
    pub escaped_text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ElevatedHelperDisconnectedEvent {
    pub reason: String,
    pub affected_session_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TerminalSessionStatus {
    Running,
    Exited,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BackgroundTerminalDto {
    pub session_id: String,
    pub pid: u32,
    pub shell_profile_id: String,
    pub shell_kind: ShellKind,
    pub cwd: String,
    pub initial_cwd: String,
    pub elevated: bool,
    pub status: TerminalSessionStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exit_code: Option<i32>,
    pub prompt_state: PromptState,
    #[ts(type = "number")]
    pub created_at_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pane_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tab_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub title: Option<String>,
    pub attached: bool,
    pub persistent: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalAttachResponse {
    pub session: BackgroundTerminalDto,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalSessionsChangedEvent {
    pub sessions: Vec<BackgroundTerminalDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TerminalNotificationKind {
    CommandCompleted,
    OscAlert,
    Bell,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalNotificationEvent {
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pane_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tab_id: Option<String>,
    pub shell_kind: ShellKind,
    pub cwd: String,
    pub kind: TerminalNotificationKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub duration_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub body: Option<String>,
    #[ts(type = "number")]
    pub timestamp_ms: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pty_stream_event_serializes_as_camel_case_tagged_union() {
        let output = PtyStreamEvent::Output {
            data_base64: "aGVsbG8=".to_string(),
        };
        let json = serde_json::to_value(&output).unwrap();
        assert_eq!(json["type"], "output");
        assert_eq!(json["dataBase64"], "aGVsbG8=");

        let exited = PtyStreamEvent::Exited { exit_code: Some(0) };
        let json = serde_json::to_value(&exited).unwrap();
        assert_eq!(json["type"], "exited");
        assert_eq!(json["exitCode"], 0);

        let cwd = PtyStreamEvent::CwdChanged {
            win_path: r"C:\Projects".to_string(),
            source: CwdChangeSource::Osc99,
        };
        let json = serde_json::to_value(&cwd).unwrap();
        assert_eq!(json["type"], "cwdChanged");
        assert_eq!(json["winPath"], r"C:\Projects");
        assert_eq!(json["source"], "osc99");

        let title = PtyStreamEvent::TitleChanged {
            title: Some("Claude Code".to_string()),
        };
        let json = serde_json::to_value(&title).unwrap();
        assert_eq!(json["type"], "titleChanged");
        assert_eq!(json["title"], "Claude Code");
    }

    #[test]
    fn shell_kind_serializes_snake_case() {
        assert_eq!(
            serde_json::to_value(ShellKind::WindowsPowershell).unwrap(),
            "windows_powershell"
        );
        assert_eq!(
            serde_json::to_value(ShellKind::GitBash).unwrap(),
            "git_bash"
        );
    }
}
