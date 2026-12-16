import type {
  PromptState,
  ShellProfile,
  TerminalNotificationEvent,
  TerminalSessionStatus,
} from '@/contracts/generated';
import { collectPaneIds, type PaneId, type TabId } from '@/domain/layout';
import type { WorkspaceId, WorkspaceSession } from '@/domain/workspace';
import { extractLeafFolderName } from './notifications';

export type TerminalVisualState =
  | 'executing'
  | 'attention'
  | 'idle'
  | 'exited_ok'
  | 'exited_error';

export interface SessionMetaLike {
  sessionId: string;
  pid: number;
  shellProfileId: string;
  elevated: boolean;
  status: TerminalSessionStatus;
  exitCode: number | null;
  promptState: PromptState;
  cwd: string;
  initialCwd: string;
  createdAtMs: number;
  title?: string | null;
  persistent?: boolean;
}

export interface SessionTreeTerminalNode {
  sessionId: string;
  pid: number | null;
  shellProfileId: string;
  shellName: string;
  displayTitle: string;
  cwd: string;
  leafDir: string;
  visualState: TerminalVisualState;
  status: TerminalSessionStatus;
  exitCode: number | null;
  elevated: boolean;
  persistent: boolean;
  preventSleep: boolean;
  hasUnreadNotification: boolean;
  isHiddenInExplorer: boolean;
  isActiveTab: boolean;
  isFocusedTerminal: boolean;
  workspaceId: WorkspaceId | null;
  paneId: PaneId | null;
  tabId: TabId | null;
}

export interface SessionTreePaneNode {
  paneId: PaneId;
  paneIndex: number;
  terminals: SessionTreeTerminalNode[];
}

export interface SessionTreeWorkspaceNode {
  workspaceId: WorkspaceId;
  name: string;
  isActiveWorkspace: boolean;
  panes: SessionTreePaneNode[];
  totalTerminals: number;
  runningCount: number;
  executingCount: number;
  attentionCount: number;
}

export interface WorkspaceTerminalTree {
  workspaces: SessionTreeWorkspaceNode[];
  detached: SessionTreeTerminalNode[];
  counts: Record<TerminalVisualState, number>;
  totalCount: number;
}

export function resolveTerminalVisualState(params: {
  status: TerminalSessionStatus;
  exitCode: number | null;
  promptState: PromptState;
  hasUnreadNotification: boolean;
}): TerminalVisualState {
  if (params.status === 'exited') {
    return params.exitCode !== null && params.exitCode !== 0 ? 'exited_error' : 'exited_ok';
  }
  if (params.hasUnreadNotification) {
    return 'attention';
  }
  if (params.promptState === 'executing') {
    return 'executing';
  }
  return 'idle';
}

function resolveShellDisplayName(
  profileId: string,
  profiles: readonly ShellProfile[],
): string {
  const matched = profiles.find((p) => p.id === profileId || p.id === `auto:${profileId}`);
  return matched?.name ?? profileId;
}

export interface BuildWorkspaceTerminalTreeParams {
  workspaces: readonly WorkspaceSession[];
  activeWorkspaceId: WorkspaceId;
  focusedPaneId: PaneId;
  sessions: Readonly<Record<string, SessionMetaLike>>;
  unreadNotifications: Readonly<Record<string, TerminalNotificationEvent>>;
  preventSleepSessionIds: readonly string[];
  profiles: readonly ShellProfile[];
}

export function buildWorkspaceTerminalTree(
  params: BuildWorkspaceTerminalTreeParams,
): WorkspaceTerminalTree {
  const {
    workspaces,
    activeWorkspaceId,
    focusedPaneId,
    sessions,
    unreadNotifications,
    preventSleepSessionIds,
    profiles,
  } = params;

  const awakeSet = new Set(preventSleepSessionIds);
  const boundSessionIds = new Set<string>();
  const counts: Record<TerminalVisualState, number> = {
    executing: 0,
    attention: 0,
    idle: 0,
    exited_ok: 0,
    exited_error: 0,
  };

  const workspaceNodes: SessionTreeWorkspaceNode[] = workspaces.map((ws) => {
    const isActiveWorkspace = ws.id === activeWorkspaceId;
    const orderedPaneIds = collectPaneIds(ws.root);
    const panes: SessionTreePaneNode[] = [];
    let totalTerminals = 0;
    let runningCount = 0;
    let executingCount = 0;
    let attentionCount = 0;

    orderedPaneIds.forEach((paneId, idx) => {
      const pane = ws.panes[paneId];
      if (!pane) return;

      const terminals: SessionTreeTerminalNode[] = [];
      for (const tab of pane.tabs) {
        const sid = tab.terminalSessionId;
        if (!sid) continue;
        boundSessionIds.add(sid);

        const meta = sessions[sid];
        const status: TerminalSessionStatus = meta?.status ?? 'running';
        const exitCode = meta?.exitCode ?? null;
        const promptState: PromptState = meta?.promptState ?? 'idle';
        const hasUnreadNotification = Boolean(unreadNotifications[sid]);
        const visualState = resolveTerminalVisualState({
          status,
          exitCode,
          promptState,
          hasUnreadNotification,
        });
        const cwd = meta?.cwd || meta?.initialCwd || tab.path;
        const shellProfileId = meta?.shellProfileId ?? tab.shellProfileId;
        const isActiveTab = pane.activeTabId === tab.id;
        const isFocusedTerminal =
          isActiveWorkspace &&
          focusedPaneId === paneId &&
          pane.kind !== 'session_list' &&
          isActiveTab &&
          tab.activeView === 'terminal';

        counts[visualState] += 1;
        totalTerminals += 1;
        if (status === 'running') runningCount += 1;
        if (visualState === 'executing') executingCount += 1;
        if (visualState === 'attention') attentionCount += 1;

        const shellName = resolveShellDisplayName(shellProfileId, profiles);
        const displayTitle =
          tab.customTitle?.trim() || meta?.title?.trim() || 'Terminal';
        terminals.push({
          sessionId: sid,
          pid: meta?.pid ?? null,
          shellProfileId,
          shellName,
          displayTitle,
          cwd,
          leafDir: extractLeafFolderName(cwd || tab.path || 'Terminal'),
          visualState,
          status,
          exitCode,
          elevated: meta?.elevated ?? tab.elevated,
          persistent: meta?.persistent ?? !(meta?.elevated ?? tab.elevated),
          preventSleep: awakeSet.has(sid),
          hasUnreadNotification,
          isHiddenInExplorer: tab.activeView !== 'terminal' || pane.kind === 'session_list',
          isActiveTab,
          isFocusedTerminal,
          workspaceId: ws.id,
          paneId,
          tabId: tab.id,
        });
      }

      if (terminals.length > 0) {
        panes.push({
          paneId,
          paneIndex: idx + 1,
          terminals,
        });
      }
    });

    return {
      workspaceId: ws.id,
      name: ws.name,
      isActiveWorkspace,
      panes,
      totalTerminals,
      runningCount,
      executingCount,
      attentionCount,
    };
  });

  const detached: SessionTreeTerminalNode[] = Object.values(sessions)
    .filter((s) => !boundSessionIds.has(s.sessionId))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'running' ? -1 : 1;
      return b.createdAtMs - a.createdAtMs;
    })
    .map((meta) => {
      const hasUnreadNotification = Boolean(unreadNotifications[meta.sessionId]);
      const visualState = resolveTerminalVisualState({
        status: meta.status,
        exitCode: meta.exitCode,
        promptState: meta.promptState,
        hasUnreadNotification,
      });
      counts[visualState] += 1;
      const cwd = meta.cwd || meta.initialCwd || '';
      const shellName = resolveShellDisplayName(meta.shellProfileId, profiles);
      return {
        sessionId: meta.sessionId,
        pid: meta.pid,
        shellProfileId: meta.shellProfileId,
        shellName,
        displayTitle: meta.title?.trim() || 'Terminal',
        cwd,
        leafDir: extractLeafFolderName(cwd || 'Terminal'),
        visualState,
        status: meta.status,
        exitCode: meta.exitCode,
        elevated: meta.elevated,
        persistent: meta.persistent ?? !meta.elevated,
        preventSleep: awakeSet.has(meta.sessionId),
        hasUnreadNotification,
        isHiddenInExplorer: true,
        isActiveTab: false,
        isFocusedTerminal: false,
        workspaceId: null,
        paneId: null,
        tabId: null,
      };
    });

  const totalCount =
    counts.executing +
    counts.attention +
    counts.idle +
    counts.exited_ok +
    counts.exited_error;

  return {
    workspaces: workspaceNodes,
    detached,
    counts,
    totalCount,
  };
}
