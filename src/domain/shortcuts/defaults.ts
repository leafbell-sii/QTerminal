import type { KeybindingEntry } from './types';

/**
 * Confirmed default keybindings from docs/spec/04-ui-layouts-presets-shortcuts.md §4.2.
 * All bindings use physical KeyboardEvent.code for 100% IME-independent matching.
 */
export const DEFAULT_KEYBINDINGS: readonly KeybindingEntry[] = [
  // Modal context (highest priority)
  {
    id: 'modal.close',
    shortcut: 'Escape',
    context: 'modal',
    commandId: 'modal.close',
  },

  // Global context
  {
    id: 'pane.toggleMode',
    shortcut: 'Control+Backquote',
    context: 'global',
    commandId: 'pane.toggleMode',
    payload: {},
  },
  {
    id: 'pane.focusIndex.1',
    shortcut: 'Control+Alt+Digit1',
    context: 'global',
    commandId: 'pane.focusIndex',
    payload: { index: 1 },
  },
  {
    id: 'pane.focusIndex.2',
    shortcut: 'Control+Alt+Digit2',
    context: 'global',
    commandId: 'pane.focusIndex',
    payload: { index: 2 },
  },
  {
    id: 'pane.focusIndex.3',
    shortcut: 'Control+Alt+Digit3',
    context: 'global',
    commandId: 'pane.focusIndex',
    payload: { index: 3 },
  },
  {
    id: 'pane.focusIndex.4',
    shortcut: 'Control+Alt+Digit4',
    context: 'global',
    commandId: 'pane.focusIndex',
    payload: { index: 4 },
  },
  {
    id: 'pane.focusDirection.up',
    shortcut: 'Control+Alt+ArrowUp',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'up' },
  },
  {
    id: 'pane.focusDirection.down',
    shortcut: 'Control+Alt+ArrowDown',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'down' },
  },
  {
    id: 'pane.focusDirection.left',
    shortcut: 'Control+Alt+ArrowLeft',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'left' },
  },
  {
    id: 'pane.focusDirection.right',
    shortcut: 'Control+Alt+ArrowRight',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'right' },
  },
  {
    id: 'pane.toggleZoom',
    shortcut: 'Control+Shift+Enter',
    context: 'global',
    commandId: 'pane.toggleZoom',
    payload: {},
  },
  {
    id: 'tab.new',
    shortcut: 'Control+Shift+KeyT',
    context: 'global',
    commandId: 'tab.new',
    payload: {},
  },
  {
    id: 'tab.close',
    shortcut: 'Control+Shift+KeyW',
    context: 'global',
    commandId: 'tab.close',
    payload: {},
  },
  {
    id: 'tab.cycle.next',
    shortcut: 'Control+Tab',
    context: 'global',
    commandId: 'tab.cycle',
    payload: { direction: 'next' },
  },
  {
    id: 'tab.cycle.prev',
    shortcut: 'Control+Shift+Tab',
    context: 'global',
    commandId: 'tab.cycle',
    payload: { direction: 'prev' },
  },
  {
    id: 'sync.toggleLock',
    shortcut: 'Control+Shift+KeyL',
    context: 'global',
    commandId: 'sync.toggleLock',
    payload: {},
  },
  {
    id: 'terminal.toggleBroadcast',
    shortcut: 'Control+Shift+KeyB',
    context: 'global',
    commandId: 'terminal.toggleBroadcast',
  },
  {
    id: 'terminal.openShellMenu',
    shortcut: 'Control+Shift+KeyS',
    context: 'global',
    commandId: 'terminal.openShellMenu',
    payload: {},
  },
  {
    id: 'preset.openPalette',
    shortcut: 'Control+Shift+KeyP',
    context: 'global',
    commandId: 'preset.openPalette',
  },

  // Terminal-specific context
  {
    id: 'terminal.copy',
    shortcut: 'Control+Shift+KeyC',
    context: 'terminal',
    commandId: 'terminal.copy',
    payload: {},
  },
  {
    id: 'terminal.paste',
    shortcut: 'Control+Shift+KeyV',
    context: 'terminal',
    commandId: 'terminal.paste',
    payload: {},
  },
];
