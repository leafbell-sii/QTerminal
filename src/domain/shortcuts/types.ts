import type { CommandId, CommandPayloadMap } from '@/domain/commands';

export type ShortcutContext = 'modal' | 'global' | 'explorer' | 'terminal' | 'input';

export interface NormalizedShortcut {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  /** Physical KeyboardEvent.code (e.g. 'Backquote', 'Digit1', 'KeyL', 'ArrowUp'). */
  code: string;
  /** Canonical string representation (e.g. 'Control+Alt+Digit1'). */
  canonical: string;
}

export interface KeyEventLike {
  code: string;
  key?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export interface KeybindingEntry<K extends CommandId = CommandId> {
  id: string;
  shortcut: string;
  context: ShortcutContext;
  commandId: K;
  payload?: CommandPayloadMap[K];
}

export type ShortcutMatchResult =
  | { matched: false; reason: 'ime_protected' | 'modifier_only' | 'terminal_passthrough' | 'no_match' }
  | { matched: true; binding: KeybindingEntry; normalized: NormalizedShortcut };

export type ShortcutConflictKind = 'duplicate_in_context' | 'shadows_terminal_signal';

export interface ShortcutConflict {
  kind: ShortcutConflictKind;
  canonicalShortcut: string;
  context: ShortcutContext;
  bindingIds: string[];
}
