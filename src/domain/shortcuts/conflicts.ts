import { isTerminalReservedSignal, parseShortcut } from './parser';
import type { KeybindingEntry, ShortcutConflict, ShortcutContext } from './types';

/**
 * Detects duplicate shortcuts within the same context and global bindings that would
 * shadow terminal shell control signals (e.g. Ctrl+C).
 */
export function detectShortcutConflicts(bindings: readonly KeybindingEntry[]): ShortcutConflict[] {
  const conflicts: ShortcutConflict[] = [];
  const grouped = new Map<string, { context: ShortcutContext; canonical: string; ids: string[] }>();

  for (const binding of bindings) {
    const parsed = parseShortcut(binding.shortcut);
    if (!parsed) {
      continue;
    }

    const key = `${binding.context}::${parsed.canonical}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.ids.push(binding.id);
    } else {
      grouped.set(key, {
        context: binding.context,
        canonical: parsed.canonical,
        ids: [binding.id],
      });
    }

    if (
      (binding.context === 'global' || binding.context === 'terminal') &&
      isTerminalReservedSignal(parsed.canonical)
    ) {
      conflicts.push({
        kind: 'shadows_terminal_signal',
        canonicalShortcut: parsed.canonical,
        context: binding.context,
        bindingIds: [binding.id],
      });
    }
  }

  for (const entry of grouped.values()) {
    if (entry.ids.length > 1) {
      conflicts.push({
        kind: 'duplicate_in_context',
        canonicalShortcut: entry.canonical,
        context: entry.context,
        bindingIds: entry.ids,
      });
    }
  }

  return conflicts;
}
