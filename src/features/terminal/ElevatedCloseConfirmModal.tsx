import { useEffect, useRef } from 'react';
import { useBackendApi } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import './terminal.css';

interface ElevatedCloseConfirmModalProps {
  t: Translator;
}

export function ElevatedCloseConfirmModal({ t }: ElevatedCloseConfirmModalProps) {
  const api = useBackendApi();
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);
  const sessions = useTerminalStore((s) => s.sessions);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const isOpen = activeModal === 'confirm_close_elevated';

  useEffect(() => {
    if (isOpen) {
      cancelBtnRef.current?.focus({ preventScroll: true });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const elevatedCount = Object.values(sessions).filter(
    (s) => s.elevated && s.status === 'running',
  ).length;

  return (
    <div className="qt-modal-backdrop" onMouseDown={closeModal}>
      <div
        className="qt-bg-modal qt-bg-modal--compact"
        role="dialog"
        aria-modal="true"
        aria-label={t('bgTerminals.elevatedCloseTitle')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="qt-bg-modal__header">
          <h2 className="qt-bg-modal__title">{t('bgTerminals.elevatedCloseTitle')}</h2>
        </div>
        <p className="qt-bg-modal__desc">
          {t('bgTerminals.elevatedCloseDesc', { count: Math.max(1, elevatedCount) })}
        </p>
        <div className="qt-bg-modal__footer">
          <div />
          <div className="qt-bg-modal__header-actions">
            <button
              ref={cancelBtnRef}
              type="button"
              className="qt-terminal-banner__btn"
              onClick={closeModal}
            >
              {t('explorer.cancel')}
            </button>
            <button
              type="button"
              className="qt-terminal-banner__btn qt-terminal-banner__btn--danger"
              onClick={() => {
                closeModal();
                void api.windowConfirmClose().catch(() => {});
              }}
            >
              {t('bgTerminals.elevatedCloseConfirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
