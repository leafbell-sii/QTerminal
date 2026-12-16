use super::types::{KeyEventLike, NormalizedShortcut};

const MODIFIER_ONLY_CODES: &[&str] = &[
    "ControlLeft",
    "ControlRight",
    "ShiftLeft",
    "ShiftRight",
    "AltLeft",
    "AltRight",
    "MetaLeft",
    "MetaRight",
];

const KOREAN_IME_CODES: &[&str] = &["Lang1", "Lang2", "KanaMode", "Convert", "NonConvert"];

pub const TERMINAL_RESERVED_SIGNALS: &[&str] = &[
    "Control+KeyC",
    "Control+KeyD",
    "Control+KeyL",
    "Control+KeyR",
    "Control+KeyW",
    "Control+KeyB",
    "Control+KeyS",
    "Control+KeyZ",
    "Control+KeyA",
    "Control+KeyE",
    "Control+KeyU",
    "Control+KeyK",
    "Tab",
    "Escape",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
];

pub fn format_canonical_shortcut(
    ctrl: bool,
    alt: bool,
    shift: bool,
    meta: bool,
    code: &str,
) -> String {
    let mut tokens: Vec<&str> = Vec::with_capacity(5);
    if ctrl {
        tokens.push("Control");
    }
    if alt {
        tokens.push("Alt");
    }
    if shift {
        tokens.push("Shift");
    }
    if meta {
        tokens.push("Meta");
    }
    tokens.push(code);
    tokens.join("+")
}

pub fn parse_shortcut(shortcut: &str) -> Option<NormalizedShortcut> {
    let raw_tokens: Vec<&str> = shortcut
        .split('+')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if raw_tokens.is_empty() {
        return None;
    }

    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut meta = false;
    let mut code: Option<&str> = None;

    for token in raw_tokens {
        match token.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" => alt = true,
            "shift" => shift = true,
            "meta" | "win" | "cmd" => meta = true,
            _ => {
                if code.is_some() {
                    return None;
                }
                code = Some(token);
            }
        }
    }

    let code = code?;
    if is_modifier_only_code(code) {
        return None;
    }

    Some(NormalizedShortcut {
        ctrl,
        alt,
        shift,
        meta,
        code: code.to_string(),
        canonical: format_canonical_shortcut(ctrl, alt, shift, meta, code),
    })
}

pub fn is_modifier_only_code(code: &str) -> bool {
    MODIFIER_ONLY_CODES.contains(&code)
}

pub fn is_ime_protected_event(event: &KeyEventLike) -> bool {
    if KOREAN_IME_CODES.contains(&event.code.as_str()) {
        return true;
    }
    let has_command_modifier = event.ctrl_key || event.alt_key || event.meta_key;
    !has_command_modifier && (event.is_composing || event.key_code == Some(229))
}

pub fn normalize_key_event(event: &KeyEventLike) -> Option<NormalizedShortcut> {
    if event.code.is_empty() || is_modifier_only_code(&event.code) {
        return None;
    }
    Some(NormalizedShortcut {
        ctrl: event.ctrl_key,
        alt: event.alt_key,
        shift: event.shift_key,
        meta: event.meta_key,
        code: event.code.clone(),
        canonical: format_canonical_shortcut(
            event.ctrl_key,
            event.alt_key,
            event.shift_key,
            event.meta_key,
            &event.code,
        ),
    })
}

pub fn is_terminal_reserved_signal(canonical_shortcut: &str) -> bool {
    TERMINAL_RESERVED_SIGNALS.contains(&canonical_shortcut)
}
