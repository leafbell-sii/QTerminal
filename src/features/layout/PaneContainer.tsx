import { useState, type ReactNode } from 'react';
import type { PaneId, PaneTab, TabId } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { PaneContextMenu, type PaneContextMenuState } from './PaneContextMenu';
import { PaneHeader } from './PaneHeader';
import { PaneTabBar } from './PaneTabBar';

interface PaneContainerProps {
  workspaceId?: string;
  isActiveWorkspace?: boolean;
  paneId: PaneId;
  paneIndex: number;
  canClosePane?: boolean;
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  renderSessionListPane?: (
    paneId: PaneId,
    paneIndex: number,
    isZoomed: boolean,
    onHeaderContextMenu: (event: React.MouseEvent) => void,
  ) => ReactNode;
  t: Translator;
}

export function PaneContainer({
  workspaceId,
  isActiveWorkspace = true,
  paneId,
  paneIndex,
  canClosePane = true,
  renderPaneBody,
  renderSessionListPane,
  t,
}: PaneContainerProps) {
  const pane = useLayoutStore((state) => {
    if (!workspaceId) return state.panes[paneId];
    return state.workspaces.find((w) => w.id === workspaceId)?.panes[paneId];
  });
  const focusedPaneId = useLayoutStore((state) => {
    if (!workspaceId) return state.focusedPaneId;
    return state.workspaces.find((w) => w.id === workspaceId)?.focusedPaneId ?? state.focusedPaneId;
  });
  const zoomedPaneId = useLayoutStore((state) => {
    if (!workspaceId) return state.zoomedPaneId;
    return state.workspaces.find((w) => w.id === workspaceId)?.zoomedPaneId ?? null;
  });
  const focusPane = useLayoutStore((state) => state.focusPane);
  const selectTab = useLayoutStore((state) => state.selectTab);
  const toggleKeepAlive = useLayoutStore((state) => state.toggleKeepAlive);
  const isDropHover = useUiStore(
    (state) =>
      isActiveWorkspace &&
      ((state.activeFileDrag?.hoverPaneId === paneId &&
        state.activeFileDrag.operation !== 'invalid') ||
        state.externalDropHover.paneId === paneId),
  );

  const [contextMenu, setContextMenu] = useState<PaneContextMenuState | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<TabId | null>(null);

  const activeTab = getActiveTab(pane);
  const activeTerminalSession = useTerminalStore((state) =>
    activeTab?.terminalSessionId ? state.sessions[activeTab.terminalSessionId] : undefined,
  );
  if (!pane || !activeTab) {
    return null;
  }
  const canPopoutActiveTerminal =
    Boolean(activeTab.terminalSessionId) &&
    !activeTab.terminalSessionId?.startsWith('pending-') &&
    activeTerminalSession?.status === 'running' &&
    activeTerminalSession?.persistent === true;

  const paneKind = pane.kind ?? 'normal';
  const isSessionList = paneKind === 'session_list';
  const isFocused = isActiveWorkspace && focusedPaneId === paneId;
  const isZoomed = zoomedPaneId === paneId;
  const isTerminal = !isSessionList && activeTab.activeView === 'terminal';

  const handleHeaderContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    focusPane(paneId, workspaceId);
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const handleTabContextMenu = (tab: PaneTab, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    focusPane(paneId, workspaceId);
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      targetTabId: tab.id,
      targetTabHasCustomTitle: Boolean(tab.customTitle?.trim()),
    });
  };

  return (
    <section
      className={`qt-pane ${isFocused ? 'qt-pane--focused' : ''} ${
        !isSessionList && isDropHover ? 'qt-pane--drop-target' : ''
      }`}
      data-pane-id={paneId}
      data-pane-kind={paneKind}
      data-view-mode={isSessionList ? 'session_list' : activeTab.activeView}
      onPointerDown={() => focusPane(paneId, workspaceId)}
    >
      {isSessionList ? (
        <div className="qt-pane-body qt-pane-body--sessions">
          {renderSessionListPane?.(paneId, paneIndex, isZoomed, handleHeaderContextMenu) ?? null}
        </div>
      ) : (
        <>
          <PaneTabBar
            paneId={paneId}
            tabs={pane.tabs}
            activeTabId={pane.activeTabId}
            renamingTabId={renamingTabId}
            onSelectTab={(pId, tId) => selectTab(pId, tId, workspaceId)}
            onStartRenameTab={(tId) => setRenamingTabId(tId)}
            onFinishRenameTab={() => setRenamingTabId(null)}
            onTabContextMenu={handleTabContextMenu}
            onContextMenu={handleHeaderContextMenu}
            t={t}
          />

          <PaneHeader
            workspaceId={workspaceId}
            paneId={paneId}
            paneIndex={paneIndex}
            tab={activeTab}
            isZoomed={isZoomed}
            onToggleKeepAlive={toggleKeepAlive}
            onContextMenu={handleHeaderContextMenu}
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
        </>
      )}

      {contextMenu && (
        <PaneContextMenu
          paneId={paneId}
          paneKind={paneKind}
          canClosePane={canClosePane}
          hasActiveTerminal={activeTab.terminalSessionId !== null}
          canPopoutTerminal={canPopoutActiveTerminal}
          isZoomed={isZoomed}
          menu={contextMenu}
          onRenameTab={(tabId) => setRenamingTabId(tabId)}
          onClose={() => setContextMenu(null)}
          t={t}
        />
      )}
    </section>
  );
}
