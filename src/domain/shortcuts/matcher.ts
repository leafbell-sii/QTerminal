import {
  isImeProtectedEvent,
  isModifierOnlyCode,
  isTerminalReservedSignal,
  normalizeKeyEvent,
  parseShortcut,
} from './parser';
import type {
  KeyEventLike,
  KeybindingEntry,
  ShortcutContext,
  ShortcutMatchResult,
} from './types';

const CONTEXT_PRIORITY: readonly ShortcutContext[] = [
  'modal',
  'global',
  'input',
  'terminal',
  'explorer',
];

/**
 * Resolves a keydown event against active contexts using strict priority:
 *   modal > global > (input | terminal | explorer)
 *
 * Guarantees:
 * - Korean IME composition and Lang1/Lang2 keys are never intercepted.
 * - When terminal context is active (and no modal is open), shell signals (Ctrl+C, Ctrl+D, etc.)
 *   always pass through to xterm.js/PTY.
 */
export function resolveKeybinding(
  event: KeyEventLike,
  activeContexts: ReadonlySet<ShortcutContext>,
  bindings: readonly KeybindingEntry[],
): ShortcutMatchResult {
  if (isImeProtectedEvent(event)) {
    return { matched: false, reason: 'ime_protected' };
  }

  if (isModifierOnlyCode(event.code)) {
    return { matched: false, reason: 'modifier_only' };
  }

  const normalized = normalizeKeyEvent(event);
  if (!normalized) {
    return { matched: false, reason: 'modifier_only' };
  }

  const modalOpen = activeContexts.has('modal');
  const terminalFocused = activeContexts.has('terminal');

  // If a modal is open, check modal bindings first (e.g., Escape).
  if (modalOpen) {
    const modalMatch = findBindingForContext(bindings, 'modal', normalized.canonical);
    if (modalMatch) {
      return { matched: true, binding: modalMatch, normalized };
    }
    // Block non-modal workspace bindings while a modal is active.
    return { matched: false, reason: 'no_match' };
  }

  // Guarantee shell control signals pass straight to PTY when terminal is focused.
  if (terminalFocused && isTerminalReservedSignal(normalized.canonical)) {
    return { matched: false, reason: 'terminal_passthrough' };
  }

  for (const context of CONTEXT_PRIORITY) {
    if (context === 'modal' || !activeContexts.has(context)) {
      continue;
    }
    const found = findBindingForContext(bindings, context, normalized.canonical);
    if (found) {
      return { matched: true, binding: found, normalized };
    }
  }

  return { matched: false, reason: 'no_match' };
}

function findBindingForContext(
  bindings: readonly KeybindingEntry[],
  context: ShortcutContext,
  canonical: string,
): KeybindingEntry | undefined {
  return bindings.find((binding) => {
    if (binding.context !== context) {
      return false;
    }
    const parsed = parseShortcut(binding.shortcut);
    return parsed?.canonical === canonical;
  });
}
