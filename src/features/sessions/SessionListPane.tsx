import { useMemo, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import { collectPaneIds, type PaneId } from '@/domain/layout';
import {
  buildWorkspaceTerminalTree,
  type SessionTreeTerminalNode,
  type TerminalVisualState,
} from '@/domain/terminal';
import { findTabAcrossWorkspaces } from '@/domain/workspace';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { TranslationKey, Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import './sessionList.css';

interface SessionListPaneProps {
  paneId: PaneId;
  paneIndex: number;
  isZoomed: boolean;
  onHeaderContextMenu: (event: React.MouseEvent) => void;
  onFocusTerminalSession: (sessionId: string) => void;
  onDestroyTerminalPoolSession: (sessionId: string) => void;
  t: Translator;
}

const STATE_LABEL_KEYS: Record<TerminalVisualState, TranslationKey> = {
  executing: 'sessionList.stateExecuting',
  attention: 'sessionList.stateAttention',
  idle: 'sessionList.stateIdle',
  exited_ok: 'sessionList.stateExitedOk',
  exited_error: 'sessionList.stateExitedError',
};

export function SessionListPane({
  paneId,
  paneIndex,
  isZoomed,
  onHeaderContextMenu,
  onFocusTerminalSession,
  onDestroyTerminalPoolSession,
  t,
}: SessionListPaneProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();

  const workspaces = useLayoutStore((s) => s.workspaces);
  const activeWorkspaceId = useLayoutStore((s) => s.activeWorkspaceId);
  const focusedPaneId = useLayoutStore((s) => s.focusedPaneId);

  const sessions = useTerminalStore((s) => s.sessions);
  const unreadNotifications = useTerminalStore((s) => s.unreadNotifications);
  const preventSleepSessionIds = useTerminalStore((s) => s.preventSleepSessionIds);
  const profiles = useTerminalStore((s) => s.profiles);

  const [collapsedWs, setCollapsedWs] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);

  const tree = useMemo(
    () =>
      buildWorkspaceTerminalTree({
        workspaces,
        activeWorkspaceId,
        focusedPaneId,
        sessions,
        unreadNotifications,
        preventSleepSessionIds,
        profiles,
      }),
    [
      activeWorkspaceId,
      focusedPaneId,
      preventSleepSessionIds,
      profiles,
      sessions,
      unreadNotifications,
      workspaces,
    ],
  );

  const handleRefresh = () => {
    if (!isLiveBackend) return;
    setRefreshing(true);
    void api
      .terminalListSessions()
      .then((list) => {
        useTerminalStore.getState().syncFromBackendSessions(list);
      })
      .catch(() => {})
      .finally(() => setRefreshing(false));
  };

  const handleSelectTerminal = (node: SessionTreeTerminalNode) => {
    if (node.workspaceId && node.paneId && node.tabId) {
      const layout = useLayoutStore.getState();
      layout.setPaneKind('normal', node.paneId, node.workspaceId);
      layout.selectTab(node.paneId, node.tabId, node.workspaceId);
      const ws = useLayoutStore
        .getState()
        .workspaces.find((w) => w.id === node.workspaceId);
      const tab = ws?.panes[node.paneId]?.tabs.find((item) => item.id === node.tabId);
      if (tab && tab.activeView !== 'terminal') {
        useLayoutStore.getState().togglePaneMode(node.paneId);
      }
      useTerminalStore.getState().clearSessionNotification(node.sessionId);
      onFocusTerminalSession(node.sessionId);
      return;
    }

    // Detached terminal: attach into another normal pane if available, otherwise convert this pane.
    const layout = useLayoutStore.getState();
    const visibleIds = collectPaneIds(layout.root);
    const targetPaneId =
      visibleIds.find((id) => id !== paneId && layout.panes[id]?.kind !== 'session_list') ?? paneId;
    if (layout.panes[targetPaneId]?.kind === 'session_list') {
      layout.setPaneKind('normal', targetPaneId);
    }
    const newTabId = useLayoutStore.getState().openDetachedTerminalTab(targetPaneId, {
      sessionId: node.sessionId,
      path: node.cwd || 'C:\\',
      shellProfileId: node.shellProfileId,
      elevated: node.elevated,
    });
    if (newTabId && isLiveBackend) {
      void api.terminalUpdateBinding(node.sessionId, targetPaneId, newTabId).catch(() => {});
    }
    useTerminalStore.getState().clearSessionNotification(node.sessionId);
    onFocusTerminalSession(node.sessionId);
  };

  const handleKillTerminal = (node: SessionTreeTerminalNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLiveBackend && !node.sessionId.startsWith('pending-')) {
      void api.terminalKill(node.sessionId).catch(() => {});
    }
    onDestroyTerminalPoolSession(node.sessionId);
    const layout = useLayoutStore.getState();
    const bound = findTabAcrossWorkspaces(layout.workspaces, node.sessionId);
    if (bound) {
      const ws = layout.workspaces.find((w) => w.id === bound.workspaceId);
      const tab = ws?.panes[bound.paneId]?.tabs.find((item) => item.id === bound.tabId);
      layout.clearTabTerminalSession(
        bound.paneId,
        bound.tabId,
        tab?.activeView === 'terminal',
        bound.workspaceId,
      );
    }
    useTerminalStore.getState().removeSession(node.sessionId);
  };

  const renderTerminalRow = (node: SessionTreeTerminalNode) => {
    const stateLabel = t(STATE_LABEL_KEYS[node.visualState]);
    const isRunning = node.status === 'running';
    return (
      <div
        key={node.sessionId}
        role="treeitem"
        aria-selected={node.isFocusedTerminal}
        className={`qt-session-item qt-session-item--${node.visualState} ${
          node.isFocusedTerminal ? 'qt-session-item--focused' : ''
        }`}
        title={`${node.displayTitle} · ${node.shellName} · ${node.cwd || '-'} (${stateLabel})`}
        onClick={() => handleSelectTerminal(node)}
      >
        <span
          className={`qt-session-dot qt-session-dot--${node.visualState}`}
          aria-label={stateLabel}
        />
        <div className="qt-session-item__main">
          <div className="qt-session-item__top">
            <span className="qt-session-item__shell">{node.displayTitle}</span>
            <span className="qt-session-item__dir">{node.leafDir}</span>
            <span className={`qt-session-state-pill qt-session-state-pill--${node.visualState}`}>
              {stateLabel}
            </span>
            {node.elevated && (
              <span className="qt-session-badge qt-session-badge--admin" title={t('pane.elevatedBadge')}>
                🛡
              </span>
            )}
            {node.preventSleep && (
              <span className="qt-session-badge qt-session-badge--awake" title={t('terminal.preventSleepOn')}>
                ☀
              </span>
            )}
            {node.isHiddenInExplorer && node.workspaceId !== null && (
              <span className="qt-session-badge">{t('sessionList.hiddenBadge')}</span>
            )}
          </div>
          {node.cwd && <div className="qt-session-item__cwd">{node.cwd}</div>}
        </div>
        <div className="qt-session-item__actions" onClick={(e) => e.stopPropagation()}>
          {isRunning && node.persistent && !node.sessionId.startsWith('pending-') && (
            <button
              type="button"
              className="qt-icon-btn"
              title={t('terminal.popoutWtHint')}
              aria-label={t('terminal.popoutWtHint')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                dispatchCommand('terminal.popoutWt', { sessionId: node.sessionId })
              }
            >
              ↗
            </button>
          )}
          {isRunning && !node.sessionId.startsWith('pending-') && (
            <button
              type="button"
              className={`qt-icon-btn ${node.preventSleep ? 'qt-icon-btn--active' : ''}`}
              title={node.preventSleep ? t('terminal.preventSleepOn') : t('terminal.preventSleepOff')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                dispatchCommand('terminal.togglePreventSleep', { sessionId: node.sessionId })
              }
            >
              {node.preventSleep ? '☀' : '☾'}
            </button>
          )}
          <button
            type="button"
            className="qt-icon-btn qt-icon-btn--danger"
            title={t('bgTerminals.kill')}
            aria-label={t('bgTerminals.kill')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => handleKillTerminal(node, e)}
          >
            ×
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="qt-session-pane">
      <div className="qt-pane-header qt-session-pane__header" onContextMenu={onHeaderContextMenu}>
        <div className="qt-pane-header__left">
          <span className="qt-pane-index">{paneIndex}</span>
          <span className="qt-session-pane__title">{t('sessionList.title')}</span>
          <span className="qt-session-pane__count">{tree.totalCount}</span>
        </div>
        <div className="qt-pane-header__right">
          <button
            type="button"
            className="qt-icon-btn"
            title={t('bgTerminals.refresh')}
            aria-label={t('bgTerminals.refresh')}
            disabled={refreshing || !isLiveBackend}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRefresh}
          >
            ↻
          </button>
          <button
            type="button"
            className="qt-icon-btn"
            title={t('pane.menuSwitchToNormal')}
            aria-label={t('pane.menuSwitchToNormal')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => dispatchCommand('pane.setKind', { paneId, kind: 'normal' })}
          >
            ▤
          </button>
          <button
            type="button"
            className={`qt-icon-btn ${isZoomed ? 'qt-icon-btn--active' : ''}`}
            title={isZoomed ? t('pane.zoomOut') : t('pane.zoomIn')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => dispatchCommand('pane.toggleZoom', { paneId })}
          >
            {isZoomed ? '⤡' : '⤢'}
          </button>
        </div>
      </div>

      <div className="qt-session-pane__legend">
        <span className="qt-session-legend__item">
          <span className="qt-session-dot qt-session-dot--executing" />
          <span>
            {t('sessionList.stateExecuting')} {tree.counts.executing}
          </span>
        </span>
        <span className="qt-session-legend__item">
          <span className="qt-session-dot qt-session-dot--attention" />
          <span>
            {t('sessionList.stateAttention')} {tree.counts.attention}
          </span>
        </span>
        <span className="qt-session-legend__item">
          <span className="qt-session-dot qt-session-dot--idle" />
          <span>
            {t('sessionList.stateIdle')} {tree.counts.idle}
          </span>
        </span>
        {tree.counts.exited_error > 0 && (
          <span className="qt-session-legend__item">
            <span className="qt-session-dot qt-session-dot--exited_error" />
            <span>
              {t('sessionList.stateExitedError')} {tree.counts.exited_error}
            </span>
          </span>
        )}
      </div>

      <div className="qt-session-pane__tree" role="tree" aria-label={t('sessionList.title')}>
        {tree.totalCount === 0 ? (
          <div className="qt-session-pane__empty">{t('sessionList.empty')}</div>
        ) : (
          <>
            {tree.workspaces.map((ws) => {
              const isCollapsed = Boolean(collapsedWs[ws.workspaceId]);
              return (
                <div key={ws.workspaceId} className="qt-session-ws-group">
                  <div
                    className={`qt-session-ws-row ${
                      ws.isActiveWorkspace ? 'qt-session-ws-row--active' : ''
                    }`}
                    onClick={() => dispatchCommand('workspace.select', { workspaceId: ws.workspaceId })}
                  >
                    <button
                      type="button"
                      className="qt-session-chevron"
                      aria-label={isCollapsed ? t('explorer.expandFolder') : t('explorer.collapseFolder')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsedWs((prev) => ({
                          ...prev,
                          [ws.workspaceId]: !prev[ws.workspaceId],
                        }));
                      }}
                    >
                      {isCollapsed ? '▸' : '▾'}
                    </button>
                    <span className="qt-session-ws-row__name">{ws.name}</span>
                    <span className="qt-session-ws-row__meta">
                      {ws.runningCount}/{ws.totalTerminals}
                    </span>
                  </div>

                  {!isCollapsed && (
                    <div className="qt-session-ws-children">
                      {ws.panes.length === 0 ? (
                        <div className="qt-session-pane__ws-empty">
                          {t('sessionList.noTerminalsInWorkspace')}
                        </div>
                      ) : (
                        ws.panes.map((paneNode) => (
                          <div key={paneNode.paneId} className="qt-session-pane-group">
                            <div className="qt-session-pane-group__label">
                              {t('sessionList.paneLabel', { index: paneNode.paneIndex })}
                            </div>
                            <div className="qt-session-pane-group__list">
                              {paneNode.terminals.map(renderTerminalRow)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {tree.detached.length > 0 && (
              <div className="qt-session-ws-group">
                <div className="qt-session-ws-row qt-session-ws-row--detached">
                  <span className="qt-session-ws-row__name">{t('sessionList.detachedGroup')}</span>
                  <span className="qt-session-ws-row__meta">{tree.detached.length}</span>
                </div>
                <div className="qt-session-ws-children">
                  {tree.detached.map(renderTerminalRow)}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
