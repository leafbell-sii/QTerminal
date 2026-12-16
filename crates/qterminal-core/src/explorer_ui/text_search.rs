pub const MAX_SEARCH_MATCHES: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextMatch {
    pub start: usize,
    pub end: usize,
    pub line: usize,
    pub column: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TextSearchResult {
    pub matches: Vec<TextMatch>,
    pub truncated: bool,
}

pub fn find_text_matches(
    content: &str,
    query: &str,
    case_sensitive: bool,
    max_matches: usize,
) -> TextSearchResult {
    if content.is_empty() || query.is_empty() {
        return TextSearchResult::default();
    }
    let haystack = if case_sensitive {
        content.to_string()
    } else {
        content.to_lowercase()
    };
    let needle = if case_sensitive {
        query.to_string()
    } else {
        query.to_lowercase()
    };
    if needle.is_empty() {
        return TextSearchResult::default();
    }

    let mut matches = Vec::new();
    let mut truncated = false;
    let mut search_from = 0usize;
    let mut line = 0usize;
    let mut line_start = 0usize;
    let mut scan_idx = 0usize;

    while let Some(rel) = haystack[search_from..].find(&needle) {
        let found = search_from + rel;
        if matches.len() >= max_matches {
            truncated = true;
            break;
        }
        for (offset, ch) in haystack[scan_idx..found].char_indices() {
            if ch == '\n' {
                line += 1;
                line_start = scan_idx + offset + 1;
            }
        }
        scan_idx = found;
        let column = haystack[line_start..found].chars().count();
        matches.push(TextMatch {
            start: found,
            end: found + needle.len(),
            line,
            column,
        });
        search_from = found + needle.len();
    }

    TextSearchResult { matches, truncated }
}

pub fn step_match_index(current: Option<usize>, total: usize, forward: bool) -> Option<usize> {
    if total == 0 {
        return None;
    }
    let Some(cur) = current.filter(|&i| i < total) else {
        return Some(if forward { 0 } else { total - 1 });
    };
    if forward {
        Some((cur + 1) % total)
    } else {
        Some((cur + total - 1) % total)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn find_matches_case_insensitive_and_wraps() {
        let res = find_text_matches("Hello\nworld hello", "HELLO", false, MAX_SEARCH_MATCHES);
        assert_eq!(res.matches.len(), 2);
        assert_eq!(res.matches[0].line, 0);
        assert_eq!(res.matches[1].line, 1);
        assert_eq!(res.matches[1].column, 6);
        assert_eq!(step_match_index(Some(1), 2, true), Some(0));
        assert_eq!(step_match_index(Some(0), 2, false), Some(1));
    }
}
