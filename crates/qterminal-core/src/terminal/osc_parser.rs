use qterminal_protocol::{CwdChangeSource, PromptState};

use crate::terminal::wsl_path::WslPathTranslator;

const MAX_OSC_PAYLOAD_BYTES: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OscEvent {
    CwdChanged {
        win_path: String,
        source: CwdChangeSource,
    },
    PromptState(PromptState),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ParserState {
    Ground,
    Escape,
    OscPayload,
    OscEscape,
}

/// Chunk-boundary-safe OSC stream parser for `OSC 9;9`, `OSC 7`, and `OSC 133`.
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

        // OSC 9;9;<path> (Windows Terminal / PowerShell / CMD / Git Bash)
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

        // OSC 7;file://<host>/<path> (WSL / POSIX shells)
        if let Some(raw_uri) = text.strip_prefix("7;") {
            let win_path = self.parse_osc7_uri(raw_uri.trim())?;
            return Some(OscEvent::CwdChanged {
                win_path,
                source: CwdChangeSource::Osc7,
            });
        }

        // OSC 133;<marker>[;params] (Shell integration prompt/execution state)
        if let Some(rest) = text.strip_prefix("133;") {
            let marker = rest.as_bytes().first().copied()?;
            let state = match marker {
                b'A' | b'B' | b'D' => PromptState::Idle,
                b'C' => PromptState::Executing,
                _ => return None,
            };
            return Some(OscEvent::PromptState(state));
        }

        None
    }

    fn parse_osc7_uri(&self, uri: &str) -> Option<String> {
        let after_scheme = uri
            .strip_prefix("file://")
            .or_else(|| uri.strip_prefix("FILE://"))?;

        // Format: <host>/<path> (host may be empty, e.g. `file:///C:/Users`)
        let slash_idx = after_scheme.find('/')?;
        let host = &after_scheme[..slash_idx];
        let encoded_path = &after_scheme[slash_idx..];
        let decoded_path = percent_decode(encoded_path);

        // Special QTerminal WSL convention: `file://wsl/<distro>/home/user`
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

        // Windows drive URI: `/C:/Users/foo` -> `C:\Users\foo`
        let bytes = decoded_path.as_bytes();
        if bytes.len() >= 3
            && bytes[0] == b'/'
            && bytes[1].is_ascii_alphabetic()
            && bytes[2] == b':'
        {
            return Some(decoded_path[1..].replace('/', r"\"));
        }

        // Otherwise treat as WSL Linux path using profile's distro (or host if distro missing).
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

        // Split `\x1b]9;9;"C:\Projects\api"\x07` across 3 chunks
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

        // ST terminator (`ESC \`) split right between ESC and backslash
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

        // QTerminal WSL convention with spaces and Korean UTF-8
        let events = parser.push(b"\x1b]7;file://wsl/Ubuntu/home/dev/my%20app/%ED%95%9C%EA%B8%80\x07");
        assert_eq!(
            events,
            vec![OscEvent::CwdChanged {
                win_path: r"\\wsl.localhost\Ubuntu\home\dev\my app\한글".to_string(),
                source: CwdChangeSource::Osc7,
            }]
        );

        // WSL /mnt/c path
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
        let events = parser.push(b"\x1b]133;A\x07PS> \x1b]133;B\x07npm dev\x1b]133;C\x07output\x1b]133;D;0\x07");
        assert_eq!(
            events,
            vec![
                OscEvent::PromptState(PromptState::Idle),
                OscEvent::PromptState(PromptState::Idle),
                OscEvent::PromptState(PromptState::Executing),
                OscEvent::PromptState(PromptState::Idle),
            ]
        );
    }
}
