use std::collections::BTreeMap;

use super::parser::{is_terminal_reserved_signal, parse_shortcut};
use super::types::{KeybindingEntry, ShortcutConflict, ShortcutConflictKind, ShortcutContext};

pub fn detect_shortcut_conflicts(bindings: &[KeybindingEntry]) -> Vec<ShortcutConflict> {
    let mut conflicts = Vec::new();
    let mut grouped: BTreeMap<(ShortcutContext, String), Vec<String>> = BTreeMap::new();

    for binding in bindings {
        let Some(parsed) = parse_shortcut(&binding.shortcut) else {
            continue;
        };

        grouped
            .entry((binding.context, parsed.canonical.clone()))
            .or_default()
            .push(binding.id.clone());

        if matches!(
            binding.context,
            ShortcutContext::Global | ShortcutContext::Terminal
        ) && is_terminal_reserved_signal(&parsed.canonical)
        {
            conflicts.push(ShortcutConflict {
                kind: ShortcutConflictKind::ShadowsTerminalSignal,
                canonical_shortcut: parsed.canonical,
                context: binding.context,
                binding_ids: vec![binding.id.clone()],
            });
        }
    }

    for ((context, canonical), ids) in grouped {
        if ids.len() > 1 {
            conflicts.push(ShortcutConflict {
                kind: ShortcutConflictKind::DuplicateInContext,
                canonical_shortcut: canonical,
                context,
                binding_ids: ids,
            });
        }
    }

    conflicts
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shortcuts::default_keybindings;

    #[test]
    fn default_keybindings_have_zero_conflicts() {
        let conflicts = detect_shortcut_conflicts(&default_keybindings());
        assert!(conflicts.is_empty(), "unexpected conflicts: {conflicts:?}");
    }
}
