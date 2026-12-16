use qterminal_protocol::{CwdChangeSource, PromptState};

use crate::terminal::wsl_path::WslPathTranslator;

const MAX_OSC_PAYLOAD_BYTES: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OscEvent {
    CwdChanged {
        win_path: String,
        source: CwdChangeSource,
    },
    PromptStart,
    PromptInputStart,
    CommandLine {
        command: String,
    },
    CommandStart,
    CommandFinished {
        exit_code: Option<i32>,
    },
    Notification {
        title: Option<String>,
        body: String,
    },
    TitleChanged {
        title: String,
    },
    Bell,
}

impl OscEvent {
    /// Maps shell integration markers (`OSC 133;A/B/C/D`) to the coarse `PromptState`.
    pub fn prompt_state(&self) -> Option<PromptState> {
        match self {
            Self::PromptStart | Self::PromptInputStart | Self::CommandFinished { .. } => {
                Some(PromptState::Idle)
            }
            Self::CommandStart => Some(PromptState::Executing),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ParserState {
    Ground,
    Escape,
    OscPayload,
    OscEscape,
}

/// Chunk-boundary-safe OSC & BEL stream parser for:
/// `OSC 9;9`, `OSC 7`, `OSC 133;A/B/C/D`, `OSC 9;<msg>`, `OSC 777;notify`, `OSC 99`, and standalone `BEL`.
pub struct OscStreamParser {
    state: ParserState,
    buffer: Vec<u8>,
    wsl_distro: Option<String>,
}

impl OscStreamParser {
    pub fn new(wsl_distro: Option<String>) -> Self {
        Self {
            state: ParserState::Ground,
            buffer: Vec::with_capacity(256),
            wsl_distro,
        }
    }

    pub fn push(&mut self, bytes: &[u8]) -> Vec<OscEvent> {
        let mut events = Vec::new();

        for &b in bytes {
            match self.state {
                ParserState::Ground => {
                    if b == 0x1b {
                        self.state = ParserState::Escape;
                    } else if b == 0x07 {
                        events.push(OscEvent::Bell);
                    }
                }
                ParserState::Escape => {
                    if b == b']' {
                        self.buffer.clear();
                        self.state = ParserState::OscPayload;
                    } else if b == 0x1b {
                        self.state = ParserState::Escape;
                    } else {
                        self.state = ParserState::Ground;
                    }
                }
                ParserState::OscPayload => {
                    if b == 0x07 {
                        // BEL terminator
                        if let Some(ev) = self.parse_osc_payload() {
                            events.push(ev);
                        }
                        self.buffer.clear();
                        self.state = ParserState::Ground;
                    } else if b == 0x1b {
                        self.state = ParserState::OscEscape;
                    } else if self.buffer.len() < MAX_OSC_PAYLOAD_BYTES {
                        self.buffer.push(b);
                    } else {
                        // Unterminated or oversized OSC sequence — abort safely.
                        self.buffer.clear();
                        self.state = ParserState::Ground;
                    }
                }
                ParserState::OscEscape => {
                    if b == b'\\' {
                        // ST (ESC \) terminator
                        if let Some(ev) = self.parse_osc_payload() {
                            events.push(ev);
                        }
                        self.buffer.clear();
                        self.state = ParserState::Ground;
                    } else if b == b']' {
                        // New OSC started immediately
                        self.buffer.clear();
                        self.state = ParserState::OscPayload;
                    } else if b == 0x1b {
                        self.state = ParserState::Escape;
                    } else {
                        self.buffer.clear();
                        self.state = ParserState::Ground;
                    }
                }
            }
        }

        events
    }

    fn parse_osc_payload(&self) -> Option<OscEvent> {
        let text = std::str::from_utf8(&self.buffer).ok()?.trim();
        if text.is_empty() {
            return None;
        }

        // OSC 0;<title> or OSC 2;<title> (Terminal window/tab title)
        if let Some(title) = text.strip_prefix("0;").or_else(|| text.strip_prefix("2;")) {
            return Some(OscEvent::TitleChanged {
                title: title.trim().to_string(),
            });
        }

        // OSC 9;9;<path> (Windows Terminal / PowerShell / CMD / Git Bash CWD)
        if let Some(raw_path) = text.strip_prefix("9;9;") {
            let unquoted = strip_matching_quotes(raw_path.trim());
            if unquoted.is_empty() {
                return None;
            }
            let win_path = if unquoted.starts_with('/') {
                WslPathTranslator::wsl_to_win(unquoted, self.wsl_distro.as_deref())?
            } else {
                unquoted.replace('/', r"\")
            };
            return Some(OscEvent::CwdChanged {
                win_path,
                source: CwdChangeSource::Osc99,
            });
        }

        // OSC 9;4;... is ConEmu/WT progress bar — do not treat as notification.
        if text.starts_with("9;4;") || text == "9;4" {
            return None;
        }

        // OSC 9;<message> (ConEmu / iTerm2 / Claude / Codex notification)
        if let Some(msg) = text.strip_prefix("9;") {
            let body = msg.trim();
            if !body.is_empty() {
                return Some(OscEvent::Notification {
                    title: None,
                    body: body.to_string(),
                });
            }
            return None;
        }

        // OSC 777;notify;<title>;<body>
        if let Some(rest) = text.strip_prefix("777;notify;") {
            let (title, body) = match rest.split_once(';') {
                Some((t, b)) => (t.trim(), b.trim()),
                None => ("", rest.trim()),
            };
            if !title.is_empty() || !body.is_empty() {
                return Some(OscEvent::Notification {
                    title: if title.is_empty() {
                        None
                    } else {
                        Some(title.to_string())
                    },
                    body: if body.is_empty() {
                        title.to_string()
                    } else {
                        body.to_string()
                    },
                });
            }
            return None;
        }

        // OSC 99;<metadata>;<payload> (Kitty notification protocol, basic text payload)
        if let Some(rest) = text.strip_prefix("99;") {
            let payload = match rest.split_once(';') {
                Some((_, p)) => p.trim(),
                None => rest.trim(),
            };
            if !payload.is_empty() {
                return Some(OscEvent::Notification {
                    title: None,
                    body: payload.to_string(),
                });
            }
            return None;
        }

        // OSC 7;file://<host>/<path> (WSL / POSIX shells)
        if let Some(raw_uri) = text.strip_prefix("7;") {
            let win_path = self.parse_osc7_uri(raw_uri.trim())?;
            return Some(OscEvent::CwdChanged {
                win_path,
                source: CwdChangeSource::Osc7,
            });
        }

        // OSC 633;E;<command>[;<nonce>] (VS Code / QTerminal shell integration command line)
        if let Some(rest) = text.strip_prefix("633;E;") {
            let cmd = rest.split(';').next().unwrap_or(rest).trim();
            if !cmd.is_empty() {
                return Some(OscEvent::CommandLine {
                    command: cmd.to_string(),
                });
            }
            return None;
        }

        // OSC 133;<marker>[;params] (Shell integration prompt/execution state)
        if let Some(rest) = text.strip_prefix("133;") {
            let marker = rest.as_bytes().first().copied()?;
            return match marker {
                b'A' => Some(OscEvent::PromptStart),
                b'B' => Some(OscEvent::PromptInputStart),
                b'C' => Some(OscEvent::CommandStart),
                b'D' => {
                    let exit_code = rest
                        .strip_prefix("D;")
                        .and_then(|tail| tail.split(';').next())
                        .and_then(|num| num.trim().parse::<i32>().ok());
                    Some(OscEvent::CommandFinished { exit_code })
                }
                _ => None,
            };
        }

        None
    }

    fn parse_osc7_uri(&self, uri: &str) -> Option<String> {
        let after_scheme = uri
            .strip_prefix("file://")
            .or_else(|| uri.strip_prefix("FILE://"))?;

        let slash_idx = after_scheme.find('/')?;
        let host = &after_scheme[..slash_idx];
        let encoded_path = &after_scheme[slash_idx..];
        let decoded_path = percent_decode(encoded_path);

        if host.eq_ignore_ascii_case("wsl") {
            let trimmed = decoded_path.trim_start_matches('/');
            if let Some((distro, linux_rest)) = trimmed.split_once('/') {
                let linux_path = format!("/{linux_rest}");
                return WslPathTranslator::wsl_to_win(&linux_path, Some(distro));
            }
            if !trimmed.is_empty() {
                return WslPathTranslator::wsl_to_win("/", Some(trimmed));
            }
            return None;
        }

        let bytes = decoded_path.as_bytes();
        if bytes.len() >= 3
            && bytes[0] == b'/'
            && bytes[1].is_ascii_alphabetic()
            && bytes[2] == b':'
        {
            return Some(decoded_path[1..].replace('/', r"\"));
        }

        let distro = self.wsl_distro.as_deref();
        WslPathTranslator::wsl_to_win(&decoded_path, distro)
    }
}

fn strip_matching_quotes(s: &str) -> &str {
    if s.len() >= 2 && s.starts_with('"') && s.ends_with('"') {
        &s[1..s.len() - 1]
    } else {
        s
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Decodes standard Base64 (RFC 4648) into raw bytes for OSC stream inspection.
pub fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for &b in bytes {
        if b == b'=' || b.is_ascii_whitespace() {
            continue;
        }
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn parses_osc_9_9_with_bel_and_st_across_chunk_boundaries() {
        let mut parser = OscStreamParser::new(None);

        assert!(parser.push(b"hello \x1b").is_empty());
        assert!(parser.push(b"]9;9;\"C:\\Proj").is_empty());
        let events = parser.push(b"ects\\api\"\x07world");
        assert_eq!(
            events,
            vec![OscEvent::CwdChanged {
                win_path: r"C:\Projects\api".to_string(),
                source: CwdChangeSource::Osc99,
            }]
        );

        assert!(parser.push(b"\x1b]9;9;D:\\Data\x1b").is_empty());
        let events = parser.push(b"\\prompt>");
        assert_eq!(
            events,
            vec![OscEvent::CwdChanged {
                win_path: r"D:\Data".to_string(),
                source: CwdChangeSource::Osc99,
            }]
        );
    }

    #[test]
    fn parses_osc_7_for_wsl_and_percent_encoded_utf8() {
        let mut parser = OscStreamParser::new(Some("Ubuntu".to_string()));

        let events =
            parser.push(b"\x1b]7;file://wsl/Ubuntu/home/dev/my%20app/%ED%95%9C%EA%B8%80\x07");
        assert_eq!(
            events,
            vec![OscEvent::CwdChanged {
                win_path: r"\\wsl.localhost\Ubuntu\home\dev\my app\한글".to_string(),
                source: CwdChangeSource::Osc7,
            }]
        );

        let events = parser.push(b"\x1b]7;file://wsl/Ubuntu/mnt/c/Work%20Dir\x07");
        assert_eq!(
            events,
            vec![OscEvent::CwdChanged {
                win_path: r"C:\Work Dir".to_string(),
                source: CwdChangeSource::Osc7,
            }]
        );
    }

    #[test]
    fn parses_osc_133_prompt_and_execution_states() {
        let mut parser = OscStreamParser::new(None);
        let events = parser
            .push(b"\x1b]133;A\x07PS> \x1b]133;B\x07npm dev\x1b]133;C\x07output\x1b]133;D;42\x07");
        assert_eq!(
            events,
            vec![
                OscEvent::PromptStart,
                OscEvent::PromptInputStart,
                OscEvent::CommandStart,
                OscEvent::CommandFinished { exit_code: Some(42) },
            ]
        );
        assert_eq!(events[0].prompt_state(), Some(PromptState::Idle));
        assert_eq!(events[2].prompt_state(), Some(PromptState::Executing));
        assert_eq!(events[3].prompt_state(), Some(PromptState::Idle));
    }

    #[test]
    fn parses_osc_0_and_2_titles_across_chunks() {
        let mut parser = OscStreamParser::new(None);
        assert!(parser.push(b"\x1b]0;Clau").is_empty());
        let events = parser.push(b"de Code\x07\x1b]2;Antigravity\x1b\\");
        assert_eq!(
            events,
            vec![
                OscEvent::TitleChanged {
                    title: "Claude Code".to_string(),
                },
                OscEvent::TitleChanged {
                    title: "Antigravity".to_string(),
                },
            ]
        );
    }

    #[test]
    fn parses_osc_633_e_command_line() {
        let mut parser = OscStreamParser::new(None);
        let events = parser.push(b"\x1b]633;E;nvim src/main.rs\x07\x1b]133;C\x07");
        assert_eq!(
            events,
            vec![
                OscEvent::CommandLine {
                    command: "nvim src/main.rs".to_string(),
                },
                OscEvent::CommandStart,
            ]
        );
    }

    #[test]
    fn parses_osc_9_777_99_and_standalone_bel_without_confusing_progress_or_terminators() {
        let mut parser = OscStreamParser::new(None);
        let events = parser.push(
            b"\x1b]9;4;1;50\x07\x1b]9;Build done\x07\x1b]777;notify;Claude;Turn finished\x07\x1b]99;i=1;Task ready\x1b\\\x07",
        );
        assert_eq!(
            events,
            vec![
                OscEvent::Notification {
                    title: None,
                    body: "Build done".to_string(),
                },
                OscEvent::Notification {
                    title: Some("Claude".to_string()),
                    body: "Turn finished".to_string(),
                },
                OscEvent::Notification {
                    title: None,
                    body: "Task ready".to_string(),
                },
                OscEvent::Bell,
            ]
        );
    }
}
