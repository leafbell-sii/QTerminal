import type { BackgroundTerminalDto } from '@/contracts/generated';
import type {
  ReconcileWorkspacesResult,
  WorkspaceId,
  WorkspaceRunningSummary,
  WorkspaceSession,
  WorkspaceSessionBinding,
  WorkspaceTabLocation,
} from './types';

export function reorderWorkspaces(
  workspaces: readonly WorkspaceSession[],
  fromIndex: number,
  toIndex: number,
): WorkspaceSession[] {
  if (
    fromIndex < 0 ||
    fromIndex >= workspaces.length ||
    toIndex < 0 ||
    toIndex >= workspaces.length ||
    fromIndex === toIndex
  ) {
    return [...workspaces];
  }
  const next = [...workspaces];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export function deriveNextWorkspaceName(
  workspaces: readonly WorkspaceSession[],
  prefix = '세션',
): string {
  const used = new Set(workspaces.map((w) => w.name.trim().toLowerCase()));
  let idx = workspaces.length + 1;
  while (used.has(`${prefix} ${idx}`.toLowerCase())) {
    idx += 1;
  }
  return `${prefix} ${idx}`;
}

export function findTabAcrossWorkspaces(
  workspaces: readonly WorkspaceSession[],
  sessionId: string,
): WorkspaceTabLocation | null {
  for (const ws of workspaces) {
    for (const [paneId, pane] of Object.entries(ws.panes)) {
      const tab = pane.tabs.find((t) => t.terminalSessionId === sessionId);
      if (tab) {
        return { workspaceId: ws.id, paneId, tabId: tab.id };
      }
    }
  }
  return null;
}

export function findTabByIdAcrossWorkspaces(
  workspaces: readonly WorkspaceSession[],
  tabId: string,
  preferredPaneId?: string | null,
): WorkspaceTabLocation | null {
  for (const ws of workspaces) {
    if (preferredPaneId) {
      const preferred = ws.panes[preferredPaneId];
      if (preferred?.tabs.some((t) => t.id === tabId)) {
        return { workspaceId: ws.id, paneId: preferredPaneId, tabId };
      }
    }
    for (const [paneId, pane] of Object.entries(ws.panes)) {
      if (pane.tabs.some((t) => t.id === tabId)) {
        return { workspaceId: ws.id, paneId, tabId };
      }
    }
  }
  return null;
}

export function collectWorkspaceSessionIds(workspace: WorkspaceSession): string[] {
  const ids: string[] = [];
  for (const pane of Object.values(workspace.panes)) {
    for (const tab of pane.tabs) {
      if (tab.terminalSessionId && !tab.terminalSessionId.startsWith('pending-')) {
        ids.push(tab.terminalSessionId);
      }
    }
  }
  return ids;
}

export function collectWorkspaceRunningSessions(
  workspace: WorkspaceSession,
  sessionsMap: Readonly<Record<string, { status: 'running' | 'exited'; elevated: boolean }>>,
): WorkspaceRunningSummary {
  const allSessionIds = collectWorkspaceSessionIds(workspace);
  const runningSessionIds: string[] = [];
  const elevatedSessionIds: string[] = [];

  for (const sessionId of allSessionIds) {
    const meta = sessionsMap[sessionId];
    if (meta && meta.status === 'running') {
      runningSessionIds.push(sessionId);
      if (meta.elevated) {
        elevatedSessionIds.push(sessionId);
      }
    }
  }

  return {
    runningSessionIds,
    elevatedSessionIds,
    allSessionIds,
  };
}

export function reconcilePersistedSessionsAcrossWorkspaces(
  workspaces: readonly WorkspaceSession[],
  sessions: readonly BackgroundTerminalDto[],
): ReconcileWorkspacesResult {
  const bindings: WorkspaceSessionBinding[] = [];
  const detachedSessionIds: string[] = [];
  const claimedTabs = new Set<string>();

  for (const session of sessions) {
    const paneId = session.paneId;
    const tabId = session.tabId;

    const match =
      tabId ? findTabByIdAcrossWorkspaces(workspaces, tabId, paneId) : null;
    const claimKey = match ? `${match.workspaceId}::${match.paneId}::${match.tabId}` : null;

    if (match && claimKey && !claimedTabs.has(claimKey)) {
      claimedTabs.add(claimKey);
      bindings.push({
        workspaceId: match.workspaceId,
        paneId: match.paneId,
        tabId: match.tabId,
        sessionId: session.sessionId,
        cwd: session.cwd,
      });
    } else {
      detachedSessionIds.push(session.sessionId);
    }
  }

  return { bindings, detachedSessionIds };
}

export function resolveNextActiveWorkspaceId(
  workspaces: readonly WorkspaceSession[],
  closingId: WorkspaceId,
): WorkspaceId | null {
  const idx = workspaces.findIndex((w) => w.id === closingId);
  if (idx === -1 || workspaces.length <= 1) return null;
  const remaining = workspaces.filter((w) => w.id !== closingId);
  const fallback = remaining[Math.min(idx, remaining.length - 1)] ?? remaining[0];
  return fallback?.id ?? null;
}
