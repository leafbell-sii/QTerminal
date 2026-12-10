import { useEffect, useRef } from 'react';
import type { ShellProfile } from '@/contracts/generated';
import type { PaneId, PaneTab } from '@/domain/layout';
import { useBackendApi } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { terminalPool } from './TerminalInstancePool';

interface ShellMenuPopoverProps {
  paneId: PaneId;
  tab: PaneTab;
  t: Translator;
}

export function ShellMenuPopover({ paneId, tab, t }: ShellMenuPopoverProps) {
  const api = useBackendApi();
  const shellMenuPaneId = useUiStore((state) => state.shellMenuPaneId);
  const closeShellMenu = useUiStore((state) => state.closeShellMenu);
  const profiles = useTerminalStore((state) => state.profiles);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isOpen = shellMenuPaneId === paneId;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        closeShellMenu();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeShellMenu();
        if (tab.terminalSessionId && !tab.terminalSessionId.startsWith('pending-')) {
          terminalPool.focus(tab.terminalSessionId);
        }
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [closeShellMenu, isOpen, tab.terminalSessionId]);

  if (!isOpen) {
    return null;
  }

  const handleSelectProfile = (profile: ShellProfile, elevated: boolean) => {
    const oldSessionId = tab.terminalSessionId;
    if (oldSessionId && !oldSessionId.startsWith('pending-')) {
      void api.terminalKill(oldSessionId).catch(() => {});
      terminalPool.destroy(oldSessionId);
      useTerminalStore.getState().removeSession(oldSessionId);
    }
    useLayoutStore.getState().setTabShellProfile(paneId, tab.id, profile.id, elevated);
    closeShellMenu();
  };

  return (
    <div ref={menuRef} className="qt-shell-menu" role="menu" aria-label={t('terminal.selectShell')}>
      {profiles.length === 0 ? (
        <div className="qt-shell-menu__empty">{t('terminal.noShells')}</div>
      ) : (
        profiles.map((profile) => {
          const isActive =
            tab.shellProfileId === profile.id || `auto:${tab.shellProfileId}` === profile.id;
          return (
            <div
              key={profile.id}
              className={`qt-shell-menu__row ${isActive ? 'qt-shell-menu__row--active' : ''}`}
            >
              <button
                type="button"
                role="menuitem"
                className={`qt-shell-menu__item ${isActive && !tab.elevated ? 'qt-shell-menu__item--active' : ''}`}
                onClick={() => handleSelectProfile(profile, false)}
              >
                <span className="qt-shell-menu__name">{profile.name}</span>
                <span className="qt-shell-menu__kind">{profile.kind}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={`qt-shell-menu__admin-btn ${isActive && tab.elevated ? 'qt-shell-menu__admin-btn--active' : ''}`}
                title={t('terminal.runAsAdminHint')}
                onClick={() => handleSelectProfile(profile, true)}
              >
                🛡 {t('terminal.runAsAdmin')}
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}
