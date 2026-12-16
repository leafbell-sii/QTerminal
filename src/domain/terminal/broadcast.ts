import {
  collectPaneIds,
  type LayoutNode,
  type PaneId,
  type PaneState,
} from '@/domain/layout';

export interface BroadcastTarget {
  paneId: PaneId;
  sessionId: string;
}

/**
 * Safety rule (Spec 03 §2.3):
 * Broadcast input is strictly restricted to currently VISIBLE panes whose active
 * tab is in `terminal` mode with a live PTY session, minus any pane explicitly
 * excluded by the user. Hidden explorer tabs and inactive background tabs are
 * NEVER included.
 */
export function resolveBroadcastTargets(
  root: LayoutNode,
  panes: Record<PaneId, PaneState>,
  zoomedPaneId: PaneId | null,
  excludedPaneIds: Readonly<Record<PaneId, boolean>>,
  exitedSessionIds: ReadonlySet<string> = new Set(),
): BroadcastTarget[] {
  const visiblePaneIds = zoomedPaneId ? [zoomedPaneId] : collectPaneIds(root);
  const targets: BroadcastTarget[] = [];

  for (const paneId of visiblePaneIds) {
    if (excludedPaneIds[paneId]) {
      continue;
    }
    const pane = panes[paneId];
    if (!pane || pane.kind === 'session_list') {
      continue;
    }
    const activeTab = pane.tabs.find((tab) => tab.id === pane.activeTabId) ?? pane.tabs[0];
    if (!activeTab || activeTab.activeView !== 'terminal') {
      continue;
    }
    const sessionId = activeTab.terminalSessionId;
    if (!sessionId || sessionId.startsWith('pending-') || exitedSessionIds.has(sessionId)) {
      continue;
    }
    targets.push({ paneId, sessionId });
  }

  return targets;
}
