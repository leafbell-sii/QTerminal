import type { BackgroundTerminalDto } from '@/contracts/generated';
import type { PaneId, PaneState, TabId } from '@/domain/layout';

export interface SessionTabBinding {
  paneId: PaneId;
  tabId: TabId;
  sessionId: string;
  cwd: string;
}

export interface ReconcileSessionsResult {
  bindings: SessionTabBinding[];
  detachedSessionIds: string[];
}

/**
 * Matches live/buffered sessions returned by `qterminal-pty-daemon` to restored
 * workspace tabs by `(paneId, tabId)`. Sessions without a matching tab remain
 * detached so the user can inspect, re-attach, or terminate them from the tracker.
 */
export function reconcilePersistedSessions(
  panes: Record<PaneId, PaneState>,
  sessions: readonly BackgroundTerminalDto[],
): ReconcileSessionsResult {
  const bindings: SessionTabBinding[] = [];
  const detachedSessionIds: string[] = [];
  const claimedTabs = new Set<string>();

  for (const session of sessions) {
    const paneId = session.paneId;
    const tabId = session.tabId;
    const tabKey = paneId && tabId ? `${paneId}::${tabId}` : null;

    const matchingTab =
      paneId && tabId ? panes[paneId]?.tabs.find((t) => t.id === tabId) : undefined;

    if (matchingTab && tabKey && !claimedTabs.has(tabKey)) {
      claimedTabs.add(tabKey);
      bindings.push({
        paneId: paneId!,
        tabId: tabId!,
        sessionId: session.sessionId,
        cwd: session.cwd,
      });
    } else {
      detachedSessionIds.push(session.sessionId);
    }
  }

  return { bindings, detachedSessionIds };
}

export function findTabForSession(
  panes: Record<PaneId, PaneState>,
  sessionId: string,
): { paneId: PaneId; tabId: TabId } | null {
  for (const [paneId, pane] of Object.entries(panes)) {
    const tab = pane.tabs.find((t) => t.terminalSessionId === sessionId);
    if (tab) {
      return { paneId, tabId: tab.id };
    }
  }
  return null;
}
