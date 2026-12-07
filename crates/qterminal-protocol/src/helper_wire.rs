use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::AppError;

pub const HELPER_PROTOCOL_VERSION: u32 = 1;
pub const HELPER_MAX_FRAME_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperSpawnSpec {
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HelperRequest {
    AuthHello {
        #[serde(rename = "protocolVersion")]
        protocol_version: u32,
        #[serde(rename = "parentPid")]
        parent_pid: u32,
    },
    Spawn {
        #[serde(rename = "requestId")]
        request_id: u64,
        spec: HelperSpawnSpec,
    },
    Write {
        #[serde(rename = "sessionId")]
        session_id: u64,
        #[serde(rename = "dataBase64")]
        data_base64: String,
    },
    Resize {
        #[serde(rename = "sessionId")]
        session_id: u64,
        cols: u16,
        rows: u16,
    },
    Kill {
        #[serde(rename = "sessionId")]
        session_id: u64,
    },
    Ping,
    Shutdown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HelperResponse {
    AuthAck {
        ok: bool,
    },
    Spawned {
        #[serde(rename = "requestId")]
        request_id: u64,
        #[serde(rename = "sessionId")]
        session_id: u64,
        pid: u32,
    },
    SpawnFailed {
        #[serde(rename = "requestId")]
        request_id: u64,
        error: AppError,
    },
    Output {
        #[serde(rename = "sessionId")]
        session_id: u64,
        #[serde(rename = "dataBase64")]
        data_base64: String,
    },
    Exited {
        #[serde(rename = "sessionId")]
        session_id: u64,
        #[serde(rename = "exitCode")]
        exit_code: Option<i32>,
    },
    Pong,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn helper_wire_tagged_union_uses_camel_case_fields() {
        let req = HelperRequest::AuthHello {
            protocol_version: HELPER_PROTOCOL_VERSION,
            parent_pid: 4242,
        };
        let json = serde_json::to_value(&req).unwrap();
        assert_eq!(json["type"], "authHello");
        assert_eq!(json["protocolVersion"], 1);
        assert_eq!(json["parentPid"], 4242);
    }
}
