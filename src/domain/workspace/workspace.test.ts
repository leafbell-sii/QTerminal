import { describe, expect, it } from 'vitest';
import type { BackgroundTerminalDto } from '@/contracts/generated';
import { createLayoutFromTemplate } from '@/domain/layout';
import {
  collectWorkspaceRunningSessions,
  deriveNextWorkspaceName,
  findTabAcrossWorkspaces,
  reconcilePersistedSessionsAcrossWorkspaces,
  reorderWorkspaces,
  resolveNextActiveWorkspaceId,
  type WorkspaceSession,
} from './index';

function makeWorkspace(id: string, name: string, tabId: string, sessionId: string | null = null): WorkspaceSession {
  return {
    id,
    name,
    root: createLayoutFromTemplate('single'),
    activeTemplate: 'single',
    panes: {
      'pane-1': {
        id: 'pane-1',
        activeTabId: tabId,
        tabs: [
          {
            id: tabId,
            activeView: sessionId ? 'terminal' : 'explorer',
            path: 'C:\\',
            history: ['C:\\'],
            historyIndex: 0,
            terminalSessionId: sessionId,
            shellProfileId: 'auto:pwsh',
            elevated: false,
            syncLocked: false,
            keepAliveOnSwitch: true,
            pendingSyncPath: null,
          },
        ],
      },
    },
    focusedPaneId: 'pane-1',
    zoomedPaneId: null,
    broadcastEnabled: false,
    broadcastExcludedPaneIds: {},
    activePresetId: null,
  };
}

describe('domain/workspace operations', () => {
  it('reorders workspaces immutably and guards out-of-bounds indices', () => {
    const list = [
      makeWorkspace('ws-1', '세션 1', 'ws-1::pane-1-tab-1'),
      makeWorkspace('ws-2', '세션 2', 'ws-2::pane-1-tab-1'),
      makeWorkspace('ws-3', '세션 3', 'ws-3::pane-1-tab-1'),
    ];
    const moved = reorderWorkspaces(list, 0, 2);
    expect(moved.map((w) => w.id)).toEqual(['ws-2', 'ws-3', 'ws-1']);
    expect(reorderWorkspaces(list, -1, 1).map((w) => w.id)).toEqual(['ws-1', 'ws-2', 'ws-3']);
  });

  it('derives next non-colliding workspace name', () => {
    const list = [
      makeWorkspace('ws-1', '세션 1', 't1'),
      makeWorkspace('ws-2', '세션 3', 't2'),
    ];
    expect(deriveNextWorkspaceName(list, '세션')).toBe('세션 4');
  });

  it('finds terminal session bindings and reconciles across multiple workspaces', () => {
    const ws1 = makeWorkspace('ws-1', '세션 1', 'ws-1::pane-1-tab-1', 'sess-1');
    const ws2 = makeWorkspace('ws-2', '세션 2', 'ws-2::pane-1-tab-1', null);

    expect(findTabAcrossWorkspaces([ws1, ws2], 'sess-1')).toEqual({
      workspaceId: 'ws-1',
      paneId: 'pane-1',
      tabId: 'ws-1::pane-1-tab-1',
    });

    const backendSessions: BackgroundTerminalDto[] = [
      {
        sessionId: 'sess-2',
        pid: 1234,
        shellProfileId: 'auto:pwsh',
        shellKind: 'pwsh',
        cwd: 'D:\\Repo',
        initialCwd: 'D:\\Repo',
        elevated: false,
        status: 'running',
        promptState: 'idle',
        createdAtMs: 1000,
        paneId: 'pane-1',
        tabId: 'ws-2::pane-1-tab-1',
        attached: false,
        persistent: true,
      },
      {
        sessionId: 'sess-orphan',
        pid: 5678,
        shellProfileId: 'auto:pwsh',
        shellKind: 'pwsh',
        cwd: 'C:\\',
        initialCwd: 'C:\\',
        elevated: false,
        status: 'running',
        promptState: 'idle',
        createdAtMs: 2000,
        paneId: 'pane-1',
        tabId: 'missing-tab',
        attached: false,
        persistent: true,
      },
    ];

    const reconciled = reconcilePersistedSessionsAcrossWorkspaces([ws1, ws2], backendSessions);
    expect(reconciled.bindings).toEqual([
      {
        workspaceId: 'ws-2',
        paneId: 'pane-1',
        tabId: 'ws-2::pane-1-tab-1',
        sessionId: 'sess-2',
        cwd: 'D:\\Repo',
      },
    ]);
    expect(reconciled.detachedSessionIds).toEqual(['sess-orphan']);
  });

  it('collects running and elevated sessions for workspace close confirmation', () => {
    const ws = makeWorkspace('ws-1', '세션 1', 't1', 'sess-1');
    const summary = collectWorkspaceRunningSessions(ws, {
      'sess-1': { status: 'running', elevated: true },
    });
    expect(summary.runningSessionIds).toEqual(['sess-1']);
    expect(summary.elevatedSessionIds).toEqual(['sess-1']);
    expect(resolveNextActiveWorkspaceId([ws], 'ws-1')).toBeNull();
  });
});
