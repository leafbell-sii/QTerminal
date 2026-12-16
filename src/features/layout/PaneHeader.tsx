import { dispatchCommand } from '@/domain/commands';
import type { PaneId, PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';

interface PaneHeaderProps {
  workspaceId?: string;
  paneId: PaneId;
  paneIndex: number;
  tab: PaneTab;
  isZoomed: boolean;
  onToggleKeepAlive: (paneId: PaneId) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  t: Translator;
}

export function PaneHeader({
  workspaceId,
  paneId,
  paneIndex,
  tab,
  isZoomed,
  onToggleKeepAlive,
  onContextMenu,
  t,
}: PaneHeaderProps) {
  const broadcastEnabled = useLayoutStore((state) => {
    if (!workspaceId) return state.broadcastEnabled;
    return state.workspaces.find((w) => w.id === workspaceId)?.broadcastEnabled ?? false;
  });
  const profiles = useTerminalStore((state) => state.profiles);
  const terminalSession = useTerminalStore((state) =>
    tab.terminalSessionId ? state.sessions[tab.terminalSessionId] : undefined,
  );
  const preventSleepActive = useTerminalStore((state) =>
    tab.terminalSessionId ? state.preventSleepSessionIds.includes(tab.terminalSessionId) : false,
  );
  const isExcludedFromBroadcast = useLayoutStore((state) => {
    const map = workspaceId
      ? state.workspaces.find((w) => w.id === workspaceId)?.broadcastExcludedPaneIds
      : state.broadcastExcludedPaneIds;
    return Boolean(map?.[paneId]);
  });
  const toggleBroadcastPaneExcluded = useLayoutStore(
    (state) => state.toggleBroadcastPaneExcluded,
  );

  const isTerminal = tab.activeView === 'terminal';
  const hasAnyTerminal = tab.terminalSessionId !== null;
  const hasHiddenTerminal = !isTerminal && hasAnyTerminal;
  const canTogglePreventSleep =
    isTerminal &&
    Boolean(tab.terminalSessionId) &&
    !tab.terminalSessionId?.startsWith('pending-') &&
    terminalSession?.status === 'running';
  const canPopoutWt =
    Boolean(tab.terminalSessionId) &&
    !tab.terminalSessionId?.startsWith('pending-') &&
    terminalSession?.status === 'running' &&
    terminalSession?.persistent === true;
  const activeProfile = profiles.find(
    (p) => p.id === tab.shellProfileId || p.id === `auto:${tab.shellProfileId}`,
  );
  const shellLabel = activeProfile?.name ?? tab.shellProfileId;

  return (
    <div className="qt-pane-header" onContextMenu={onContextMenu}>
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
              onChange={() => toggleBroadcastPaneExcluded(paneId, workspaceId)}
            />
            <span>BC</span>
          </label>
        )}

        {canTogglePreventSleep && tab.terminalSessionId && (
          <button
            type="button"
            className={`qt-icon-btn ${preventSleepActive ? 'qt-icon-btn--active' : ''}`}
            title={
              preventSleepActive ? t('terminal.preventSleepOn') : t('terminal.preventSleepOff')
            }
            aria-label={
              preventSleepActive ? t('terminal.preventSleepOn') : t('terminal.preventSleepOff')
            }
            aria-pressed={preventSleepActive}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              dispatchCommand('terminal.togglePreventSleep', {
                paneId,
                sessionId: tab.terminalSessionId ?? undefined,
              })
            }
          >
            {preventSleepActive ? '☀' : '☾'}
          </button>
        )}

        {canPopoutWt && tab.terminalSessionId && (
          <button
            type="button"
            className="qt-icon-btn"
            title={t('terminal.popoutWtHint')}
            aria-label={t('terminal.popoutWtHint')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              dispatchCommand('terminal.popoutWt', {
                paneId,
                sessionId: tab.terminalSessionId ?? undefined,
              })
            }
          >
            ↗
          </button>
        )}

        {hasAnyTerminal && (
          <button
            type="button"
            className="qt-icon-btn qt-icon-btn--danger"
            title={t('pane.killTerminalHint')}
            aria-label={t('pane.killTerminalHint')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => dispatchCommand('terminal.killActive', { paneId })}
          >
            ■
          </button>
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
