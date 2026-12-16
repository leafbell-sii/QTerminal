use serde::{Deserialize, Serialize};

use crate::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    Directory,
    File,
    Symlink,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub extension: String,
    pub kind: EntryKind,
    pub size_bytes: u64,
    pub modified_ms: i64,
    pub is_hidden: bool,
    pub is_read_only: bool,
    pub is_system: bool,
    pub icon_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirListing {
    pub path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<FileEntry>,
    pub read_time_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DriveType {
    Fixed,
    Removable,
    Network,
    Cdrom,
    Ramdisk,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub root_path: String,
    pub label: String,
    pub drive_type: DriveType,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictPolicy {
    Skip,
    Overwrite,
    Rename,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchOpFailure {
    pub path: String,
    pub error: AppError,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchOpResult {
    pub succeeded: Vec<String>,
    pub failed: Vec<BatchOpFailure>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClipboardFileEffect {
    Copy,
    Cut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardFiles {
    pub paths: Vec<String>,
    pub effect: ClipboardFileEffect,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameItemResult {
    pub new_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateItemResult {
    pub created_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FsDirChangedEvent {
    pub watch_id: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileColorRule {
    pub id: String,
    pub label: String,
    pub entry_kind: EntryKind,
    pub extensions: Vec<String>,
    pub color: String,
    pub bold: bool,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileColorConfig {
    pub schema_version: u32,
    pub rules: Vec<FileColorRule>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FilePreviewKind {
    Text,
    Image,
    Binary,
    TooLarge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentDto {
    pub path: String,
    pub kind: FilePreviewKind,
    pub content: Option<String>,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub is_read_only: bool,
    pub line_ending: String,
    pub encoding: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalDragEffect {
    None,
    Copy,
    Move,
    Link,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalDragResult {
    pub effect: ExternalDragEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownFoldersDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub downloads: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub documents: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileResult {
    pub path: String,
    pub bytes_written: u64,
    pub modified_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitFileStatus {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
    Ignored,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusEntry {
    pub path: String,
    pub status: GitFileStatus,
    pub staged: bool,
    pub unstaged: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDirStatusDto {
    pub is_repo: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repo_root: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(default)]
    pub entries: Vec<GitStatusEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explorer_dtos_serialize_camel_case() {
        let entry = FileEntry {
            name: "main.rs".to_string(),
            path: "C:\\src\\main.rs".to_string(),
            extension: "rs".to_string(),
            kind: EntryKind::File,
            size_bytes: 128,
            modified_ms: 1_700_000_000_000,
            is_hidden: false,
            is_read_only: false,
            is_system: false,
            icon_key: "ext:rs".to_string(),
        };
        let json = serde_json::to_value(&entry).unwrap();
        assert_eq!(json["sizeBytes"], 128);
        assert_eq!(json["modifiedMs"], 1_700_000_000_000_i64);
        assert_eq!(json["kind"], "file");
        assert_eq!(json["iconKey"], "ext:rs");

        let git = GitDirStatusDto {
            is_repo: true,
            repo_root: Some(r"C:\repo".to_string()),
            branch: Some("main".to_string()),
            entries: vec![GitStatusEntry {
                path: r"C:\repo\src\main.rs".to_string(),
                status: GitFileStatus::Modified,
                staged: false,
                unstaged: true,
            }],
        };
        let git_json = serde_json::to_value(&git).unwrap();
        assert_eq!(git_json["isRepo"], true);
        assert_eq!(git_json["repoRoot"], r"C:\repo");
        assert_eq!(git_json["entries"][0]["status"], "modified");
    }
}
