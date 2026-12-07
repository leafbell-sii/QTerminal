use std::collections::BTreeMap;
use std::io::{self, Read, Write};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::AppError;

pub const HELPER_PROTOCOL_VERSION: u32 = 1;
pub const HELPER_MAX_FRAME_BYTES: usize = 1024 * 1024;

/// Encodes a serializable wire message into a `[4-byte LE u32 length][UTF-8 JSON]` frame.
pub fn write_frame<W: Write, T: Serialize>(writer: &mut W, message: &T) -> io::Result<()> {
    let payload = serde_json::to_vec(message)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    if payload.len() > HELPER_MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!(
                "helper wire frame exceeds limit ({} > {})",
                payload.len(),
                HELPER_MAX_FRAME_BYTES
            ),
        ));
    }
    let len_bytes = (payload.len() as u32).to_le_bytes();
    writer.write_all(&len_bytes)?;
    writer.write_all(&payload)?;
    writer.flush()
}

/// Reads and deserializes a length-prefixed `[4-byte LE u32 length][UTF-8 JSON]` frame.
/// Returns `Ok(None)` on clean EOF at a frame boundary.
pub fn read_frame<R: Read, T: DeserializeOwned>(reader: &mut R) -> io::Result<Option<T>> {
    let mut len_buf = [0u8; 4];
    match reader.read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(err) => return Err(err),
    }

    let len = u32::from_le_bytes(len_buf) as usize;
    if len == 0 || len > HELPER_MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("invalid helper wire frame length: {len}"),
        ));
    }

    let mut payload = vec![0u8; len];
    reader.read_exact(&mut payload)?;

    let decoded = serde_json::from_slice(&payload)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    Ok(Some(decoded))
}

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
