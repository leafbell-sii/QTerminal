import { describe, expect, it } from 'vitest';
import { createLayoutFromTemplate, type PaneId, type PaneState, type PaneTab } from '@/domain/layout';
import { decodeBase64ToBytes } from '@/shared/utils/base64';
import { resolveBroadcastTargets, WebglBudgetManager } from './index';

function makeTab(id: string, overrides: Partial<PaneTab> = {}): PaneTab {
  return {
    id,
    activeView: 'explorer',
    path: 'C:\\',
    history: ['C:\\'],
    historyIndex: 0,
    terminalSessionId: null,
    shellProfileId: 'auto:pwsh',
    elevated: false,
    syncLocked: false,
    keepAliveOnSwitch: true,
    pendingSyncPath: null,
    ...overrides,
  };
}

describe('domain/terminal/broadcast', () => {
  it('only targets visible active terminal tabs and excludes hidden/inactive/excluded/exited ones', () => {
    const root = createLayoutFromTemplate('quad_2x2');
    const panes: Record<PaneId, PaneState> = {
      // Visible terminal -> INCLUDED
      'pane-1': {
        id: 'pane-1',
        activeTabId: 't1',
        tabs: [
          makeTab('t1', { activeView: 'terminal', terminalSessionId: 'pty-1' }),
          makeTab('t1-bg', { activeView: 'terminal', terminalSessionId: 'pty-bg' }),
        ],
      },
      // Explorer mode with keepAlive hidden terminal -> MUST NOT INCLUDE
      'pane-2': {
        id: 'pane-2',
        activeTabId: 't2',
        tabs: [makeTab('t2', { activeView: 'explorer', terminalSessionId: 'pty-2' })],
      },
      // Visible terminal but user excluded -> MUST NOT INCLUDE
      'pane-3': {
        id: 'pane-3',
        activeTabId: 't3',
        tabs: [makeTab('t3', { activeView: 'terminal', terminalSessionId: 'pty-3' })],
      },
      // Visible terminal with exited session -> MUST NOT INCLUDE
      'pane-4': {
        id: 'pane-4',
        activeTabId: 't4',
        tabs: [makeTab('t4', { activeView: 'terminal', terminalSessionId: 'pty-4' })],
      },
    };

    const targets = resolveBroadcastTargets(
      root,
      panes,
      null,
      { 'pane-3': true },
      new Set(['pty-4']),
    );

    expect(targets).toEqual([{ paneId: 'pane-1', sessionId: 'pty-1' }]);
  });

  it('restricts broadcast targets to the zoomed pane when zoom is active', () => {
    const root = createLayoutFromTemplate('quad_2x2');
    const panes: Record<PaneId, PaneState> = {
      'pane-1': {
        id: 'pane-1',
        activeTabId: 't1',
        tabs: [makeTab('t1', { activeView: 'terminal', terminalSessionId: 'pty-1' })],
      },
      'pane-2': {
        id: 'pane-2',
        activeTabId: 't2',
        tabs: [makeTab('t2', { activeView: 'terminal', terminalSessionId: 'pty-2' })],
      },
      'pane-3': {
        id: 'pane-3',
        activeTabId: 't3',
        tabs: [makeTab('t3', { activeView: 'terminal', terminalSessionId: 'pty-3' })],
      },
      'pane-4': {
        id: 'pane-4',
        activeTabId: 't4',
        tabs: [makeTab('t4', { activeView: 'terminal', terminalSessionId: 'pty-4' })],
      },
    };

    const targets = resolveBroadcastTargets(root, panes, 'pane-2', {});
    expect(targets).toEqual([{ paneId: 'pane-2', sessionId: 'pty-2' }]);
  });
});

describe('domain/terminal/webglBudget', () => {
  it('enforces a strict 4-context budget and frees slots immediately on release', () => {
    const budget = new WebglBudgetManager(4);

    expect(budget.acquire('pty-1')).toBe(true);
    expect(budget.acquire('pty-2')).toBe(true);
    expect(budget.acquire('pty-3')).toBe(true);
    expect(budget.acquire('pty-4')).toBe(true);
    // Re-acquiring an existing session is idempotent
    expect(budget.acquire('pty-1')).toBe(true);
    expect(budget.activeCount()).toBe(4);

    // 5th concurrent context is denied
    expect(budget.acquire('pty-5')).toBe(false);

    // Hiding pty-2 releases its WebGL context immediately
    expect(budget.release('pty-2')).toBe(true);
    expect(budget.activeCount()).toBe(3);

    // Now pty-5 can acquire a context
    expect(budget.acquire('pty-5')).toBe(true);
    expect(budget.activeCount()).toBe(4);
  });
});

describe('shared/utils/base64', () => {
  it('decodes UTF-8 Korean text bytes accurately', () => {
    // "안녕" in UTF-8 -> 7JWI64WV
    const bytes = decodeBase64ToBytes('7JWI64WV');
    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toBe('안녕');
  });
});
