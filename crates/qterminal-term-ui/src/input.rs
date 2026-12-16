#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct VtModifiers {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
}

/// Encodes a physical ScanCode + optional text into VT/ANSI escape bytes for ConPTY.
pub fn encode_key_to_vt(
    code: &str,
    text: Option<&str>,
    mods: VtModifiers,
    app_cursor: bool,
) -> Option<Vec<u8>> {
    // Special navigation & editing keys
    let special: Option<&[u8]> = match code {
        "Enter" | "NumpadEnter" => Some(b"\r"),
        "Backspace" => Some(if mods.ctrl { b"\x08" } else { b"\x7f" }),
        "Tab" => Some(if mods.shift { b"\x1b[Z" } else { b"\t" }),
        "Escape" => Some(b"\x1b"),
        "ArrowUp" => Some(if app_cursor { b"\x1bOA" } else { b"\x1b[A" }),
        "ArrowDown" => Some(if app_cursor { b"\x1bOB" } else { b"\x1b[B" }),
        "ArrowRight" => Some(if app_cursor { b"\x1bOC" } else { b"\x1b[C" }),
        "ArrowLeft" => Some(if app_cursor { b"\x1bOD" } else { b"\x1b[D" }),
        "Home" => Some(if app_cursor { b"\x1bOH" } else { b"\x1b[H" }),
        "End" => Some(if app_cursor { b"\x1bOF" } else { b"\x1b[F" }),
        "Insert" => Some(b"\x1b[2~"),
        "Delete" => Some(b"\x1b[3~"),
        "PageUp" => Some(b"\x1b[5~"),
        "PageDown" => Some(b"\x1b[6~"),
        "F1" => Some(b"\x1bOP"),
        "F2" => Some(b"\x1bOQ"),
        "F3" => Some(b"\x1bOR"),
        "F4" => Some(b"\x1bOS"),
        "F5" => Some(b"\x1b[15~"),
        "F6" => Some(b"\x1b[17~"),
        "F7" => Some(b"\x1b[18~"),
        "F8" => Some(b"\x1b[19~"),
        "F9" => Some(b"\x1b[20~"),
        "F10" => Some(b"\x1b[21~"),
        "F11" => Some(b"\x1b[23~"),
        "F12" => Some(b"\x1b[24~"),
        _ => None,
    };
    if let Some(seq) = special {
        return Some(seq.to_vec());
    }

    // Ctrl + A..Z -> 0x01..0x1A
    if mods.ctrl && !mods.alt {
        if let Some(letter) = code.strip_prefix("Key") {
            if let Some(ch) = letter.chars().next() {
                if ch.is_ascii_alphabetic() {
                    let ctrl_byte = (ch.to_ascii_uppercase() as u8) - b'A' + 1;
                    return Some(vec![ctrl_byte]);
                }
            }
        }
        match code {
            "BracketLeft" => return Some(vec![0x1b]),
            "Backslash" => return Some(vec![0x1c]),
            "BracketRight" => return Some(vec![0x1d]),
            "Space" => return Some(vec![0x00]),
            _ => {}
        }
    }

    // Printable UTF-8 text (including committed IME text if passed here)
    if let Some(t) = text.filter(|s| !s.is_empty()) {
        if mods.alt && !mods.ctrl {
            let mut out = Vec::with_capacity(t.len() + 1);
            out.push(0x1b);
            out.extend_from_slice(t.as_bytes());
            return Some(out);
        }
        return Some(t.as_bytes().to_vec());
    }

    None
}

/// Wraps pasted text in bracketed paste sequences when active.
pub fn encode_paste_to_vt(text: &str, bracketed_paste: bool) -> Vec<u8> {
    if bracketed_paste {
        let mut out = Vec::with_capacity(text.len() + 12);
        out.extend_from_slice(b"\x1b[200~");
        out.extend_from_slice(text.as_bytes());
        out.extend_from_slice(b"\x1b[201~");
        out
    } else {
        text.as_bytes().to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_ctrl_c_arrows_and_bracketed_paste() {
        assert_eq!(
            encode_key_to_vt(
                "KeyC",
                Some("c"),
                VtModifiers {
                    ctrl: true,
                    alt: false,
                    shift: false
                },
                false
            ),
            Some(vec![0x03])
        );
        assert_eq!(
            encode_key_to_vt("ArrowUp", None, VtModifiers::default(), true),
            Some(b"\x1bOA".to_vec())
        );
        assert_eq!(
            encode_paste_to_vt("ls", true),
            b"\x1b[200~ls\x1b[201~".to_vec()
        );
    }
}
