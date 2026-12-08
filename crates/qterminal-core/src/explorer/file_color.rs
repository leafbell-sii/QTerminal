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

fn rule(
    id: &str,
    label: &str,
    entry_kind: EntryKind,
    extensions: &[&str],
    color: &str,
    bold: bool,
) -> FileColorRule {
    FileColorRule {
        id: id.to_string(),
        label: label.to_string(),
        entry_kind,
        extensions: extensions.iter().map(|s| (*s).to_string()).collect(),
        color: color.to_string(),
        bold,
        enabled: true,
    }
}

pub fn default_file_color_config() -> FileColorConfig {
    FileColorConfig {
        schema_version: 2,
        rules: vec![
            rule("dir", "폴더", EntryKind::Directory, &[], "#60A5FA", true),
            rule(
                "c_cpp",
                "C / C++",
                EntryKind::File,
                &["c", "h", "cpp", "cc", "cxx", "hpp", "hh"],
                "#4EC9B0",
                false,
            ),
            rule("rust", "Rust", EntryKind::File, &["rs"], "#FB923C", false),
            rule(
                "ts_js",
                "JS / TS",
                EntryKind::File,
                &["ts", "tsx", "js", "jsx", "mjs", "cjs"],
                "#FACC15",
                false,
            ),
            rule(
                "python",
                "Python",
                EntryKind::File,
                &["py", "pyw", "ipynb"],
                "#34D399",
                false,
            ),
            rule(
                "code_other",
                "기타 소스 코드",
                EntryKind::File,
                &["go", "java", "cs", "kt", "swift", "rb", "php", "lua", "zig"],
                "#F59E0B",
                false,
            ),
            rule(
                "web",
                "웹 (HTML/CSS)",
                EntryKind::File,
                &["html", "htm", "css", "scss", "less", "vue", "svelte"],
                "#F472B6",
                false,
            ),
            rule(
                "text",
                "텍스트 / 로그",
                EntryKind::File,
                &["txt", "log", "csv"],
                "#67E8F9",
                false,
            ),
            rule(
                "markdown",
                "마크다운",
                EntryKind::File,
                &["md", "mdx"],
                "#38BDF8",
                false,
            ),
            rule(
                "doc",
                "문서 / 오피스",
                EntryKind::File,
                &["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx"],
                "#93C5FD",
                false,
            ),
            rule(
                "config",
                "설정 / 데이터",
                EntryKind::File,
                &["json", "toml", "yaml", "yml", "xml", "ini", "env", "conf", "sql"],
                "#C084FC",
                false,
            ),
            rule(
                "exec",
                "실행 / 스크립트",
                EntryKind::File,
                &["exe", "msi", "bat", "cmd", "ps1", "sh", "bash"],
                "#4ADE80",
                false,
            ),
            rule(
                "archive",
                "압축 파일",
                EntryKind::File,
                &["zip", "7z", "rar", "tar", "gz", "xz", "bz2"],
                "#F87171",
                false,
            ),
            rule(
                "media",
                "이미지 / 미디어",
                EntryKind::File,
                &[
                    "png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp", "mp4", "mp3", "wav",
                    "mkv", "mov",
                ],
                "#2DD4BF",
                false,
            ),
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
        assert_eq!(rs_match.as_ref().map(|m| m.rule_id.as_str()), Some("rust"));

        let c_match = matcher.match_entry(&make_entry(EntryKind::File, "C"));
        assert_eq!(c_match.as_ref().map(|m| m.rule_id.as_str()), Some("c_cpp"));

        let txt_match = matcher.match_entry(&make_entry(EntryKind::File, "txt"));
        assert_eq!(txt_match.as_ref().map(|m| m.rule_id.as_str()), Some("text"));

        let md_match = matcher.match_entry(&make_entry(EntryKind::File, "MD"));
        assert_eq!(md_match.as_ref().map(|m| m.rule_id.as_str()), Some("markdown"));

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
