import { dispatchCommand } from '@/domain/commands';
import type { PaneId, PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';

interface PaneHeaderProps {
  paneId: PaneId;
  paneIndex: number;
  tab: PaneTab;
  isZoomed: boolean;
  onToggleKeepAlive: (paneId: PaneId) => void;
  t: Translator;
}

export function PaneHeader({
  paneId,
  paneIndex,
  tab,
  isZoomed,
  onToggleKeepAlive,
  t,
}: PaneHeaderProps) {
  const broadcastEnabled = useLayoutStore((state) => state.broadcastEnabled);
  const profiles = useTerminalStore((state) => state.profiles);
  const isExcludedFromBroadcast = useTerminalStore(
    (state) => Boolean(state.broadcastExcludedPaneIds[paneId]),
  );
  const toggleBroadcastPaneExcluded = useTerminalStore(
    (state) => state.toggleBroadcastPaneExcluded,
  );

  const isTerminal = tab.activeView === 'terminal';
  const hasHiddenTerminal = !isTerminal && tab.terminalSessionId !== null;
  const activeProfile = profiles.find(
    (p) => p.id === tab.shellProfileId || p.id === `auto:${tab.shellProfileId}`,
  );
  const shellLabel = activeProfile?.name ?? tab.shellProfileId;

  return (
    <div className="qt-pane-header">
      <div className="qt-pane-header__left">
        <span className="qt-pane-index">{paneIndex}</span>
        <button
          type="button"
          className={`qt-pane-mode-btn ${isTerminal ? 'qt-pane-mode-btn--terminal' : ''}`}
          title={t('pane.toggleModeHint')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => dispatchCommand('pane.toggleMode', { paneId })}
        >
          {hasHiddenTerminal && <span className="qt-status-dot" />}
          <span>{isTerminal ? t('pane.modeTerminal') : t('pane.modeExplorer')}</span>
        </button>

        {isTerminal && (
          <button
            type="button"
            className="qt-shell-picker-btn"
            title={t('terminal.selectShell')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => dispatchCommand('terminal.openShellMenu', { paneId })}
          >
            <span>{shellLabel}</span>
            <span className="qt-shell-picker-btn__caret">▾</span>
          </button>
        )}

        <span className="qt-pane-path" title={tab.path}>
          {tab.path}
        </span>

        {tab.elevated && (
          <span className="qt-elevated-pill" title={t('terminal.runAsAdminHint')}>
            🛡 {t('pane.elevatedBadge')}
          </span>
        )}

        {tab.pendingSyncPath && (
          <button
            type="button"
            className="qt-sync-pending-pill"
            title={t('pane.syncPendingHint', { path: tab.pendingSyncPath })}
            onClick={() => dispatchCommand('sync.applyPending', { paneId })}
          >
            ⏳ {t('pane.syncPendingBadge')}
          </button>
        )}
      </div>

      <div className="qt-pane-header__right">
        {broadcastEnabled && isTerminal && (
          <label
            className="qt-broadcast-check"
            title={t('terminal.broadcastInclude')}
          >
            <input
              type="checkbox"
              checked={!isExcludedFromBroadcast}
              onChange={() => toggleBroadcastPaneExcluded(paneId)}
            />
            <span>BC</span>
          </label>
        )}

        <button
          type="button"
          className={`qt-icon-btn ${tab.syncLocked ? 'qt-icon-btn--active' : ''}`}
          title={tab.syncLocked ? t('pane.syncLocked') : t('pane.syncUnlocked')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => dispatchCommand('sync.toggleLock', { paneId })}
        >
          {tab.syncLocked ? '🔒' : '⇄'}
        </button>

        <button
          type="button"
          className={`qt-icon-btn ${tab.keepAliveOnSwitch ? 'qt-icon-btn--active' : ''}`}
          title={tab.keepAliveOnSwitch ? t('pane.keepAliveOn') : t('pane.keepAliveOff')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onToggleKeepAlive(paneId)}
        >
          {tab.keepAliveOnSwitch ? '●' : '○'}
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
  );
}
