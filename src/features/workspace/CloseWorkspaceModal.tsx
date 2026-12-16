import { useEffect, useRef } from 'react';
import { collectWorkspaceRunningSessions } from '@/domain/workspace';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import './workspace.css';

interface CloseWorkspaceModalProps {
  t: Translator;
  onDestroyTerminalPoolSession: (sessionId: string) => void;
  onDetachTerminalPoolSession: (sessionId: string) => void;
}

export function CloseWorkspaceModal({
  t,
  onDestroyTerminalPoolSession,
  onDetachTerminalPoolSession,
}: CloseWorkspaceModalProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const activeModal = useUiStore((s) => s.activeModal);
  const pendingCloseWorkspaceId = useUiStore((s) => s.pendingCloseWorkspaceId);
  const closeModal = useUiStore((s) => s.closeModal);

  const workspaces = useLayoutStore((s) => s.workspaces);
  const closeWorkspace = useLayoutStore((s) => s.closeWorkspace);
  const sessionsMap = useTerminalStore((s) => s.sessions);

  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const isOpen = activeModal === 'close_workspace' && pendingCloseWorkspaceId !== null;
  const targetWorkspace = workspaces.find((w) => w.id === pendingCloseWorkspaceId);

  useEffect(() => {
    if (isOpen) {
      cancelBtnRef.current?.focus({ preventScroll: true });
    }
  }, [isOpen]);

  if (!isOpen || !targetWorkspace) return null;

  const summary = collectWorkspaceRunningSessions(targetWorkspace, sessionsMap);
  const runningCount = summary.runningSessionIds.length;
  const elevatedCount = summary.elevatedSessionIds.length;

  const handleKillAndClose = () => {
    for (const sessionId of summary.allSessionIds) {
      if (isLiveBackend) {
        void api.terminalKill(sessionId).catch(() => {});
      }
      onDestroyTerminalPoolSession(sessionId);
      useTerminalStore.getState().removeSession(sessionId);
    }
    closeWorkspace(targetWorkspace.id);
    closeModal();
  };

  const handleDetachAndClose = () => {
    for (const sessionId of summary.allSessionIds) {
      const meta = sessionsMap[sessionId];
      if (meta?.elevated) {
        // Elevated helper sessions are non-persistent and must be terminated cleanly.
        if (isLiveBackend) {
          void api.terminalKill(sessionId).catch(() => {});
        }
        onDestroyTerminalPoolSession(sessionId);
        useTerminalStore.getState().removeSession(sessionId);
      } else {
        onDetachTerminalPoolSession(sessionId);
        useTerminalStore.getState().markSubscribed(sessionId, false);
        if (isLiveBackend) {
          void api.terminalDetach(sessionId).catch(() => {});
        }
      }
    }
    closeWorkspace(targetWorkspace.id);
    closeModal();
  };

  return (
    <div className="qt-modal-backdrop" onMouseDown={closeModal}>
      <div
        className="qt-ws-close-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('workspace.closeConfirmTitle')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 className="qt-ws-close-modal__title">{t('workspace.closeConfirmTitle')}</h3>
        <p className="qt-ws-close-modal__desc">
          {t('workspace.closeConfirmDesc', {
            name: targetWorkspace.name,
            count: runningCount,
          })}
        </p>
        {elevatedCount > 0 && (
          <p className="qt-ws-close-modal__warn">
            {t('workspace.closeConfirmElevatedWarn', { count: elevatedCount })}
          </p>
        )}
        <div className="qt-ws-close-modal__actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="qt-btn"
            onClick={closeModal}
          >
            {t('explorer.cancel')}
          </button>
          <button
            type="button"
            className="qt-btn"
            onClick={handleDetachAndClose}
          >
            {t('workspace.closeDetach')}
          </button>
          <button
            type="button"
            className="qt-btn qt-btn--danger"
            onClick={handleKillAndClose}
          >
            {t('workspace.closeKill')}
          </button>
        </div>
      </div>
    </div>
  );
}
