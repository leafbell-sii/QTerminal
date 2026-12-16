use qterminal_protocol::PaneViewModeDto;

pub const DEFAULT_TERMINAL_TAB_LABEL: &str = "Terminal";

pub fn extract_leaf_folder_label(path: &str) -> String {
    let trimmed = path.trim_end_matches(['\\', '/']);
    if trimmed.is_empty() || trimmed.ends_with(':') {
        let base = if trimmed.is_empty() { "C:" } else { trimmed };
        return format!("{base}\\");
    }
    trimmed
        .rsplit(['\\', '/'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(path)
        .to_string()
}

pub fn resolve_pane_tab_label(
    active_view: PaneViewModeDto,
    path: &str,
    custom_title: Option<&str>,
    session_title: Option<&str>,
) -> String {
    if let Some(custom) = custom_title.map(str::trim).filter(|s| !s.is_empty()) {
        return custom.to_string();
    }
    if active_view == PaneViewModeDto::Terminal {
        return session_title
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_TERMINAL_TAB_LABEL)
            .to_string();
    }
    extract_leaf_folder_label(path)
}

pub fn resolve_pane_tab_tooltip(
    active_view: PaneViewModeDto,
    path: &str,
    custom_title: Option<&str>,
    session_title: Option<&str>,
    shell_name: Option<&str>,
) -> String {
    let label = resolve_pane_tab_label(active_view, path, custom_title, session_title);
    if active_view == PaneViewModeDto::Terminal {
        let mut parts = vec![label.clone()];
        if let Some(shell) = shell_name.filter(|s| !s.is_empty() && *s != label) {
            parts.push(shell.to_string());
        }
        if !path.is_empty() {
            parts.push(path.to_string());
        }
        return parts.join(" · ");
    }
    if custom_title.map(str::trim).is_some_and(|s| !s.is_empty()) {
        format!("{label} · {path}")
    } else {
        path.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_title_takes_precedence_over_view_and_session() {
        assert_eq!(
            resolve_pane_tab_label(
                PaneViewModeDto::Terminal,
                r"C:\Projects\QTerminal",
                Some("  Build  "),
                Some("claude")
            ),
            "Build"
        );
    }

    #[test]
    fn leaf_folder_and_terminal_fallbacks() {
        assert_eq!(extract_leaf_folder_label(r"C:\"), r"C:\");
        assert_eq!(extract_leaf_folder_label(r"C:\Users\dev\"), "dev");
        assert_eq!(
            resolve_pane_tab_label(PaneViewModeDto::Terminal, r"C:\", None, None),
            DEFAULT_TERMINAL_TAB_LABEL
        );
        assert_eq!(
            resolve_pane_tab_label(PaneViewModeDto::Terminal, r"C:\", None, Some("vim")),
            "vim"
        );
    }
}
