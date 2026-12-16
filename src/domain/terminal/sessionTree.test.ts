import { describe, expect, it } from 'vitest';
import type { ShellProfile, TerminalNotificationEvent } from '@/contracts/generated';
import { createLayoutFromTemplate } from '@/domain/layout';
import type { WorkspaceSession } from '@/domain/workspace';
import {
  buildWorkspaceTerminalTree,
  resolveTerminalVisualState,
  type SessionMetaLike,
} from './sessionTree';

const PROFILES: ShellProfile[] = [
  {
    id: 'auto:pwsh',
    name: 'PowerShell 7',
    kind: 'pwsh',
    executable: 'pwsh.exe',
    args: [],
    env: {},
    defaultElevated: false,
    autoDiscovered: true,
  },
];

function makeMeta(overrides: Partial<SessionMetaLike> & { sessionId: string }): SessionMetaLike {
  return {
    pid: 1000,
    shellProfileId: 'auto:pwsh',
    elevated: false,
    status: 'running',
    exitCode: null,
    promptState: 'idle',
    cwd: 'C:\\Work\\app',
    initialCwd: 'C:\\Work\\app',
    createdAtMs: 1000,
    ...overrides,
  };
}

describe('domain/terminal/sessionTree', () => {
  it('resolves terminal visual states with strict priority', () => {
    expect(
      resolveTerminalVisualState({
        status: 'exited',
        exitCode: 1,
        promptState: 'executing',
        hasUnreadNotification: true,
      }),
    ).toBe('exited_error');

    expect(
      resolveTerminalVisualState({
        status: 'exited',
        exitCode: 0,
        promptState: 'idle',
        hasUnreadNotification: false,
      }),
    ).toBe('exited_ok');

    expect(
      resolveTerminalVisualState({
        status: 'running',
        exitCode: null,
        promptState: 'executing',
        hasUnreadNotification: true,
      }),
    ).toBe('attention');

    expect(
      resolveTerminalVisualState({
        status: 'running',
        exitCode: null,
        promptState: 'executing',
        hasUnreadNotification: false,
      }),
    ).toBe('executing');

    expect(
      resolveTerminalVisualState({
        status: 'running',
        exitCode: null,
        promptState: 'idle',
        hasUnreadNotification: false,
      }),
    ).toBe('idle');
  });

  it('builds a multi-workspace terminal tree including detached sessions and state counts', () => {
    const ws1: WorkspaceSession = {
      id: 'ws-1',
      name: '세션 1',
      root: createLayoutFromTemplate('dual_horizontal'),
      activeTemplate: 'dual_horizontal',
      focusedPaneId: 'pane-1',
      zoomedPaneId: null,
      broadcastEnabled: false,
      broadcastExcludedPaneIds: {},
      activePresetId: null,
      panes: {
        'pane-1': {
          id: 'pane-1',
          kind: 'normal',
          activeTabId: 't1',
          tabs: [
            {
              id: 't1',
              activeView: 'terminal',
              path: 'C:\\Work\\app',
              history: ['C:\\Work\\app'],
              historyIndex: 0,
              terminalSessionId: 's-exec',
              shellProfileId: 'auto:pwsh',
              elevated: false,
              syncLocked: false,
              keepAliveOnSwitch: true,
              pendingSyncPath: null,
            },
            {
              id: 't2',
              activeView: 'explorer',
              path: 'C:\\Work\\api',
              history: ['C:\\Work\\api'],
              historyIndex: 0,
              terminalSessionId: 's-attn',
              shellProfileId: 'auto:pwsh',
              elevated: true,
              syncLocked: false,
              keepAliveOnSwitch: true,
              pendingSyncPath: null,
            },
          ],
        },
        'pane-2': {
          id: 'pane-2',
          kind: 'session_list',
          activeTabId: 't3',
          tabs: [
            {
              id: 't3',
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
            },
          ],
        },
      },
    };

    const unread: Record<string, TerminalNotificationEvent> = {
      's-attn': {
        sessionId: 's-attn',
        shellKind: 'pwsh',
        cwd: 'C:\\Work\\api',
        kind: 'commandCompleted',
        timestampMs: 2000,
      },
    };

    const tree = buildWorkspaceTerminalTree({
      workspaces: [ws1],
      activeWorkspaceId: 'ws-1',
      focusedPaneId: 'pane-1',
      sessions: {
        's-exec': makeMeta({ sessionId: 's-exec', promptState: 'executing', cwd: 'C:\\Work\\app' }),
        's-attn': makeMeta({ sessionId: 's-attn', promptState: 'idle', elevated: true, cwd: 'C:\\Work\\api' }),
        's-detached': makeMeta({ sessionId: 's-detached', status: 'exited', exitCode: 2, cwd: 'C:\\Tmp' }),
      },
      unreadNotifications: unread,
      preventSleepSessionIds: ['s-exec'],
      profiles: PROFILES,
    });

    expect(tree.totalCount).toBe(3);
    expect(tree.counts.executing).toBe(1);
    expect(tree.counts.attention).toBe(1);
    expect(tree.counts.exited_error).toBe(1);
    expect(tree.workspaces).toHaveLength(1);
    expect(tree.workspaces[0]!.panes).toHaveLength(1);
    expect(tree.workspaces[0]!.panes[0]!.terminals[0]!.shellName).toBe('PowerShell 7');
    expect(tree.workspaces[0]!.panes[0]!.terminals[0]!.preventSleep).toBe(true);
    expect(tree.workspaces[0]!.panes[0]!.terminals[0]!.isFocusedTerminal).toBe(true);
    expect(tree.workspaces[0]!.panes[0]!.terminals[1]!.isHiddenInExplorer).toBe(true);
    expect(tree.detached).toHaveLength(1);
    expect(tree.detached[0]!.visualState).toBe('exited_error');
  });
});
