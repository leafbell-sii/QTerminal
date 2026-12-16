use std::collections::BTreeMap;

use super::parser::format_canonical_shortcut;
use super::types::{KeyEventLike, KeybindingEntry};

pub fn apply_keybinding_overrides(
    defaults: &[KeybindingEntry],
    overrides: &BTreeMap<String, String>,
) -> Vec<KeybindingEntry> {
    defaults
        .iter()
        .map(|entry| {
            if let Some(override_val) = overrides
                .get(&entry.id)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                let mut cloned = entry.clone();
                cloned.shortcut = override_val.to_string();
                cloned
            } else {
                entry.clone()
            }
        })
        .collect()
}

pub fn record_shortcut_from_key_event(event: &KeyEventLike) -> Option<String> {
    if event.is_composing || event.code.is_empty() {
        return None;
    }
    if event.code == "Lang1"
        || event.code == "Lang2"
        || event.code.starts_with("Control")
        || event.code.starts_with("Shift")
        || event.code.starts_with("Alt")
        || event.code.starts_with("Meta")
    {
        return None;
    }
    Some(format_canonical_shortcut(
        event.ctrl_key,
        event.alt_key,
        event.shift_key,
        event.meta_key,
        &event.code,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shortcuts::default_keybindings;

    #[test]
    fn override_replaces_target_binding_only() {
        let defaults = default_keybindings();
        let mut overrides = BTreeMap::new();
        overrides.insert("pane.toggleMode".to_string(), "Control+KeyJ".to_string());
        let merged = apply_keybinding_overrides(&defaults, &overrides);
        let toggle = merged.iter().find(|e| e.id == "pane.toggleMode").unwrap();
        assert_eq!(toggle.shortcut, "Control+KeyJ");
    }

    #[test]
    fn record_shortcut_ignores_modifiers_and_ime() {
        assert_eq!(
            record_shortcut_from_key_event(&KeyEventLike {
                code: "Lang1".to_string(),
                ..Default::default()
            }),
            None
        );
        assert_eq!(
            record_shortcut_from_key_event(&KeyEventLike {
                code: "KeyP".to_string(),
                ctrl_key: true,
                shift_key: true,
                ..Default::default()
            }),
            Some("Control+Shift+KeyP".to_string())
        );
    }
}
