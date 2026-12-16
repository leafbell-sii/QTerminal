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
    shortcut: 'Alt+ArrowUp',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'up' },
  },
  {
    id: 'pane.focusDirection.down',
    shortcut: 'Alt+ArrowDown',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'down' },
  },
  {
    id: 'pane.focusDirection.left',
    shortcut: 'Alt+ArrowLeft',
    context: 'global',
    commandId: 'pane.focusDirection',
    payload: { direction: 'left' },
  },
  {
    id: 'pane.focusDirection.right',
    shortcut: 'Alt+ArrowRight',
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
    id: 'pane.split.horizontal',
    shortcut: 'Control+Alt+Backslash',
    context: 'global',
    commandId: 'pane.split',
    payload: { direction: 'horizontal' },
  },
  {
    id: 'pane.split.vertical',
    shortcut: 'Control+Alt+Minus',
    context: 'global',
    commandId: 'pane.split',
    payload: { direction: 'vertical' },
  },
  {
    id: 'pane.close',
    shortcut: 'Control+Alt+KeyX',
    context: 'global',
    commandId: 'pane.close',
    payload: {},
  },
  {
    id: 'tab.new',
    shortcut: 'Control+KeyT',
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
    id: 'workspace.new',
    shortcut: 'Control+Shift+KeyT',
    context: 'global',
    commandId: 'workspace.new',
    payload: {},
  },
  {
    id: 'workspace.close',
    shortcut: 'Control+Alt+KeyW',
    context: 'global',
    commandId: 'workspace.close',
    payload: {},
  },
  {
    id: 'workspace.cycle.prev',
    shortcut: 'Control+PageUp',
    context: 'global',
    commandId: 'workspace.cycle',
    payload: { direction: 'prev' },
  },
  {
    id: 'workspace.cycle.next',
    shortcut: 'Control+PageDown',
    context: 'global',
    commandId: 'workspace.cycle',
    payload: { direction: 'next' },
  },
  ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map(
    (index): KeybindingEntry => ({
      id: `workspace.focusIndex.${index}`,
      shortcut: `Alt+Digit${index}`,
      context: 'global',
      commandId: 'workspace.focusIndex',
      payload: { index },
    }),
  ),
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
    id: 'terminal.killActive',
    shortcut: 'Control+Shift+KeyK',
    context: 'global',
    commandId: 'terminal.killActive',
    payload: {},
  },
  {
    id: 'terminal.openBackgroundManager',
    shortcut: 'Control+Shift+KeyM',
    context: 'global',
    commandId: 'terminal.openBackgroundManager',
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

  // Explorer-specific context
  {
    id: 'explorer.openFilter',
    shortcut: 'Control+Alt+KeyF',
    context: 'explorer',
    commandId: 'explorer.openFilter',
    payload: {},
  },
];
