import { describe, expect, it } from 'vitest';
import { createLayoutFromTemplate } from '@/domain/layout';
import {
  applyKeybindingOverrides,
  DEFAULT_KEYBINDINGS,
  detectShortcutConflicts,
  recordShortcutFromKeyEvent,
} from '@/domain/shortcuts';
import {
  buildPresetFromWorkspace,
  collectPaneTemplateVars,
  collectStartupCommands,
  dtoToPanes,
  slugifyPresetId,
} from './snapshot';

describe('preset snapshot & template helpers', () => {
  it('round-trips workspace layout and collects template vars & startup commands', () => {
    const root = createLayoutFromTemplate('dual_horizontal');
    const panes = {
      'pane-1': {
        id: 'pane-1',
        activeTabId: 'tab-1',
        tabs: [
          {
            id: 'tab-1',
            activeView: 'explorer' as const,
            path: 'C:\\Workspace\\frontend',
            history: ['C:\\Workspace\\frontend'],
            historyIndex: 0,
            terminalSessionId: null,
            shellProfileId: 'auto:pwsh',
            elevated: false,
            syncLocked: false,
            keepAliveOnSwitch: true,
            pendingSyncPath: null,
            startupCommand: null,
            startupCommandWaitForPrompt: true,
          },
        ],
      },
      'pane-2': {
        id: 'pane-2',
        activeTabId: 'tab-2',
        tabs: [
          {
            id: 'tab-2',
            activeView: 'terminal' as const,
            path: 'C:\\Workspace\\backend',
            history: ['C:\\Workspace\\backend'],
            historyIndex: 0,
            terminalSessionId: 'sess-1',
            shellProfileId: 'auto:pwsh',
            elevated: false,
            syncLocked: false,
            keepAliveOnSwitch: true,
            pendingSyncPath: null,
            startupCommand: 'cargo watch',
            startupCommandWaitForPrompt: true,
          },
        ],
      },
    };

    const preset = buildPresetFromWorkspace({
      id: slugifyPresetId('Fullstack Dev!'),
      name: 'Fullstack Dev!',
      description: 'FE + BE',
      trustedStartupCommands: false,
      root,
      panes,
    });

    expect(preset.id).toBe('fullstack-dev');
    expect(collectStartupCommands(preset)).toEqual([
      { paneId: 'pane-2', tabId: 'tab-2', command: 'cargo watch' },
    ]);

    const restored = dtoToPanes(preset.panes, { runStartupCommands: true });
    expect(restored['pane-2']?.tabs[0]?.terminalSessionId).toBe('pending-tab-2');
    expect(restored['pane-2']?.tabs[0]?.startupCommand).toBe('cargo watch');
    expect(collectPaneTemplateVars(restored)).toEqual({
      'pane-1.path': 'C:\\Workspace\\frontend',
      'pane-2.path': 'C:\\Workspace\\backend',
    });
  });

  it('applies keybinding overrides and detects conflicts on remapped shell signals', () => {
    const overridden = applyKeybindingOverrides(DEFAULT_KEYBINDINGS, {
      'pane.toggleMode': 'Control+KeyC',
      'tab.new': 'Control+Shift+KeyW',
    });
    const conflicts = detectShortcutConflicts(overridden);
    expect(conflicts.some((c) => c.kind === 'shadows_terminal_signal')).toBe(true);
    expect(conflicts.some((c) => c.kind === 'duplicate_in_context')).toBe(true);

    expect(
      recordShortcutFromKeyEvent({
        code: 'KeyP',
        ctrlKey: true,
        altKey: false,
        shiftKey: true,
        metaKey: false,
      }),
    ).toBe('Control+Shift+KeyP');
    expect(
      recordShortcutFromKeyEvent({
        code: 'Lang1',
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      }),
    ).toBeNull();
  });
});
