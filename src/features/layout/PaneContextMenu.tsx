import { useEffect } from 'react';
import { dispatchCommand } from '@/domain/commands';
import type { PaneId, PaneKind, TabId } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';

export interface PaneContextMenuState {
  x: number;
  y: number;
  targetTabId?: TabId;
  targetTabHasCustomTitle?: boolean;
}

interface PaneContextMenuProps {
  paneId: PaneId;
  paneKind: PaneKind;
  canClosePane: boolean;
  hasActiveTerminal: boolean;
  canPopoutTerminal?: boolean;
  isZoomed: boolean;
  menu: PaneContextMenuState;
  onRenameTab?: (tabId: TabId) => void;
  onClose: () => void;
  t: Translator;
}

export function PaneContextMenu({
  paneId,
  paneKind,
  canClosePane,
  hasActiveTerminal,
  canPopoutTerminal = false,
  isZoomed,
  menu,
  onRenameTab,
  onClose,
  t,
}: PaneContextMenuProps) {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [onClose]);

  const left = Math.max(6, Math.min(menu.x, window.innerWidth - 220));
  const top = Math.max(6, Math.min(menu.y, window.innerHeight - 310));
  const isSessionList = paneKind === 'session_list';

  return (
    <div
      className="qt-pane-menu"
      role="menu"
      aria-label={t('pane.menuLabel')}
      style={{ left, top }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!isSessionList && menu.targetTabId && (
        <>
          <button
            type="button"
            role="menuitem"
            className="qt-pane-menu__item"
            onClick={() => {
              const targetId = menu.targetTabId!;
              onClose();
              onRenameTab?.(targetId);
            }}
          >
            <span>{t('pane.menuRenameTab')}</span>
          </button>

          {menu.targetTabHasCustomTitle && (
            <button
              type="button"
              role="menuitem"
              className="qt-pane-menu__item"
              onClick={() => {
                const targetId = menu.targetTabId!;
                onClose();
                dispatchCommand('tab.rename', { paneId, tabId: targetId, title: null });
              }}
            >
              <span>{t('pane.menuResetTabTitle')}</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="qt-pane-menu__item"
            onClick={() => {
              const targetId = menu.targetTabId!;
              onClose();
              dispatchCommand('tab.close', { paneId, tabId: targetId });
            }}
          >
            <span>{t('pane.menuCloseTab')}</span>
          </button>

          <div className="qt-pane-menu__sep" />
        </>
      )}

      <button
        type="button"
        role="menuitem"
        className="qt-pane-menu__item"
        onClick={() => {
          onClose();
          dispatchCommand('pane.split', { paneId, direction: 'horizontal' });
        }}
      >
        <span>{t('pane.menuSplitHorizontal')}</span>
        <span className="qt-pane-menu__shortcut">Ctrl+Alt+\</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="qt-pane-menu__item"
        onClick={() => {
          onClose();
          dispatchCommand('pane.split', { paneId, direction: 'vertical' });
        }}
      >
        <span>{t('pane.menuSplitVertical')}</span>
        <span className="qt-pane-menu__shortcut">Ctrl+Alt+-</span>
      </button>

      <div className="qt-pane-menu__sep" />

      <button
        type="button"
        role="menuitem"
        className="qt-pane-menu__item"
        onClick={() => {
          onClose();
          dispatchCommand('pane.setKind', {
            paneId,
            kind: isSessionList ? 'normal' : 'session_list',
          });
        }}
      >
        <span>
          {isSessionList ? t('pane.menuSwitchToNormal') : t('pane.menuSwitchToSessionList')}
        </span>
      </button>

      {!isSessionList && canPopoutTerminal && (
        <button
          type="button"
          role="menuitem"
          className="qt-pane-menu__item"
          onClick={() => {
            onClose();
            dispatchCommand('terminal.popoutWt', { paneId });
          }}
        >
          <span>{t('pane.menuPopoutWt')}</span>
        </button>
      )}

      {!isSessionList && hasActiveTerminal && (
        <button
          type="button"
          role="menuitem"
          className="qt-pane-menu__item qt-pane-menu__item--danger"
          onClick={() => {
            onClose();
            dispatchCommand('terminal.killActive', { paneId });
          }}
        >
          <span>{t('pane.menuKillTerminal')}</span>
          <span className="qt-pane-menu__shortcut">Ctrl+Shift+K</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        className="qt-pane-menu__item"
        onClick={() => {
          onClose();
          dispatchCommand('pane.toggleZoom', { paneId });
        }}
      >
        <span>{isZoomed ? t('pane.zoomOut') : t('pane.zoomIn')}</span>
      </button>

      <div className="qt-pane-menu__sep" />

      <button
        type="button"
        role="menuitem"
        className="qt-pane-menu__item qt-pane-menu__item--danger"
        disabled={!canClosePane}
        onClick={() => {
          onClose();
          dispatchCommand('pane.close', { paneId });
        }}
      >
        <span>{t('pane.menuClosePane')}</span>
        <span className="qt-pane-menu__shortcut">Ctrl+Alt+X</span>
      </button>
    </div>
  );
}
