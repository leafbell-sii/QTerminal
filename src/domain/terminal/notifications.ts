import type {
  LocaleCode,
  TerminalNotificationEvent,
  TerminalSettings,
} from '@/contracts/generated';
import type { PaneId } from '@/domain/layout';
import type { WorkspaceSession } from '@/domain/workspace';

export interface SessionWorkspaceLocation {
  workspaceId: string;
  paneId: PaneId;
  tabId: string;
}

export function shouldEmitTerminalNotification(
  event: TerminalNotificationEvent,
  settings: Pick<
    TerminalSettings,
    'notifyOnCommandComplete' | 'notifyMinDurationSecs' | 'notifyOnBellAndOsc'
  >,
): boolean {
  if (event.kind === 'commandCompleted') {
    if (!settings.notifyOnCommandComplete) {
      return false;
    }
    const minMs = Math.max(0, settings.notifyMinDurationSecs) * 1000;
    return (event.durationMs ?? 0) >= minMs;
  }
  return settings.notifyOnBellAndOsc;
}

export function findWorkspaceLocationForSession(
  workspaces: readonly WorkspaceSession[],
  sessionId: string,
): SessionWorkspaceLocation | null {
  for (const ws of workspaces) {
    for (const [paneId, pane] of Object.entries(ws.panes)) {
      for (const tab of pane.tabs) {
        if (tab.terminalSessionId === sessionId) {
          return { workspaceId: ws.id, paneId, tabId: tab.id };
        }
      }
    }
  }
  return null;
}

export function isSessionCurrentlyVisibleAndFocused(params: {
  sessionId: string;
  windowFocused: boolean;
  activeWorkspaceId: string;
  focusedPaneId: PaneId;
  workspaces: readonly WorkspaceSession[];
}): boolean {
  if (!params.windowFocused) {
    return false;
  }
  const activeWs = params.workspaces.find((w) => w.id === params.activeWorkspaceId);
  if (!activeWs) {
    return false;
  }
  const focusedPane = activeWs.panes[params.focusedPaneId];
  if (!focusedPane || focusedPane.kind === 'session_list') {
    return false;
  }
  const activeTab =
    focusedPane.tabs.find((t) => t.id === focusedPane.activeTabId) ?? focusedPane.tabs[0];
  if (!activeTab) {
    return false;
  }
  return activeTab.activeView === 'terminal' && activeTab.terminalSessionId === params.sessionId;
}

export function formatNotificationDuration(durationMs: number, locale: LocaleCode): string {
  const totalSecs = Math.max(1, Math.round(durationMs / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  if (locale === 'ko') {
    if (mins > 0) {
      return secs > 0 ? `${mins}분 ${secs}초` : `${mins}분`;
    }
    return `${secs}초`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

export function extractLeafFolderName(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '');
  if (!cleaned) return path;
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

export function formatTerminalNotificationText(
  event: TerminalNotificationEvent,
  locale: LocaleCode,
): { title: string; body: string } {
  const folder = extractLeafFolderName(event.cwd || 'Terminal');
  if (event.kind === 'oscAlert') {
    const title =
      event.title?.trim() || (locale === 'ko' ? `터미널 알림 · ${folder}` : `Terminal Alert · ${folder}`);
    const body = event.body?.trim() || folder;
    return { title, body };
  }
  if (event.kind === 'bell') {
    return {
      title: locale === 'ko' ? `터미널 알림 (BEL) · ${folder}` : `Terminal Bell · ${folder}`,
      body: event.cwd || folder,
    };
  }
  const durationLabel = formatNotificationDuration(event.durationMs ?? 0, locale);
  const exitSuffix =
    event.exitCode !== undefined && event.exitCode !== null
      ? locale === 'ko'
        ? ` · 종료 코드 ${event.exitCode}`
        : ` · exit ${event.exitCode}`
      : '';
  return {
    title: locale === 'ko' ? `터미널 작업 완료 · ${folder}` : `Terminal Task Finished · ${folder}`,
    body: `${durationLabel}${exitSuffix}`,
  };
}
