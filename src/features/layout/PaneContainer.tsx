import type { ReactNode } from 'react';
import type { PaneId, PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';
import { PaneHeader } from './PaneHeader';
import { PaneTabBar } from './PaneTabBar';

interface PaneContainerProps {
  paneId: PaneId;
  paneIndex: number;
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  t: Translator;
}

export function PaneContainer({ paneId, paneIndex, renderPaneBody, t }: PaneContainerProps) {
  const pane = useLayoutStore((state) => state.panes[paneId]);
  const focusedPaneId = useLayoutStore((state) => state.focusedPaneId);
  const zoomedPaneId = useLayoutStore((state) => state.zoomedPaneId);
  const focusPane = useLayoutStore((state) => state.focusPane);
  const selectTab = useLayoutStore((state) => state.selectTab);
  const toggleKeepAlive = useLayoutStore((state) => state.toggleKeepAlive);
  const isDropHover = useUiStore(
    (state) =>
      (state.activeFileDrag?.hoverPaneId === paneId &&
        state.activeFileDrag.operation !== 'invalid') ||
      state.externalDropHover.paneId === paneId,
  );

  const activeTab = getActiveTab(pane);
  if (!pane || !activeTab) {
    return null;
  }

  const isFocused = focusedPaneId === paneId;
  const isZoomed = zoomedPaneId === paneId;
  const isTerminal = activeTab.activeView === 'terminal';

  return (
    <section
      className={`qt-pane ${isFocused ? 'qt-pane--focused' : ''} ${isDropHover ? 'qt-pane--drop-target' : ''}`}
      data-pane-id={paneId}
      data-view-mode={activeTab.activeView}
      onPointerDown={() => focusPane(paneId)}
    >
      <PaneTabBar
        paneId={paneId}
        tabs={pane.tabs}
        activeTabId={pane.activeTabId}
        onSelectTab={selectTab}
        t={t}
      />

      <PaneHeader
        paneId={paneId}
        paneIndex={paneIndex}
        tab={activeTab}
        isZoomed={isZoomed}
        onToggleKeepAlive={toggleKeepAlive}
        t={t}
      />

      <div className={`qt-pane-body ${isTerminal ? 'qt-pane-body--terminal' : ''}`}>
        {renderPaneBody?.(paneId, activeTab) ?? (
          <div className="qt-pane-placeholder">
            <div className="qt-pane-placeholder__mode">
              {isTerminal ? `${activeTab.shellProfileId}>` : activeTab.path}
            </div>
            <div className="qt-pane-placeholder__desc">
              {isTerminal ? t('pane.terminalPlaceholder') : t('pane.explorerPlaceholder')}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
