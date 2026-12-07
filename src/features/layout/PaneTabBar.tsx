import { dispatchCommand } from '@/domain/commands';
import type { PaneId, PaneTab, TabId } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';

interface PaneTabBarProps {
  paneId: PaneId;
  tabs: readonly PaneTab[];
  activeTabId: TabId;
  onSelectTab: (paneId: PaneId, tabId: TabId) => void;
  t: Translator;
}

function getTabLabel(tab: PaneTab): string {
  if (tab.activeView === 'terminal') {
    return tab.shellProfileId;
  }
  const normalized = tab.path.replace(/[\\/]+$/, '');
  if (!normalized || normalized.endsWith(':')) {
    return `${normalized || 'C:'}\\`;
  }
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] || tab.path;
}

export function PaneTabBar({ paneId, tabs, activeTabId, onSelectTab, t }: PaneTabBarProps) {
  return (
    <div className="qt-pane-tabbar" role="tablist">
      <div className="qt-pane-tabbar__tabs">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const hasHiddenTerminal =
            tab.activeView === 'explorer' && tab.terminalSessionId !== null;

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`qt-pane-tab ${isActive ? 'qt-pane-tab--active' : ''}`}
              onClick={() => onSelectTab(paneId, tab.id)}
              title={tab.path}
            >
              {hasHiddenTerminal && (
                <span
                  className="qt-status-dot"
                  title={t('pane.runningBackground')}
                  aria-label={t('pane.runningBackground')}
                />
              )}
              {tab.elevated && (
                <span className="qt-elevated-badge" title={t('pane.elevatedBadge')}>
                  ⚡
                </span>
              )}
              <span className="qt-pane-tab__label">{getTabLabel(tab)}</span>
              <button
                type="button"
                className="qt-pane-tab__close"
                aria-label={t('pane.closeTab')}
                title={t('pane.closeTab')}
                onClick={(event) => {
                  event.stopPropagation();
                  dispatchCommand('tab.close', { paneId, tabId: tab.id });
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="qt-pane-tabbar__add"
        aria-label={t('pane.newTab')}
        title={t('pane.newTab')}
        onClick={(event) => {
          event.stopPropagation();
          dispatchCommand('tab.new', { paneId });
        }}
      >
        +
      </button>
    </div>
  );
}
