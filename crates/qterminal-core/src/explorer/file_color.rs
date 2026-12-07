use qterminal_protocol::{EntryKind, FileColorConfig, FileColorRule, FileEntry};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MatchedFileColor {
    pub rule_id: String,
    pub color: String,
    pub bold: bool,
}

#[derive(Debug, Clone)]
pub struct FileColorMatcher {
    rules: Vec<FileColorRule>,
}

impl FileColorMatcher {
    pub fn new(config: FileColorConfig) -> Self {
        Self {
            rules: config.rules,
        }
    }

    pub fn with_defaults() -> Self {
        Self::new(default_file_color_config())
    }

    /// Evaluates enabled rules from top to bottom and returns the first match.
    pub fn match_entry(&self, entry: &FileEntry) -> Option<MatchedFileColor> {
        let ext_lower = entry.extension.to_ascii_lowercase();
        for rule in &self.rules {
            if !rule.enabled || rule.entry_kind != entry.kind {
                continue;
            }
            if rule.entry_kind == EntryKind::Directory {
                return Some(MatchedFileColor {
                    rule_id: rule.id.clone(),
                    color: rule.color.clone(),
                    bold: rule.bold,
                });
            }
            if rule.extensions.is_empty()
                || rule
                    .extensions
                    .iter()
                    .any(|ext| ext.eq_ignore_ascii_case(&ext_lower))
            {
                return Some(MatchedFileColor {
                    rule_id: rule.id.clone(),
                    color: rule.color.clone(),
                    bold: rule.bold,
                });
            }
        }
        None
    }
}

pub fn default_file_color_config() -> FileColorConfig {
    FileColorConfig {
        schema_version: 1,
        rules: vec![
            FileColorRule {
                id: "dir".to_string(),
                label: "폴더".to_string(),
                entry_kind: EntryKind::Directory,
                extensions: vec![],
                color: "#61AFEF".to_string(),
                bold: true,
                enabled: true,
            },
            FileColorRule {
                id: "exec".to_string(),
                label: "실행/스크립트".to_string(),
                entry_kind: EntryKind::File,
                extensions: ["exe", "msi", "bat", "cmd", "ps1", "sh"]
                    .into_iter()
                    .map(String::from)
                    .collect(),
                color: "#98C379".to_string(),
                bold: false,
                enabled: true,
            },
            FileColorRule {
                id: "archive".to_string(),
                label: "압축 파일".to_string(),
                entry_kind: EntryKind::File,
                extensions: ["zip", "7z", "rar", "tar", "gz", "xz"]
                    .into_iter()
                    .map(String::from)
                    .collect(),
                color: "#E06C75".to_string(),
                bold: false,
                enabled: true,
            },
            FileColorRule {
                id: "code".to_string(),
                label: "소스 코드".to_string(),
                entry_kind: EntryKind::File,
                extensions: [
                    "ts", "tsx", "js", "jsx", "rs", "py", "go", "c", "cpp", "h", "cs", "java",
                ]
                .into_iter()
                .map(String::from)
                .collect(),
                color: "#E5C07B".to_string(),
                bold: false,
                enabled: true,
            },
            FileColorRule {
                id: "config".to_string(),
                label: "설정/데이터".to_string(),
                entry_kind: EntryKind::File,
                extensions: ["json", "toml", "yaml", "yml", "xml", "ini", "env"]
                    .into_iter()
                    .map(String::from)
                    .collect(),
                color: "#C678DD".to_string(),
                bold: false,
                enabled: true,
            },
            FileColorRule {
                id: "media".to_string(),
                label: "이미지/미디어".to_string(),
                entry_kind: EntryKind::File,
                extensions: [
                    "png", "jpg", "jpeg", "gif", "webp", "svg", "mp4", "mp3", "wav",
                ]
                .into_iter()
                .map(String::from)
                .collect(),
                color: "#56B6C2".to_string(),
                bold: false,
                enabled: true,
            },
            FileColorRule {
                id: "doc".to_string(),
                label: "문서".to_string(),
                entry_kind: EntryKind::File,
                extensions: ["md", "txt", "pdf", "docx", "xlsx"]
                    .into_iter()
                    .map(String::from)
                    .collect(),
                color: "#ABB2BF".to_string(),
                bold: false,
                enabled: true,
            },
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_entry(kind: EntryKind, ext: &str) -> FileEntry {
        FileEntry {
            name: format!("sample.{ext}"),
            path: "C:\\sample".to_string(),
            extension: ext.to_string(),
            kind,
            size_bytes: 0,
            modified_ms: 0,
            is_hidden: false,
            is_read_only: false,
            is_system: false,
            icon_key: "ext:txt".to_string(),
        }
    }

    #[test]
    fn matches_directory_and_extensions_case_insensitively() {
        let matcher = FileColorMatcher::with_defaults();

        let dir_match = matcher.match_entry(&make_entry(EntryKind::Directory, ""));
        assert_eq!(dir_match.as_ref().map(|m| m.rule_id.as_str()), Some("dir"));
        assert_eq!(dir_match.as_ref().map(|m| m.bold), Some(true));

        let rs_match = matcher.match_entry(&make_entry(EntryKind::File, "RS"));
        assert_eq!(rs_match.as_ref().map(|m| m.rule_id.as_str()), Some("code"));

        let unknown = matcher.match_entry(&make_entry(EntryKind::File, "unknownext"));
        assert!(unknown.is_none());
    }

    #[test]
    fn respects_rule_order_and_disabled_flag() {
        let mut config = default_file_color_config();
        config.rules[0].enabled = false;
        let matcher = FileColorMatcher::new(config);
        assert!(matcher
            .match_entry(&make_entry(EntryKind::Directory, ""))
            .is_none());
    }
}
