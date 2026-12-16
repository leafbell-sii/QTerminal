import { useMemo, useRef, type ReactNode } from 'react';
import { collectPaneIds, type LayoutNode, type PaneId, type PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { PaneContainer } from './PaneContainer';
import { Splitter } from './Splitter';
import './layout.css';

interface SplitNodeViewProps {
  workspaceId?: string;
  isActiveWorkspace: boolean;
  node: LayoutNode;
  paneOrderMap: ReadonlyMap<PaneId, number>;
  canClosePane: boolean;
  onResize: (splitId: string, ratio: number) => void;
  onReset: (splitId: string) => void;
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  renderSessionListPane?: (
    paneId: PaneId,
    paneIndex: number,
    isZoomed: boolean,
    onHeaderContextMenu: (event: React.MouseEvent) => void,
  ) => ReactNode;
  t: Translator;
}

function SplitNodeView({
  workspaceId,
  isActiveWorkspace,
  node,
  paneOrderMap,
  canClosePane,
  onResize,
  onReset,
  renderPaneBody,
  renderSessionListPane,
  t,
}: SplitNodeViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  if (node.type === 'leaf') {
    const paneIndex = paneOrderMap.get(node.paneId) ?? 1;
    return (
      <PaneContainer
        workspaceId={workspaceId}
        isActiveWorkspace={isActiveWorkspace}
        paneId={node.paneId}
        paneIndex={paneIndex}
        canClosePane={canClosePane}
        renderPaneBody={renderPaneBody}
        renderSessionListPane={renderSessionListPane}
        t={t}
      />
    );
  }

  const firstBasis = `${(node.ratio * 100).toFixed(4)}%`;
  const secondBasis = `${((1 - node.ratio) * 100).toFixed(4)}%`;

  return (
    <div
      ref={containerRef}
      className={`qt-split qt-split--${node.direction}`}
      data-split-id={node.id}
    >
      <div className="qt-split__branch" style={{ flexBasis: firstBasis }}>
        <SplitNodeView
          workspaceId={workspaceId}
          isActiveWorkspace={isActiveWorkspace}
          node={node.first}
          paneOrderMap={paneOrderMap}
          canClosePane={canClosePane}
          onResize={onResize}
          onReset={onReset}
          renderPaneBody={renderPaneBody}
          renderSessionListPane={renderSessionListPane}
          t={t}
        />
      </div>

      <Splitter
        splitId={node.id}
        direction={node.direction}
        containerRef={containerRef}
        onResize={onResize}
        onReset={onReset}
      />

      <div className="qt-split__branch" style={{ flexBasis: secondBasis }}>
        <SplitNodeView
          workspaceId={workspaceId}
          isActiveWorkspace={isActiveWorkspace}
          node={node.second}
          paneOrderMap={paneOrderMap}
          canClosePane={canClosePane}
          onResize={onResize}
          onReset={onReset}
          renderPaneBody={renderPaneBody}
          renderSessionListPane={renderSessionListPane}
          t={t}
        />
      </div>
    </div>
  );
}

export interface SplitTreeRendererProps {
  workspaceId?: string;
  isActiveWorkspace?: boolean;
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  renderSessionListPane?: (
    paneId: PaneId,
    paneIndex: number,
    isZoomed: boolean,
    onHeaderContextMenu: (event: React.MouseEvent) => void,
  ) => ReactNode;
  t: Translator;
}

export function SplitTreeRenderer({
  workspaceId,
  isActiveWorkspace = true,
  renderPaneBody,
  renderSessionListPane,
  t,
}: SplitTreeRendererProps) {
  const root = useLayoutStore((state) => {
    if (!workspaceId) return state.root;
    return state.workspaces.find((w) => w.id === workspaceId)?.root ?? state.root;
  });
  const zoomedPaneId = useLayoutStore((state) => {
    if (!workspaceId) return state.zoomedPaneId;
    return state.workspaces.find((w) => w.id === workspaceId)?.zoomedPaneId ?? null;
  });
  const setSplitRatio = useLayoutStore((state) => state.setSplitRatio);
  const resetSplitRatio = useLayoutStore((state) => state.resetSplitRatio);

  const handleResize = (splitId: string, ratio: number) => setSplitRatio(splitId, ratio, workspaceId);
  const handleReset = (splitId: string) => resetSplitRatio(splitId, workspaceId);

  const paneOrderMap = useMemo(() => {
    const map = new Map<PaneId, number>();
    collectPaneIds(root).forEach((id, index) => {
      map.set(id, index + 1);
    });
    return map;
  }, [root]);

  const canClosePane = paneOrderMap.size > 1;

  if (zoomedPaneId && paneOrderMap.has(zoomedPaneId)) {
    return (
      <div className="qt-split-root qt-split-root--zoomed">
        <PaneContainer
          workspaceId={workspaceId}
          isActiveWorkspace={isActiveWorkspace}
          paneId={zoomedPaneId}
          paneIndex={paneOrderMap.get(zoomedPaneId) ?? 1}
          canClosePane={canClosePane}
          renderPaneBody={renderPaneBody}
          renderSessionListPane={renderSessionListPane}
          t={t}
        />
      </div>
    );
  }

  return (
    <div className="qt-split-root">
      <SplitNodeView
        workspaceId={workspaceId}
        isActiveWorkspace={isActiveWorkspace}
        node={root}
        paneOrderMap={paneOrderMap}
        canClosePane={canClosePane}
        onResize={handleResize}
        onReset={handleReset}
        renderPaneBody={renderPaneBody}
        renderSessionListPane={renderSessionListPane}
        t={t}
      />
    </div>
  );
}
