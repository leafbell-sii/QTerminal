use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum AppErrorCode {
    NotFound,
    PermissionDenied,
    AlreadyExists,
    InvalidPath,
    InvalidArgument,
    IoError,
    ClipboardError,
    PtySpawnFailed,
    PtyNotFound,
    UacCancelled,
    ElevatedHelperUnavailable,
    ExternalAppLaunchFailed,
    SchemaValidationFailed,
    InternalError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppError {
    pub code: AppErrorCode,
    pub message_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "Record<string, string>")]
    pub params: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub detail: Option<String>,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: AppErrorCode, message_key: impl Into<String>) -> Self {
        Self {
            code,
            message_key: message_key.into(),
            params: None,
            detail: None,
        }
    }

    pub fn with_param(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.params
            .get_or_insert_with(BTreeMap::new)
            .insert(key.into(), value.into());
        self
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?} ({})", self.code, self.message_key)?;
        if let Some(detail) = &self.detail {
            write!(f, ": {detail}")?;
        }
        Ok(())
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_error_serializes_with_camel_case_and_screaming_code() {
        let err = AppError::new(AppErrorCode::UacCancelled, "error.uacCancelled")
            .with_param("shell", "pwsh")
            .with_detail("User declined elevation");

        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "UAC_CANCELLED");
        assert_eq!(json["messageKey"], "error.uacCancelled");
        assert_eq!(json["params"]["shell"], "pwsh");
        assert_eq!(json["detail"], "User declined elevation");
    }

    #[test]
    fn app_error_omits_optional_none_fields() {
        let err = AppError::new(AppErrorCode::NotFound, "error.notFound");
        let json = serde_json::to_value(&err).unwrap();
        assert!(json.get("params").is_none());
        assert!(json.get("detail").is_none());
    }
}
