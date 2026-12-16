use qterminal_protocol::{PromptState, ShellKind, TerminalNotificationKind};

use crate::terminal::OscEvent;

const STARTUP_BELL_GRACE_MS: u64 = 1_500;
const BELL_COOLDOWN_MS: u64 = 3_000;
const OSC_ALERT_COOLDOWN_MS: u64 = 2_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedNotification {
    pub kind: TerminalNotificationKind,
    pub exit_code: Option<i32>,
    pub duration_ms: Option<u64>,
    pub title: Option<String>,
    pub body: Option<String>,
}

/// Pure per-session tracker that detects command completion (`OSC 133;C -> 133;D` or CMD Enter -> `133;A`)
/// and TUI/CLI attention signals (`OSC 9/777/99`, standalone `BEL`) with rate-limiting.
pub struct TerminalActivityTracker {
    shell_kind: ShellKind,
    created_at_ms: u64,
    command_started_at_ms: Option<u64>,
    cmd_has_non_ws_input: bool,
    last_bell_ms: Option<u64>,
    last_osc_alert_ms: Option<u64>,
}

impl TerminalActivityTracker {
    pub fn new(shell_kind: ShellKind, created_at_ms: u64) -> Self {
        Self {
            shell_kind,
            created_at_ms,
            command_started_at_ms: None,
            cmd_has_non_ws_input: false,
            last_bell_ms: None,
            last_osc_alert_ms: None,
        }
    }

    /// Feeds raw user keystrokes so CMD (which lacks `OSC 133;C/D`) can track command start on Enter.
    pub fn on_user_input(&mut self, data: &[u8], prompt_state: PromptState, now_ms: u64) {
        if self.shell_kind != ShellKind::Cmd || prompt_state != PromptState::Idle {
            return;
        }
        for &b in data {
            if b == b'\r' || b == b'\n' {
                if self.cmd_has_non_ws_input && self.command_started_at_ms.is_none() {
                    self.command_started_at_ms = Some(now_ms);
                }
                self.cmd_has_non_ws_input = false;
            } else if b == 0x03 {
                // Ctrl+C cancels line input
                self.cmd_has_non_ws_input = false;
            } else if b == 0x08 || b == 0x7f {
                // Backspace: leave flag conservatively unchanged
            } else if !b.is_ascii_whitespace() && b >= 0x20 {
                self.cmd_has_non_ws_input = true;
            }
        }
    }

    /// Processes a live `OscEvent` (never called on attach replay) and returns a notification if triggered.
    /// Note: `CommandCompleted` is emitted with its raw `duration_ms` so the frontend/consumer can apply
    /// the user's configured `notifyMinDurationSecs` threshold dynamically without restarting shells.
    pub fn on_osc_event(&mut self, event: &OscEvent, now_ms: u64) -> Option<DetectedNotification> {
        match event {
            OscEvent::CommandStart => {
                self.command_started_at_ms = Some(now_ms);
                None
            }
            OscEvent::CommandFinished { exit_code } => {
                let started = self.command_started_at_ms.take()?;
                let duration_ms = now_ms.saturating_sub(started);
                Some(DetectedNotification {
                    kind: TerminalNotificationKind::CommandCompleted,
                    exit_code: *exit_code,
                    duration_ms: Some(duration_ms),
                    title: None,
                    body: None,
                })
            }
            OscEvent::PromptStart => {
                if self.shell_kind == ShellKind::Cmd {
                    if let Some(started) = self.command_started_at_ms.take() {
                        let duration_ms = now_ms.saturating_sub(started);
                        return Some(DetectedNotification {
                            kind: TerminalNotificationKind::CommandCompleted,
                            exit_code: None,
                            duration_ms: Some(duration_ms),
                            title: None,
                            body: None,
                        });
                    }
                }
                None
            }
            OscEvent::Notification { title, body } => {
                if let Some(last) = self.last_osc_alert_ms {
                    if now_ms.saturating_sub(last) < OSC_ALERT_COOLDOWN_MS {
                        return None;
                    }
                }
                self.last_osc_alert_ms = Some(now_ms);
                Some(DetectedNotification {
                    kind: TerminalNotificationKind::OscAlert,
                    exit_code: None,
                    duration_ms: None,
                    title: title.clone(),
                    body: Some(body.clone()),
                })
            }
            OscEvent::Bell => {
                if now_ms.saturating_sub(self.created_at_ms) < STARTUP_BELL_GRACE_MS {
                    return None;
                }
                if let Some(last) = self.last_bell_ms {
                    if now_ms.saturating_sub(last) < BELL_COOLDOWN_MS {
                        return None;
                    }
                }
                self.last_bell_ms = Some(now_ms);
                Some(DetectedNotification {
                    kind: TerminalNotificationKind::Bell,
                    exit_code: None,
                    duration_ms: None,
                    title: None,
                    body: None,
                })
            }
            OscEvent::CwdChanged { .. }
            | OscEvent::PromptInputStart
            | OscEvent::CommandLine { .. }
            | OscEvent::TitleChanged { .. } => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_osc_133_command_duration_and_exit_code() {
        let mut tracker = TerminalActivityTracker::new(ShellKind::Pwsh, 1_000);
        // Initial prompt 133;D without prior 133;C must not fire.
        assert!(tracker
            .on_osc_event(&OscEvent::CommandFinished { exit_code: Some(0) }, 1_200)
            .is_none());

        assert!(tracker.on_osc_event(&OscEvent::CommandStart, 2_000).is_none());
        let notif = tracker
            .on_osc_event(&OscEvent::CommandFinished { exit_code: Some(1) }, 8_500)
            .expect("should emit command completed");
        assert_eq!(notif.kind, TerminalNotificationKind::CommandCompleted);
        assert_eq!(notif.exit_code, Some(1));
        assert_eq!(notif.duration_ms, Some(6_500));
    }

    #[test]
    fn tracks_cmd_heuristic_via_enter_and_prompt_start() {
        let mut tracker = TerminalActivityTracker::new(ShellKind::Cmd, 1_000);
        tracker.on_user_input(b"   \r", PromptState::Idle, 2_000);
        assert!(tracker.on_osc_event(&OscEvent::PromptStart, 9_000).is_none());

        tracker.on_user_input(b"timeout /t 6\r", PromptState::Idle, 10_000);
        let notif = tracker
            .on_osc_event(&OscEvent::PromptStart, 16_200)
            .expect("CMD should emit completion on next 133;A");
        assert_eq!(notif.duration_ms, Some(6_200));
    }

    #[test]
    fn suppresses_startup_bell_and_rate_limits_osc_and_bell() {
        let mut tracker = TerminalActivityTracker::new(ShellKind::GitBash, 1_000);
        assert!(tracker.on_osc_event(&OscEvent::Bell, 2_000).is_none());
        assert!(tracker.on_osc_event(&OscEvent::Bell, 3_000).is_some());
        assert!(tracker.on_osc_event(&OscEvent::Bell, 4_000).is_none());
        assert!(tracker.on_osc_event(&OscEvent::Bell, 6_500).is_some());

        let osc = OscEvent::Notification {
            title: Some("AI".into()),
            body: "Done".into(),
        };
        assert!(tracker.on_osc_event(&osc, 7_000).is_some());
        assert!(tracker.on_osc_event(&osc, 8_000).is_none());
        assert!(tracker.on_osc_event(&osc, 9_500).is_some());
    }
}
