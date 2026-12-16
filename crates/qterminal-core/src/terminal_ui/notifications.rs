use qterminal_protocol::{
    LocaleCode, PaneKindDto, PaneViewModeDto, TerminalNotificationEvent, TerminalNotificationKind,
    TerminalSettings,
};

use crate::layout::extract_leaf_folder_label;
use crate::workspace::WorkspaceSession;

pub fn should_emit_terminal_notification(
    event: &TerminalNotificationEvent,
    settings: &TerminalSettings,
) -> bool {
    match event.kind {
        TerminalNotificationKind::CommandCompleted => {
            if !settings.notify_on_command_complete {
                return false;
            }
            let min_ms = u64::from(settings.notify_min_duration_secs) * 1000;
            event.duration_ms.unwrap_or(0) >= min_ms
        }
        TerminalNotificationKind::Bell | TerminalNotificationKind::OscAlert => {
            settings.notify_on_bell_and_osc
        }
    }
}

pub fn is_session_currently_visible_and_focused(
    session_id: &str,
    window_focused: bool,
    active_workspace_id: &str,
    focused_pane_id: &str,
    workspaces: &[WorkspaceSession],
) -> bool {
    if !window_focused {
        return false;
    }
    let Some(ws) = workspaces.iter().find(|w| w.id == active_workspace_id) else {
        return false;
    };
    let Some(pane) = ws.panes.get(focused_pane_id) else {
        return false;
    };
    if pane.kind == PaneKindDto::SessionList {
        return false;
    }
    let Some(active_tab) = pane
        .tabs
        .iter()
        .find(|t| t.id == pane.active_tab_id)
        .or_else(|| pane.tabs.first())
    else {
        return false;
    };
    active_tab.active_view == PaneViewModeDto::Terminal
        && active_tab.terminal_session_id.as_deref() == Some(session_id)
}

pub fn format_notification_duration(duration_ms: u64, locale: LocaleCode) -> String {
    let total_secs = (duration_ms as f64 / 1000.0).round().max(1.0) as u64;
    let mins = total_secs / 60;
    let secs = total_secs % 60;
    match locale {
        LocaleCode::Ko => {
            if mins > 0 {
                if secs > 0 {
                    format!("{mins}분 {secs}초")
                } else {
                    format!("{mins}분")
                }
            } else {
                format!("{secs}초")
            }
        }
        LocaleCode::En => {
            if mins > 0 {
                if secs > 0 {
                    format!("{mins}m {secs}s")
                } else {
                    format!("{mins}m")
                }
            } else {
                format!("{secs}s")
            }
        }
    }
}

pub fn format_terminal_notification_text(
    event: &TerminalNotificationEvent,
    locale: LocaleCode,
) -> (String, String) {
    let folder = if event.cwd.is_empty() {
        "Terminal".to_string()
    } else {
        extract_leaf_folder_label(&event.cwd)
    };

    match event.kind {
        TerminalNotificationKind::OscAlert => {
            let title = event
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| match locale {
                    LocaleCode::Ko => format!("터미널 알림 · {folder}"),
                    LocaleCode::En => format!("Terminal Alert · {folder}"),
                });
            let body = event
                .body
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or(folder);
            (title, body)
        }
        TerminalNotificationKind::Bell => {
            let title = match locale {
                LocaleCode::Ko => format!("터미널 알림 (BEL) · {folder}"),
                LocaleCode::En => format!("Terminal Bell · {folder}"),
            };
            let body = event
                .body
                .as_deref()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or(folder);
            (title, body)
        }
        TerminalNotificationKind::CommandCompleted => {
            let dur = format_notification_duration(event.duration_ms.unwrap_or(0), locale);
            let cmd = event
                .body
                .as_deref()
                .or(event.title.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Command");
            let title = match locale {
                LocaleCode::Ko => format!("명령 완료 ({dur}) · {folder}"),
                LocaleCode::En => format!("Command completed ({dur}) · {folder}"),
            };
            (title, cmd.to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use qterminal_protocol::ShellKind;

    use super::*;

    #[test]
    fn command_completed_respects_min_duration_threshold() {
        let settings = TerminalSettings::default(); // 5s min
        let short_ev = TerminalNotificationEvent {
            session_id: "s1".into(),
            pane_id: Some("pane-1".into()),
            tab_id: Some("t1".into()),
            shell_kind: ShellKind::Pwsh,
            kind: TerminalNotificationKind::CommandCompleted,
            title: None,
            body: Some("cargo check".into()),
            duration_ms: Some(2000),
            exit_code: Some(0),
            cwd: r"C:\Work".into(),
            timestamp_ms: 1000,
        };
        assert!(!should_emit_terminal_notification(&short_ev, &settings));

        let long_ev = TerminalNotificationEvent {
            duration_ms: Some(6500),
            ..short_ev
        };
        assert!(should_emit_terminal_notification(&long_ev, &settings));
        let (title, body) = format_terminal_notification_text(&long_ev, LocaleCode::Ko);
        assert!(title.contains("7초"));
        assert_eq!(body, "cargo check");
    }
}
