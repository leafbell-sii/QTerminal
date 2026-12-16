use std::collections::HashSet;

use super::parser::{
    is_ime_protected_event, is_modifier_only_code, is_terminal_reserved_signal,
    normalize_key_event, parse_shortcut,
};
use super::types::{
    KeyEventLike, KeybindingEntry, ShortcutContext, ShortcutMatchResult, ShortcutNoMatchReason,
};

const CONTEXT_PRIORITY: &[ShortcutContext] = &[
    ShortcutContext::Modal,
    ShortcutContext::Global,
    ShortcutContext::Input,
    ShortcutContext::Terminal,
    ShortcutContext::Explorer,
];

/// Resolves a keydown event against active contexts with priority:
/// `Modal > Global > (Input | Terminal | Explorer)`.
///
/// Guarantees:
/// - Korean IME composition and `Lang1`/`Lang2` keys are never intercepted.
/// - When `Terminal` is active (and no `Modal` is open), shell signals (`Ctrl+C`, etc.) pass through.
pub fn resolve_keybinding(
    event: &KeyEventLike,
    active_contexts: &HashSet<ShortcutContext>,
    bindings: &[KeybindingEntry],
) -> ShortcutMatchResult {
    if is_ime_protected_event(event) {
        return ShortcutMatchResult::NotMatched {
            reason: ShortcutNoMatchReason::ImeProtected,
        };
    }

    if is_modifier_only_code(&event.code) {
        return ShortcutMatchResult::NotMatched {
            reason: ShortcutNoMatchReason::ModifierOnly,
        };
    }

    let Some(normalized) = normalize_key_event(event) else {
        return ShortcutMatchResult::NotMatched {
            reason: ShortcutNoMatchReason::ModifierOnly,
        };
    };

    if active_contexts.contains(&ShortcutContext::Modal) {
        if let Some(binding) =
            find_binding_for_context(bindings, ShortcutContext::Modal, &normalized.canonical)
        {
            return ShortcutMatchResult::Matched {
                binding: binding.clone(),
                normalized,
            };
        }
        return ShortcutMatchResult::NotMatched {
            reason: ShortcutNoMatchReason::NoMatch,
        };
    }

    if active_contexts.contains(&ShortcutContext::Terminal)
        && is_terminal_reserved_signal(&normalized.canonical)
    {
        return ShortcutMatchResult::NotMatched {
            reason: ShortcutNoMatchReason::TerminalPassthrough,
        };
    }

    for &context in CONTEXT_PRIORITY {
        if context == ShortcutContext::Modal || !active_contexts.contains(&context) {
            continue;
        }
        if let Some(binding) =
            find_binding_for_context(bindings, context, &normalized.canonical)
        {
            return ShortcutMatchResult::Matched {
                binding: binding.clone(),
                normalized,
            };
        }
    }

    ShortcutMatchResult::NotMatched {
        reason: ShortcutNoMatchReason::NoMatch,
    }
}

fn find_binding_for_context<'a>(
    bindings: &'a [KeybindingEntry],
    context: ShortcutContext,
    canonical: &str,
) -> Option<&'a KeybindingEntry> {
    bindings.iter().find(|binding| {
        binding.context == context
            && parse_shortcut(&binding.shortcut)
                .is_some_and(|parsed| parsed.canonical == canonical)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::CommandId;
    use crate::shortcuts::default_keybindings;

    #[test]
    fn ctrl_backquote_matches_even_during_ime_composition() {
        let bindings = default_keybindings();
        let contexts: HashSet<_> = [ShortcutContext::Global, ShortcutContext::Terminal]
            .into_iter()
            .collect();
        let ev = KeyEventLike {
            code: "Backquote".to_string(),
            ctrl_key: true,
            is_composing: true,
            ..Default::default()
        };
        match resolve_keybinding(&ev, &contexts, &bindings) {
            ShortcutMatchResult::Matched { binding, .. } => {
                assert_eq!(binding.command_id, CommandId::PaneToggleMode);
            }
            other => panic!("expected match, got {other:?}"),
        }
    }

    #[test]
    fn hangul_key_and_terminal_ctrl_c_are_protected() {
        let bindings = default_keybindings();
        let contexts: HashSet<_> = [ShortcutContext::Global, ShortcutContext::Terminal]
            .into_iter()
            .collect();

        let lang1 = KeyEventLike {
            code: "Lang1".to_string(),
            ..Default::default()
        };
        assert_eq!(
            resolve_keybinding(&lang1, &contexts, &bindings),
            ShortcutMatchResult::NotMatched {
                reason: ShortcutNoMatchReason::ImeProtected
            }
        );

        let ctrl_c = KeyEventLike {
            code: "KeyC".to_string(),
            ctrl_key: true,
            ..Default::default()
        };
        assert_eq!(
            resolve_keybinding(&ctrl_c, &contexts, &bindings),
            ShortcutMatchResult::NotMatched {
                reason: ShortcutNoMatchReason::TerminalPassthrough
            }
        );
    }

    #[test]
    fn modal_blocks_global_shortcuts_and_handles_escape() {
        let bindings = default_keybindings();
        let contexts: HashSet<_> = [ShortcutContext::Modal, ShortcutContext::Global]
            .into_iter()
            .collect();

        let esc = KeyEventLike {
            code: "Escape".to_string(),
            ..Default::default()
        };
        match resolve_keybinding(&esc, &contexts, &bindings) {
            ShortcutMatchResult::Matched { binding, .. } => {
                assert_eq!(binding.command_id, CommandId::ModalClose);
            }
            other => panic!("expected modal close, got {other:?}"),
        }

        let toggle = KeyEventLike {
            code: "Backquote".to_string(),
            ctrl_key: true,
            ..Default::default()
        };
        assert_eq!(
            resolve_keybinding(&toggle, &contexts, &bindings),
            ShortcutMatchResult::NotMatched {
                reason: ShortcutNoMatchReason::NoMatch
            }
        );
    }
}
