import { useMemo, useRef, type ReactNode } from 'react';
import { collectPaneIds, type LayoutNode, type PaneId, type PaneTab } from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { PaneContainer } from './PaneContainer';
import { Splitter } from './Splitter';
import './layout.css';

interface SplitNodeViewProps {
  node: LayoutNode;
  paneOrderMap: ReadonlyMap<PaneId, number>;
  onResize: (splitId: string, ratio: number) => void;
  onReset: (splitId: string) => void;
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  t: Translator;
}

function SplitNodeView({
  node,
  paneOrderMap,
  onResize,
  onReset,
  renderPaneBody,
  t,
}: SplitNodeViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  if (node.type === 'leaf') {
    const paneIndex = paneOrderMap.get(node.paneId) ?? 1;
    return (
      <PaneContainer
        paneId={node.paneId}
        paneIndex={paneIndex}
        renderPaneBody={renderPaneBody}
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
          node={node.first}
          paneOrderMap={paneOrderMap}
          onResize={onResize}
          onReset={onReset}
          renderPaneBody={renderPaneBody}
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
          node={node.second}
          paneOrderMap={paneOrderMap}
          onResize={onResize}
          onReset={onReset}
          renderPaneBody={renderPaneBody}
          t={t}
        />
      </div>
    </div>
  );
}

export interface SplitTreeRendererProps {
  renderPaneBody?: (paneId: PaneId, tab: PaneTab) => ReactNode;
  t: Translator;
}

export function SplitTreeRenderer({ renderPaneBody, t }: SplitTreeRendererProps) {
  const root = useLayoutStore((state) => state.root);
  const zoomedPaneId = useLayoutStore((state) => state.zoomedPaneId);
  const setSplitRatio = useLayoutStore((state) => state.setSplitRatio);
  const resetSplitRatio = useLayoutStore((state) => state.resetSplitRatio);

  const paneOrderMap = useMemo(() => {
    const map = new Map<PaneId, number>();
    collectPaneIds(root).forEach((id, index) => {
      map.set(id, index + 1);
    });
    return map;
  }, [root]);

  if (zoomedPaneId && paneOrderMap.has(zoomedPaneId)) {
    return (
      <div className="qt-split-root qt-split-root--zoomed">
        <PaneContainer
          paneId={zoomedPaneId}
          paneIndex={paneOrderMap.get(zoomedPaneId) ?? 1}
          renderPaneBody={renderPaneBody}
          t={t}
        />
      </div>
    );
  }

  return (
    <div className="qt-split-root">
      <SplitNodeView
        node={root}
        paneOrderMap={paneOrderMap}
        onResize={setSplitRatio}
        onReset={resetSplitRatio}
        renderPaneBody={renderPaneBody}
        t={t}
      />
    </div>
  );
}
