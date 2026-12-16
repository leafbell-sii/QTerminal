use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppHealthDto {
    pub app_version: String,
    pub protocol_version: u32,
    pub platform: String,
    pub debug_build: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SleepPreventionStateDto {
    pub active: bool,
    pub session_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopNotificationRequest {
    pub session_id: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub flash_taskbar: bool,
}
