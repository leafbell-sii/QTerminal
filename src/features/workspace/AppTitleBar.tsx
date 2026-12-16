import { useEffect, useState, type ReactNode } from 'react';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { WorkspaceTabBar } from './WorkspaceTabBar';
import './workspace.css';

interface AppTitleBarProps {
  leftSlot?: ReactNode;
  t: Translator;
}

export function AppTitleBar({ leftSlot, t }: AppTitleBarProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isLiveBackend || !api.windowIsMaximized) return;
    let active = true;
    const syncMaximized = () => {
      void api
        .windowIsMaximized?.()
        .then((val) => {
          if (active) setIsMaximized(val);
        })
        .catch(() => {});
    };

    syncMaximized();
    let unsub: (() => void) | null = null;
    if (api.onWindowResized) {
      void api
        .onWindowResized(() => {
          syncMaximized();
        })
        .then((fn) => {
          if (active) unsub = fn;
          else fn();
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      unsub?.();
    };
  }, [api, isLiveBackend]);

  const handleDragMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.detail >= 2) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, [role="tab"], [role="menu"], .qt-layout-picker')) {
      return;
    }
    void api.windowStartDragging?.().catch(() => {});
  };

  const handleToggleMaximize = () => {
    void api
      .windowToggleMaximize?.()
      .then(() => api.windowIsMaximized?.())
      .then((val) => {
        if (typeof val === 'boolean') setIsMaximized(val);
      })
      .catch(() => {});
  };

  return (
    <header className="qt-titlebar" data-tauri-drag-region onMouseDown={handleDragMouseDown}>
      <div className="qt-titlebar__left">{leftSlot}</div>

      <div
        className="qt-titlebar__tabs-area"
        data-tauri-drag-region
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, input, [role="tab"]')) return;
          handleToggleMaximize();
        }}
      >
        <WorkspaceTabBar t={t} embedded />
      </div>

      <div className="qt-titlebar__controls" aria-label={t('window.controls')}>
        <button
          type="button"
          className="qt-titlebar__win-btn"
          title={t('window.minimize')}
          aria-label={t('window.minimize')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void api.windowMinimize?.().catch(() => {})}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1" y1="5" x2="9" y2="5" stroke="currentColor" strokeWidth="1.1" />
          </svg>
        </button>
        <button
          type="button"
          className="qt-titlebar__win-btn"
          title={isMaximized ? t('window.restore') : t('window.maximize')}
          aria-label={isMaximized ? t('window.restore') : t('window.maximize')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleMaximize}
        >
          {isMaximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect
                x="2.5"
                y="1"
                width="6.5"
                height="6.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <rect
                x="1"
                y="2.5"
                width="6.5"
                height="6.5"
                fill="var(--bg-surface)"
                stroke="currentColor"
                strokeWidth="1"
              />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect
                x="1.2"
                y="1.2"
                width="7.6"
                height="7.6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="qt-titlebar__win-btn qt-titlebar__win-btn--close"
          title={t('window.close')}
          aria-label={t('window.close')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void api.windowClose?.().catch(() => {})}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1.5" y1="1.5" x2="8.5" y2="8.5" stroke="currentColor" strokeWidth="1.15" />
            <line x1="8.5" y1="1.5" x2="1.5" y2="8.5" stroke="currentColor" strokeWidth="1.15" />
          </svg>
        </button>
      </div>
    </header>
  );
}
