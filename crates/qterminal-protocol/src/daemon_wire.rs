use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{
    AppError, BackgroundTerminalDto, CwdChangeSource, PromptState, ShellKind,
    TerminalNotificationEvent,
};

pub const DAEMON_PROTOCOL_VERSION: u32 = 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonMetadataFile {
    pub protocol_version: u32,
    pub daemon_pid: u32,
    pub pipe_name: String,
    pub started_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonSpawnSpec {
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    pub shell_profile_id: String,
    pub shell_kind: ShellKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wsl_distro: Option<String>,
    #[serde(default = "default_true")]
    pub enable_osc_sync: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pane_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tab_id: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DaemonRequest {
    AuthHello {
        #[serde(rename = "protocolVersion")]
        protocol_version: u32,
        #[serde(rename = "clientPid")]
        client_pid: u32,
    },
    Spawn {
        #[serde(rename = "requestId")]
        request_id: u64,
        spec: DaemonSpawnSpec,
    },
    ListSessions {
        #[serde(rename = "requestId")]
        request_id: u64,
    },
    Attach {
        #[serde(rename = "requestId")]
        request_id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    Detach {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    UpdateBinding {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "paneId", default)]
        pane_id: Option<String>,
        #[serde(rename = "tabId", default)]
        tab_id: Option<String>,
    },
    Write {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "dataBase64")]
        data_base64: String,
    },
    Resize {
        #[serde(rename = "sessionId")]
        session_id: String,
        cols: u16,
        rows: u16,
    },
    Kill {
        #[serde(rename = "requestId")]
        request_id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    KillAll {
        #[serde(rename = "requestId")]
        request_id: u64,
    },
    Ping,
    Shutdown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DaemonResponse {
    AuthAck {
        ok: bool,
        #[serde(rename = "daemonPid")]
        daemon_pid: u32,
        #[serde(rename = "protocolVersion")]
        protocol_version: u32,
    },
    Spawned {
        #[serde(rename = "requestId")]
        request_id: u64,
        session: BackgroundTerminalDto,
    },
    SpawnFailed {
        #[serde(rename = "requestId")]
        request_id: u64,
        error: AppError,
    },
    SessionList {
        #[serde(rename = "requestId")]
        request_id: u64,
        sessions: Vec<BackgroundTerminalDto>,
    },
    Attached {
        #[serde(rename = "requestId")]
        request_id: u64,
        session: BackgroundTerminalDto,
        #[serde(rename = "replayBase64")]
        replay_base64: String,
    },
    RequestFailed {
        #[serde(rename = "requestId")]
        request_id: u64,
        error: AppError,
    },
    Killed {
        #[serde(rename = "requestId")]
        request_id: u64,
        #[serde(rename = "killedCount")]
        killed_count: u32,
    },
    Output {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "dataBase64")]
        data_base64: String,
    },
    CwdChanged {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "winPath")]
        win_path: String,
        source: CwdChangeSource,
    },
    PromptState {
        #[serde(rename = "sessionId")]
        session_id: String,
        state: PromptState,
    },
    TitleChanged {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
    },
    Exited {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "exitCode")]
        exit_code: Option<i32>,
    },
    SessionsChanged {
        sessions: Vec<BackgroundTerminalDto>,
    },
    TerminalNotification {
        event: TerminalNotificationEvent,
    },
    Pong,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn daemon_wire_roundtrip_serializes_camel_case() {
        let req = DaemonRequest::Attach {
            request_id: 7,
            session_id: "bg-1".to_string(),
        };
        let json = serde_json::to_value(&req).unwrap();
        assert_eq!(json["type"], "attach");
        assert_eq!(json["requestId"], 7);
        assert_eq!(json["sessionId"], "bg-1");

        let back: DaemonRequest = serde_json::from_value(json).unwrap();
        assert_eq!(back, req);
    }
}
