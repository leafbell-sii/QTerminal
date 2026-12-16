import { useEffect, useMemo, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import { findTabAcrossWorkspaces } from '@/domain/workspace';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore, type TerminalSessionMeta } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { terminalPool } from './TerminalInstancePool';
import './terminal.css';

interface BackgroundTerminalsModalProps {
  t: Translator;
}

function formatElapsed(createdAtMs: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - createdAtMs) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

export function BackgroundTerminalsModal({ t }: BackgroundTerminalsModalProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);

  const sessionsMap = useTerminalStore((s) => s.sessions);
  const profiles = useTerminalStore((s) => s.profiles);
  const preventSleepSessionIds = useTerminalStore((s) => s.preventSleepSessionIds);
  const unreadNotifications = useTerminalStore((s) => s.unreadNotifications);
  const workspaces = useLayoutStore((s) => s.workspaces);
  const focusedPaneId = useLayoutStore((s) => s.focusedPaneId);

  const [confirmKillAll, setConfirmKillAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const isOpen = activeModal === 'background_terminals';

  useEffect(() => {
    if (!isOpen) {
      setConfirmKillAll(false);
      return;
    }
    closeBtnRef.current?.focus({ preventScroll: true });
    if (isLiveBackend) {
      setRefreshing(true);
      void api
        .terminalListSessions()
        .then((list) => {
          useTerminalStore.getState().syncFromBackendSessions(list);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    }
  }, [api, isLiveBackend, isOpen]);

  const sortedSessions = useMemo<TerminalSessionMeta[]>(() => {
    return Object.values(sessionsMap).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'running' ? -1 : 1;
      return b.createdAtMs - a.createdAtMs;
    });
  }, [sessionsMap]);

  if (!isOpen) return null;

  const runningCount = sortedSessions.filter((s) => s.status === 'running').length;

  const resolveShellLabel = (profileId: string) => {
    const found = profiles.find((p) => p.id === profileId || p.id === `auto:${profileId}`);
    return found?.name ?? profileId;
  };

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

  const handleFocusOrAttach = (session: TerminalSessionMeta) => {
    const layout = useLayoutStore.getState();
    const existing = findTabAcrossWorkspaces(layout.workspaces, session.sessionId);
    if (existing) {
      layout.selectTab(existing.paneId, existing.tabId, existing.workspaceId);
      const ws = useLayoutStore
        .getState()
        .workspaces.find((w) => w.id === existing.workspaceId);
      const tab = ws?.panes[existing.paneId]?.tabs.find((item) => item.id === existing.tabId);
      if (tab && tab.activeView !== 'terminal') {
        useLayoutStore.getState().togglePaneMode(existing.paneId);
      }
      closeModal();
      return;
    }

    const newTabId = layout.openDetachedTerminalTab(focusedPaneId, {
      sessionId: session.sessionId,
      path: session.cwd || session.initialCwd || 'C:\\',
      shellProfileId: session.shellProfileId,
      elevated: session.elevated,
    });
    if (newTabId && isLiveBackend) {
      void api.terminalUpdateBinding(session.sessionId, focusedPaneId, newTabId).catch(() => {});
    }
    closeModal();
  };

  const handleKillOne = (session: TerminalSessionMeta) => {
    if (isLiveBackend) {
      void api.terminalKill(session.sessionId).catch(() => {});
    }
    terminalPool.destroy(session.sessionId);
    const layout = useLayoutStore.getState();
    const bound = findTabAcrossWorkspaces(layout.workspaces, session.sessionId);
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
    useTerminalStore.getState().removeSession(session.sessionId);
  };

  const handleKillAll = () => {
    if (!confirmKillAll && runningCount > 1) {
      setConfirmKillAll(true);
      return;
    }
    setConfirmKillAll(false);
    const layout = useLayoutStore.getState();
    for (const session of sortedSessions) {
      terminalPool.destroy(session.sessionId);
      const bound = findTabAcrossWorkspaces(layout.workspaces, session.sessionId);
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
      useTerminalStore.getState().removeSession(session.sessionId);
    }
    if (isLiveBackend) {
      void api.terminalKillAll().catch(() => {});
    }
  };

  return (
    <div className="qt-modal-backdrop" onMouseDown={closeModal}>
      <div
        className="qt-bg-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('bgTerminals.title')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="qt-bg-modal__header">
          <div className="qt-bg-modal__title-wrap">
            <h2 className="qt-bg-modal__title">{t('bgTerminals.title')}</h2>
            <span className="qt-bg-modal__summary">
              {t('bgTerminals.runningSummary', { running: runningCount, total: sortedSessions.length })}
            </span>
          </div>
          <div className="qt-bg-modal__header-actions">
            <button
              type="button"
              className="qt-terminal-banner__btn"
              onClick={handleRefresh}
              disabled={refreshing || !isLiveBackend}
            >
              {t('bgTerminals.refresh')}
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="qt-terminal-banner__btn"
              onClick={closeModal}
            >
              ✕
            </button>
          </div>
        </div>

        <p className="qt-bg-modal__hint">{t('bgTerminals.persistHint')}</p>

        <div className="qt-bg-modal__list">
          {sortedSessions.length === 0 ? (
            <div className="qt-bg-modal__empty">{t('bgTerminals.empty')}</div>
          ) : (
            sortedSessions.map((session) => {
              const bound = findTabAcrossWorkspaces(workspaces, session.sessionId);
              const boundWs = bound ? workspaces.find((w) => w.id === bound.workspaceId) : null;
              const locationText =
                bound && boundWs && workspaces.length > 1
                  ? `${boundWs.name} · ${bound.paneId}`
                  : bound?.paneId;
              const paneLabel = locationText
                ? t('bgTerminals.boundLocation', { pane: locationText })
                : t('bgTerminals.detachedBadge');
              const isRunning = session.status === 'running';
              const isAwake = preventSleepSessionIds.includes(session.sessionId);
              const hasUnread = Boolean(unreadNotifications[session.sessionId]);

              return (
                <div key={session.sessionId} className="qt-bg-modal__row">
                  <div className="qt-bg-modal__info">
                    <div className="qt-bg-modal__row-top">
                      <span
                        className={`qt-bg-modal__dot ${
                          isRunning ? 'qt-bg-modal__dot--running' : 'qt-bg-modal__dot--exited'
                        }`}
                      />
                      {hasUnread && (
                        <span
                          className="qt-tab-notify-dot"
                          title={t('terminal.notificationUnread')}
                        />
                      )}
                      <span className="qt-bg-modal__shell">
                        {session.title || resolveShellLabel(session.shellProfileId)}
                      </span>
                      <span className="qt-bg-modal__pid">PID {session.pid}</span>
                      {session.elevated && (
                        <span className="qt-bg-modal__badge qt-bg-modal__badge--admin">
                          🛡 {t('pane.elevatedBadge')}
                        </span>
                      )}
                      <span
                        className={`qt-bg-modal__badge ${
                          bound ? 'qt-bg-modal__badge--bound' : 'qt-bg-modal__badge--detached'
                        }`}
                      >
                        {paneLabel}
                      </span>
                      <span className="qt-bg-modal__elapsed">
                        {isRunning
                          ? formatElapsed(session.createdAtMs)
                          : t('bgTerminals.exitedBadge', {
                              code: session.exitCode ?? '?',
                            })}
                      </span>
                    </div>
                    <div className="qt-bg-modal__cwd" title={session.cwd || session.initialCwd}>
                      {session.cwd || session.initialCwd || '-'}
                    </div>
                  </div>
                  <div className="qt-bg-modal__row-actions">
                    {isRunning && (
                      <button
                        type="button"
                        className={`qt-terminal-banner__btn ${
                          isAwake ? 'qt-terminal-banner__btn--active' : ''
                        }`}
                        title={
                          isAwake
                            ? t('terminal.preventSleepOn')
                            : t('terminal.preventSleepOff')
                        }
                        onClick={() =>
                          dispatchCommand('terminal.togglePreventSleep', {
                            sessionId: session.sessionId,
                          })
                        }
                      >
                        {isAwake
                          ? `☀ ${t('terminal.preventSleepShort')}`
                          : `☾ ${t('terminal.preventSleepShort')}`}
                      </button>
                    )}
                    {isRunning && session.persistent && (
                      <button
                        type="button"
                        className="qt-terminal-banner__btn"
                        title={t('terminal.popoutWtHint')}
                        onClick={() => {
                          dispatchCommand('terminal.popoutWt', {
                            sessionId: session.sessionId,
                          });
                        }}
                      >
                        ↗ WT
                      </button>
                    )}
                    <button
                      type="button"
                      className="qt-terminal-banner__btn"
                      onClick={() => handleFocusOrAttach(session)}
                    >
                      {bound ? t('bgTerminals.focus') : t('bgTerminals.attach')}
                    </button>
                    <button
                      type="button"
                      className="qt-terminal-banner__btn qt-terminal-banner__btn--danger"
                      onClick={() => handleKillOne(session)}
                    >
                      {t('bgTerminals.kill')}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="qt-bg-modal__footer">
          <div className="qt-bg-modal__footer-left">
            {sortedSessions.length > 0 && (
              <button
                type="button"
                className="qt-terminal-banner__btn qt-terminal-banner__btn--danger"
                onClick={handleKillAll}
              >
                {confirmKillAll ? t('bgTerminals.confirmKillAll') : t('bgTerminals.killAll')}
              </button>
            )}
          </div>
          <button type="button" className="qt-terminal-banner__btn" onClick={closeModal}>
            {t('settings.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
