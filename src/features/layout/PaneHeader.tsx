import { dispatchCommand } from '@/domain/commands';
import type { PaneId, PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';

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
  const isTerminal = tab.activeView === 'terminal';
  const hasHiddenTerminal = !isTerminal && tab.terminalSessionId !== null;

  return (
    <div className="qt-pane-header">
      <div className="qt-pane-header__left">
        <span className="qt-pane-index">{paneIndex}</span>
        <button
          type="button"
          className={`qt-pane-mode-btn ${isTerminal ? 'qt-pane-mode-btn--terminal' : ''}`}
          title={t('pane.toggleModeHint')}
          onClick={() => dispatchCommand('pane.toggleMode', { paneId })}
        >
          {hasHiddenTerminal && <span className="qt-status-dot" />}
          <span>{isTerminal ? t('pane.modeTerminal') : t('pane.modeExplorer')}</span>
        </button>

        <span className="qt-pane-path" title={tab.path}>
          {isTerminal ? `${tab.shellProfileId} · ${tab.path}` : tab.path}
        </span>

        {tab.elevated && (
          <span className="qt-elevated-pill">{t('pane.elevatedBadge')}</span>
        )}
      </div>

      <div className="qt-pane-header__right">
        <button
          type="button"
          className={`qt-icon-btn ${tab.syncLocked ? 'qt-icon-btn--active' : ''}`}
          title={tab.syncLocked ? t('pane.syncLocked') : t('pane.syncUnlocked')}
          onClick={() => dispatchCommand('sync.toggleLock', { paneId })}
        >
          {tab.syncLocked ? '🔒' : '⇄'}
        </button>

        <button
          type="button"
          className={`qt-icon-btn ${tab.keepAliveOnSwitch ? 'qt-icon-btn--active' : ''}`}
          title={tab.keepAliveOnSwitch ? t('pane.keepAliveOn') : t('pane.keepAliveOff')}
          onClick={() => onToggleKeepAlive(paneId)}
        >
          {tab.keepAliveOnSwitch ? '●' : '○'}
        </button>

        <button
          type="button"
          className={`qt-icon-btn ${isZoomed ? 'qt-icon-btn--active' : ''}`}
          title={isZoomed ? t('pane.zoomOut') : t('pane.zoomIn')}
          onClick={() => dispatchCommand('pane.toggleZoom', { paneId })}
        >
          {isZoomed ? '⤡' : '⤢'}
        </button>
      </div>
    </div>
  );
}
