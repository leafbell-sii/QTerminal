import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KEYBINDINGS,
  detectShortcutConflicts,
  parseShortcut,
  resolveKeybinding,
  type KeyEventLike,
  type KeybindingEntry,
  type ShortcutContext,
} from './index';

function keyEvent(overrides: Partial<KeyEventLike> & { code: string }): KeyEventLike {
  return {
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    isComposing: false,
    keyCode: 0,
    ...overrides,
  };
}

describe('domain/shortcuts parser & default bindings', () => {
  it('normalizes modifier aliases and ordering canonically', () => {
    const parsed = parseShortcut('shift+ctrl+KeyT');
    expect(parsed?.canonical).toBe('Control+Shift+KeyT');
    expect(parseShortcut('')).toBeNull();
    expect(parseShortcut('ControlLeft')).toBeNull();
  });

  it('ships default keybindings with zero conflicts', () => {
    expect(detectShortcutConflicts(DEFAULT_KEYBINDINGS)).toEqual([]);
  });
});

describe('domain/shortcuts Korean IME protection', () => {
  const explorerCtx = new Set<ShortcutContext>(['global', 'explorer']);

  it('passes through Lang1 (Hangul) and Lang2 (Hanja) keys untouched', () => {
    expect(
      resolveKeybinding(keyEvent({ code: 'Lang1' }), explorerCtx, DEFAULT_KEYBINDINGS),
    ).toEqual({ matched: false, reason: 'ime_protected' });

    expect(
      resolveKeybinding(keyEvent({ code: 'Lang2' }), explorerCtx, DEFAULT_KEYBINDINGS),
    ).toEqual({ matched: false, reason: 'ime_protected' });
  });

  it('passes through active IME composition (isComposing or keyCode === 229) without Ctrl/Alt', () => {
    expect(
      resolveKeybinding(
        keyEvent({ code: 'KeyA', isComposing: true }),
        explorerCtx,
        DEFAULT_KEYBINDINGS,
      ),
    ).toEqual({ matched: false, reason: 'ime_protected' });

    expect(
      resolveKeybinding(
        keyEvent({ code: 'KeyA', keyCode: 229 }),
        explorerCtx,
        DEFAULT_KEYBINDINGS,
      ),
    ).toEqual({ matched: false, reason: 'ime_protected' });
  });

  it('still matches Ctrl+Backquote regardless of Korean IME key label', () => {
    const result = resolveKeybinding(
      keyEvent({ code: 'Backquote', key: '₩', ctrlKey: true }),
      explorerCtx,
      DEFAULT_KEYBINDINGS,
    );
    expect(result.matched).toBe(true);
    if (result.matched) {
      expect(result.binding.commandId).toBe('pane.toggleMode');
    }
  });
});

describe('domain/shortcuts terminal pass-through & context priority', () => {
  const terminalCtx = new Set<ShortcutContext>(['global', 'terminal']);

  it('guarantees Ctrl+C, Ctrl+D, Ctrl+L, Ctrl+W, Ctrl+R, Esc, Tab, F1..F12 pass through in terminal', () => {
    const signals: KeyEventLike[] = [
      keyEvent({ code: 'KeyC', ctrlKey: true }),
      keyEvent({ code: 'KeyD', ctrlKey: true }),
      keyEvent({ code: 'KeyL', ctrlKey: true }),
      keyEvent({ code: 'KeyW', ctrlKey: true }),
      keyEvent({ code: 'KeyR', ctrlKey: true }),
      keyEvent({ code: 'KeyZ', ctrlKey: true }),
      keyEvent({ code: 'Tab' }),
      keyEvent({ code: 'Escape' }),
      keyEvent({ code: 'F5' }),
    ];

    for (const evt of signals) {
      const res = resolveKeybinding(evt, terminalCtx, DEFAULT_KEYBINDINGS);
      expect(res).toEqual({ matched: false, reason: 'terminal_passthrough' });
    }
  });

  it('matches all core global shortcuts even while terminal is focused', () => {
    const cases: Array<{ event: KeyEventLike; expectedCommand: string; expectedPayload?: unknown }> =
      [
        {
          event: keyEvent({ code: 'Backquote', ctrlKey: true }),
          expectedCommand: 'pane.toggleMode',
        },
        {
          event: keyEvent({ code: 'Digit1', ctrlKey: true, altKey: true }),
          expectedCommand: 'pane.focusIndex',
          expectedPayload: { index: 1 },
        },
        {
          event: keyEvent({ code: 'Digit4', ctrlKey: true, altKey: true }),
          expectedCommand: 'pane.focusIndex',
          expectedPayload: { index: 4 },
        },
        {
          event: keyEvent({ code: 'ArrowRight', altKey: true }),
          expectedCommand: 'pane.focusDirection',
          expectedPayload: { direction: 'right' },
        },
        {
          event: keyEvent({ code: 'Enter', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'pane.toggleZoom',
        },
        {
          event: keyEvent({ code: 'KeyT', ctrlKey: true }),
          expectedCommand: 'tab.new',
        },
        {
          event: keyEvent({ code: 'KeyW', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'tab.close',
        },
        {
          event: keyEvent({ code: 'KeyT', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'workspace.new',
        },
        {
          event: keyEvent({ code: 'KeyW', ctrlKey: true, altKey: true }),
          expectedCommand: 'workspace.close',
        },
        {
          event: keyEvent({ code: 'PageDown', ctrlKey: true }),
          expectedCommand: 'workspace.cycle',
          expectedPayload: { direction: 'next' },
        },
        {
          event: keyEvent({ code: 'Digit2', altKey: true }),
          expectedCommand: 'workspace.focusIndex',
          expectedPayload: { index: 2 },
        },
        {
          event: keyEvent({ code: 'Tab', ctrlKey: true }),
          expectedCommand: 'tab.cycle',
          expectedPayload: { direction: 'next' },
        },
        {
          event: keyEvent({ code: 'Tab', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'tab.cycle',
          expectedPayload: { direction: 'prev' },
        },
        {
          event: keyEvent({ code: 'KeyL', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'sync.toggleLock',
        },
        {
          event: keyEvent({ code: 'KeyB', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'terminal.toggleBroadcast',
        },
        {
          event: keyEvent({ code: 'KeyS', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'terminal.openShellMenu',
        },
        {
          event: keyEvent({ code: 'KeyP', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'preset.openPalette',
        },
        {
          event: keyEvent({ code: 'KeyC', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'terminal.copy',
        },
        {
          event: keyEvent({ code: 'KeyV', ctrlKey: true, shiftKey: true }),
          expectedCommand: 'terminal.paste',
        },
      ];

    for (const testCase of cases) {
      const result = resolveKeybinding(testCase.event, terminalCtx, DEFAULT_KEYBINDINGS);
      expect(result.matched).toBe(true);
      if (result.matched) {
        expect(result.binding.commandId).toBe(testCase.expectedCommand);
        if (testCase.expectedPayload !== undefined) {
          expect(result.binding.payload).toEqual(testCase.expectedPayload);
        }
      }
    }
  });

  it('gives modal context top priority and blocks underlying workspace shortcuts', () => {
    const modalCtx = new Set<ShortcutContext>(['modal', 'global', 'terminal']);

    const esc = resolveKeybinding(keyEvent({ code: 'Escape' }), modalCtx, DEFAULT_KEYBINDINGS);
    expect(esc.matched).toBe(true);
    if (esc.matched) {
      expect(esc.binding.commandId).toBe('modal.close');
    }

    const underlying = resolveKeybinding(
      keyEvent({ code: 'Backquote', ctrlKey: true }),
      modalCtx,
      DEFAULT_KEYBINDINGS,
    );
    expect(underlying).toEqual({ matched: false, reason: 'no_match' });
  });
});

describe('domain/shortcuts conflict detection', () => {
  it('flags duplicate shortcuts in the same context and global bindings shadowing Ctrl+C', () => {
    const custom: KeybindingEntry[] = [
      {
        id: 'a',
        shortcut: 'Control+Shift+KeyK',
        context: 'global',
        commandId: 'pane.toggleZoom',
        payload: {},
      },
      {
        id: 'b',
        shortcut: 'Shift+Ctrl+KeyK',
        context: 'global',
        commandId: 'tab.new',
        payload: {},
      },
      {
        id: 'bad-ctrl-c',
        shortcut: 'Control+KeyC',
        context: 'global',
        commandId: 'terminal.copy',
        payload: {},
      },
    ];

    const conflicts = detectShortcutConflicts(custom);
    expect(conflicts).toEqual(
      expect.arrayContaining([
        {
          kind: 'duplicate_in_context',
          canonicalShortcut: 'Control+Shift+KeyK',
          context: 'global',
          bindingIds: ['a', 'b'],
        },
        {
          kind: 'shadows_terminal_signal',
          canonicalShortcut: 'Control+KeyC',
          context: 'global',
          bindingIds: ['bad-ctrl-c'],
        },
      ]),
    );
  });
});
