#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkdownBlock {
    Heading {
        level: u8,
        text: String,
    },
    Code {
        language: String,
        code: String,
    },
    HorizontalRule,
    Blockquote {
        lines: Vec<String>,
    },
    ListItem {
        ordered: bool,
        indent: usize,
        checked: Option<bool>,
        text: String,
    },
    Table {
        headers: Vec<String>,
        rows: Vec<Vec<String>>,
    },
    Paragraph {
        text: String,
    },
}

fn is_hr(trimmed: &str) -> bool {
    trimmed.len() >= 3
        && (trimmed.chars().all(|c| c == '-')
            || trimmed.chars().all(|c| c == '*')
            || trimmed.chars().all(|c| c == '_'))
}

fn parse_heading(trimmed: &str) -> Option<(u8, String)> {
    let hashes = trimmed.bytes().take_while(|&b| b == b'#').count();
    if !(1..=6).contains(&hashes) {
        return None;
    }
    let rest = &trimmed[hashes..];
    if !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    Some((hashes as u8, rest.trim().to_string()))
}

fn parse_list_item(line: &str) -> Option<MarkdownBlock> {
    let indent = line
        .chars()
        .take_while(|&c| c == ' ' || c == '\t')
        .map(|c| if c == '\t' { 2 } else { 1 })
        .sum::<usize>();
    let rest = line.trim_start();
    if let Some(after) = rest
        .strip_prefix("- ")
        .or_else(|| rest.strip_prefix("* "))
        .or_else(|| rest.strip_prefix("+ "))
    {
        if let Some(task) = after.strip_prefix("[ ] ") {
            return Some(MarkdownBlock::ListItem {
                ordered: false,
                indent,
                checked: Some(false),
                text: task.to_string(),
            });
        }
        if let Some(task) = after.strip_prefix("[x] ").or_else(|| after.strip_prefix("[X] ")) {
            return Some(MarkdownBlock::ListItem {
                ordered: false,
                indent,
                checked: Some(true),
                text: task.to_string(),
            });
        }
        return Some(MarkdownBlock::ListItem {
            ordered: false,
            indent,
            checked: None,
            text: after.to_string(),
        });
    }
    let digits = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits > 0 && rest[digits..].starts_with(". ") {
        return Some(MarkdownBlock::ListItem {
            ordered: true,
            indent,
            checked: None,
            text: rest[digits + 2..].to_string(),
        });
    }
    None
}

fn split_table_row(line: &str) -> Vec<String> {
    let trimmed = line.trim().trim_matches('|');
    trimmed.split('|').map(|c| c.trim().to_string()).collect()
}

fn is_table_separator(line: &str) -> bool {
    let cells = split_table_row(line);
    !cells.is_empty()
        && cells.iter().all(|c| {
            let core = c.trim_matches(':');
            core.len() >= 3 && core.chars().all(|ch| ch == '-')
        })
}

/// Pure, zero-dependency Markdown-to-block AST parser for Slint's inline file viewer.
pub fn parse_markdown_blocks(source: &str) -> Vec<MarkdownBlock> {
    let normalized = source.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    let mut blocks = Vec::new();
    let mut i = 0usize;

    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        if trimmed.is_empty() {
            i += 1;
            continue;
        }

        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fence_ch = if trimmed.starts_with('`') { '`' } else { '~' };
            let fence_len = trimmed.chars().take_while(|&c| c == fence_ch).count();
            let language = trimmed[fence_len..].trim().to_string();
            let mut code_lines = Vec::new();
            i += 1;
            while i < lines.len() {
                let cur_trim = lines[i].trim();
                if cur_trim.len() >= fence_len && cur_trim.chars().all(|c| c == fence_ch) {
                    i += 1;
                    break;
                }
                code_lines.push(lines[i]);
                i += 1;
            }
            blocks.push(MarkdownBlock::Code {
                language,
                code: code_lines.join("\n"),
            });
            continue;
        }

        if is_hr(trimmed) {
            blocks.push(MarkdownBlock::HorizontalRule);
            i += 1;
            continue;
        }

        if let Some((level, text)) = parse_heading(trimmed) {
            blocks.push(MarkdownBlock::Heading { level, text });
            i += 1;
            continue;
        }

        if line.contains('|') && i + 1 < lines.len() && is_table_separator(lines[i + 1]) {
            let headers = split_table_row(line);
            i += 2;
            let mut rows = Vec::new();
            while i < lines.len() && lines[i].contains('|') && !lines[i].trim().is_empty() {
                rows.push(split_table_row(lines[i]));
                i += 1;
            }
            blocks.push(MarkdownBlock::Table { headers, rows });
            continue;
        }

        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while i < lines.len() && lines[i].trim_start().starts_with('>') {
                let raw = lines[i].trim_start();
                let stripped = raw
                    .strip_prefix("> ")
                    .or_else(|| raw.strip_prefix('>'))
                    .unwrap_or(raw);
                quote_lines.push(stripped.to_string());
                i += 1;
            }
            blocks.push(MarkdownBlock::Blockquote { lines: quote_lines });
            continue;
        }

        if let Some(item) = parse_list_item(line) {
            blocks.push(item);
            i += 1;
            continue;
        }

        let mut para = Vec::new();
        while i < lines.len() {
            let cur = lines[i];
            let cur_t = cur.trim();
            if cur_t.is_empty()
                || cur_t.starts_with("```")
                || cur_t.starts_with("~~~")
                || is_hr(cur_t)
                || parse_heading(cur_t).is_some()
                || cur_t.starts_with('>')
                || parse_list_item(cur).is_some()
                || (cur.contains('|') && i + 1 < lines.len() && is_table_separator(lines[i + 1]))
            {
                break;
            }
            para.push(cur);
            i += 1;
        }
        blocks.push(MarkdownBlock::Paragraph {
            text: para.join("\n"),
        });
    }

    blocks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_headings_code_lists_and_tables() {
        let md = "# Title\n\n- [x] Done\n1. First\n\n```rust\nfn main() {}\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n";
        let blocks = parse_markdown_blocks(md);
        assert!(matches!(&blocks[0], MarkdownBlock::Heading { level: 1, text } if text == "Title"));
        assert!(matches!(
            &blocks[1],
            MarkdownBlock::ListItem {
                ordered: false,
                checked: Some(true),
                ..
            }
        ));
        assert!(matches!(&blocks[2], MarkdownBlock::ListItem { ordered: true, .. }));
        assert!(matches!(&blocks[3], MarkdownBlock::Code { language, .. } if language == "rust"));
        assert!(matches!(&blocks[4], MarkdownBlock::Table { headers, rows } if headers.len() == 2 && rows.len() == 1));
    }
}
