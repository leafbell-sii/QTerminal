import type { KeybindingEntry } from './types';

/**
 * Merges user keybinding overrides (`keybindings.json`) onto the default bindings.
 * Keys in `overrides` match `KeybindingEntry.id` (e.g. "pane.toggleMode").
 */
export function applyKeybindingOverrides(
  defaults: readonly KeybindingEntry[],
  overrides: Record<string, string>,
): KeybindingEntry[] {
  return defaults.map((entry) => {
    const override = overrides[entry.id];
    if (override && override.trim().length > 0) {
      return { ...entry, shortcut: override.trim() };
    }
    return entry;
  });
}

/**
 * Formats a KeyboardEvent into a canonical ScanCode shortcut string
 * (e.g. "Control+Shift+KeyP") for the shortcut recorder UI.
 * Returns null for bare modifier keys or IME Hangul keys (Lang1/Lang2).
 */
export function recordShortcutFromKeyEvent(event: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
}): string | null {
  if (event.isComposing) return null;
  if (
    !event.code ||
    event.code === 'Lang1' ||
    event.code === 'Lang2' ||
    event.code.startsWith('Control') ||
    event.code.startsWith('Shift') ||
    event.code.startsWith('Alt') ||
    event.code.startsWith('Meta')
  ) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Control');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Meta');
  parts.push(event.code);
  return parts.join('+');
}
