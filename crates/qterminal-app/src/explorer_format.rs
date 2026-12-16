use qterminal_core::explorer_ui::{parse_markdown_blocks, MarkdownBlock};
use qterminal_protocol::GitFileStatus;
use slint::Color;

pub fn format_size(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.1} GB", b / GB)
    } else if b >= MB {
        format!("{:.1} MB", b / MB)
    } else if b >= KB {
        format!("{:.0} KB", b / KB)
    } else {
        format!("{bytes} B")
    }
}

pub fn git_status_code(status: GitFileStatus) -> &'static str {
    match status {
        GitFileStatus::Modified => "M",
        GitFileStatus::Added => "A",
        GitFileStatus::Untracked => "?",
        GitFileStatus::Deleted => "D",
        GitFileStatus::Renamed => "R",
        GitFileStatus::Conflicted => "!",
        GitFileStatus::Ignored => "",
    }
}

pub fn parse_hex_color(hex: &str) -> Option<Color> {
    let h = hex.trim().strip_prefix('#')?;
    if h.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&h[0..2], 16).ok()?;
    let g = u8::from_str_radix(&h[2..4], 16).ok()?;
    let b = u8::from_str_radix(&h[4..6], 16).ok()?;
    Some(Color::from_rgb_u8(r, g, b))
}

pub fn is_markdown_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".md") || lower.ends_with(".markdown")
}

pub fn render_markdown_plain(source: &str) -> String {
    let blocks = parse_markdown_blocks(source);
    let mut out = Vec::with_capacity(blocks.len());
    for block in blocks {
        match block {
            MarkdownBlock::Heading { level, text } => {
                out.push(format!("{} {}", "#".repeat(usize::from(level)), text));
            }
            MarkdownBlock::Code { language, code } => {
                out.push(format!("```{language}\n{code}\n```"));
            }
            MarkdownBlock::HorizontalRule => out.push("──────────".to_string()),
            MarkdownBlock::Blockquote { lines } => {
                out.push(
                    lines
                        .iter()
                        .map(|l| format!("│ {l}"))
                        .collect::<Vec<_>>()
                        .join("\n"),
                );
            }
            MarkdownBlock::ListItem { checked, text, .. } => {
                let prefix = match checked {
                    Some(true) => "[x] ",
                    Some(false) => "[ ] ",
                    None => "• ",
                };
                out.push(format!("{prefix}{text}"));
            }
            MarkdownBlock::Table { headers, rows } => {
                out.push(headers.join(" | "));
                for row in rows {
                    out.push(row.join(" | "));
                }
            }
            MarkdownBlock::Paragraph { text } => out.push(text),
        }
    }
    out.join("\n\n")
}
