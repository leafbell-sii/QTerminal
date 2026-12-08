import { useCallback, useEffect, useRef } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { ExternalDragEffect, FileEntry } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import {
  resolveDragTargetOutcome,
  type DropOperation,
} from '@/domain/explorer';
import type { PaneId } from '@/domain/layout';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useUiStore, type ActiveFileDrag } from '@/stores/uiStore';

const DRAG_THRESHOLD_PX = 5;

interface UsePointerFileDragParams {
  api: BackendApi;
  isLiveBackend: boolean;
  paneId: PaneId;
  onDropToExplorer: (sources: string[], destDir: string, operation: DropOperation) => void;
  onExternalDragFinished: (sources: string[], effect: ExternalDragEffect) => void;
}

interface HitTarget {
  hoverPaneId: PaneId | null;
  hoverPaneView: 'explorer' | 'terminal' | null;
  hoverTargetDir: string | null;
  hoverFolderRowPath: string | null;
  hoverElementKind: ActiveFileDrag['hoverElementKind'];
}

function resolveHitTarget(clientX: number, clientY: number): HitTarget {
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) {
    return {
      hoverPaneId: null,
      hoverPaneView: null,
      hoverTargetDir: null,
      hoverFolderRowPath: null,
      hoverElementKind: null,
    };
  }

  const paneEl = el.closest<HTMLElement>('[data-pane-id]');
  const hoverPaneId = paneEl?.dataset.paneId ?? null;
  const viewAttr = paneEl?.dataset.viewMode;
  const hoverPaneView: 'explorer' | 'terminal' | null =
    viewAttr === 'terminal' ? 'terminal' : viewAttr === 'explorer' ? 'explorer' : null;

  const favEl = el.closest<HTMLElement>('[data-favorite-path]');
  if (favEl?.dataset.favoritePath) {
    return {
      hoverPaneId,
      hoverPaneView: 'explorer',
      hoverTargetDir: favEl.dataset.favoritePath,
      hoverFolderRowPath: null,
      hoverElementKind: 'favorite',
    };
  }

  const crumbEl = el.closest<HTMLElement>('[data-crumb-path]');
  if (crumbEl?.dataset.crumbPath) {
    return {
      hoverPaneId,
      hoverPaneView: 'explorer',
      hoverTargetDir: crumbEl.dataset.crumbPath,
      hoverFolderRowPath: null,
      hoverElementKind: 'crumb',
    };
  }

  const folderEl = el.closest<HTMLElement>('[data-folder-path]');
  if (folderEl?.dataset.folderPath) {
    return {
      hoverPaneId,
      hoverPaneView: 'explorer',
      hoverTargetDir: folderEl.dataset.folderPath,
      hoverFolderRowPath: folderEl.dataset.folderPath,
      hoverElementKind: 'folder',
    };
  }

  if (hoverPaneId && hoverPaneView === 'terminal') {
    return {
      hoverPaneId,
      hoverPaneView: 'terminal',
      hoverTargetDir: null,
      hoverFolderRowPath: null,
      hoverElementKind: 'terminal',
    };
  }

  if (hoverPaneId && hoverPaneView === 'explorer') {
    const pane = useLayoutStore.getState().panes[hoverPaneId];
    const activeTab = getActiveTab(pane);
    return {
      hoverPaneId,
      hoverPaneView: 'explorer',
      hoverTargetDir: activeTab?.path ?? null,
      hoverFolderRowPath: null,
      hoverElementKind: 'pane',
    };
  }

  return {
    hoverPaneId: null,
    hoverPaneView: null,
    hoverTargetDir: null,
    hoverFolderRowPath: null,
    hoverElementKind: null,
  };
}

function autoScrollViewportNearEdge(clientX: number, clientY: number) {
  const el = document.elementFromPoint(clientX, clientY);
  const viewport = el?.closest<HTMLElement>('.qt-explorer-viewport');
  if (!viewport) return;
  const rect = viewport.getBoundingClientRect();
  const edge = 28;
  if (clientY < rect.top + edge) {
    viewport.scrollTop -= 12;
  } else if (clientY > rect.bottom - edge) {
    viewport.scrollTop += 12;
  }
}

export function usePointerFileDrag({
  api,
  isLiveBackend,
  paneId,
  onDropToExplorer,
  onExternalDragFinished,
}: UsePointerFileDragParams) {
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const startRowPointerDrag = useCallback(
    (entry: FileEntry, paths: string[], event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || event.altKey || paths.length === 0) return;

      const target = event.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, select')) return;

      cleanupRef.current?.();

      const startX = event.clientX;
      const startY = event.clientY;
      let dragging = false;
      let outboundStarted = false;
      let lastX = startX;
      let lastY = startY;
      let ctrlKey = event.ctrlKey;
      let shiftKey = event.shiftKey;

      const finishSession = () => {
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('keydown', onKeyChange, true);
        window.removeEventListener('keyup', onKeyChange, true);
        window.removeEventListener('blur', onCancel);
        document.documentElement.removeEventListener('pointerleave', onDocumentLeave);
        cleanupRef.current = null;
        if (dragging) {
          useUiStore.getState().setActiveFileDrag(null);
        }
      };

      const updateDragState = (x: number, y: number, ctrl: boolean, shift: boolean) => {
        const hit = resolveHitTarget(x, y);
        const operation = resolveDragTargetOutcome(paths, hit.hoverPaneView, hit.hoverTargetDir, {
          ctrlKey: ctrl,
          shiftKey: shift,
        });
        useUiStore.getState().setActiveFileDrag({
          sourcePaneId: paneId,
          paths,
          primaryLabel: entry.name,
          cursorX: x,
          cursorY: y,
          ctrlKey: ctrl,
          shiftKey: shift,
          hoverPaneId: hit.hoverPaneId,
          hoverPaneView: hit.hoverPaneView,
          hoverTargetDir: hit.hoverTargetDir,
          hoverFolderRowPath: hit.hoverFolderRowPath,
          hoverElementKind: hit.hoverElementKind,
          operation,
          outboundStarted: false,
        });
      };

      const triggerOutboundOleDrag = () => {
        if (!isLiveBackend || outboundStarted) return;
        outboundStarted = true;
        finishSession();
        void api
          .explorerStartExternalDrag(paths)
          .then((res) => {
            onExternalDragFinished(paths, res.effect);
          })
          .catch(() => {
            onExternalDragFinished(paths, 'cancelled');
          });
      };

      const onPointerMove = (e: PointerEvent) => {
        if ((e.buttons & 1) === 0) {
          finishSession();
          return;
        }
        lastX = e.clientX;
        lastY = e.clientY;
        ctrlKey = e.ctrlKey;
        shiftKey = e.shiftKey;

        if (!dragging) {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
            return;
          }
          dragging = true;
        }

        const nearOutside =
          e.clientX <= 1 ||
          e.clientY <= 1 ||
          e.clientX >= window.innerWidth - 2 ||
          e.clientY >= window.innerHeight - 2;
        if (nearOutside && isLiveBackend) {
          triggerOutboundOleDrag();
          return;
        }

        autoScrollViewportNearEdge(e.clientX, e.clientY);
        updateDragState(e.clientX, e.clientY, ctrlKey, shiftKey);
      };

      const onDocumentLeave = (e: PointerEvent) => {
        if (dragging && (e.buttons & 1) !== 0 && isLiveBackend) {
          triggerOutboundOleDrag();
        }
      };

      const onKeyChange = (e: KeyboardEvent) => {
        if (!dragging) return;
        if (e.type === 'keydown' && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finishSession();
          return;
        }
        ctrlKey = e.ctrlKey;
        shiftKey = e.shiftKey;
        updateDragState(lastX, lastY, ctrlKey, shiftKey);
      };

      const onPointerUp = (e: PointerEvent) => {
        const wasDragging = dragging;
        const wasOutbound = outboundStarted;
        finishSession();
        if (!wasDragging || wasOutbound) return;

        const hit = resolveHitTarget(e.clientX, e.clientY);
        const outcome = resolveDragTargetOutcome(paths, hit.hoverPaneView, hit.hoverTargetDir, {
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
        });

        if (outcome === 'insert_path' && hit.hoverPaneId) {
          dispatchCommand('terminal.insertPaths', { paneId: hit.hoverPaneId, paths });
        } else if ((outcome === 'move' || outcome === 'copy') && hit.hoverTargetDir) {
          onDropToExplorer(paths, hit.hoverTargetDir, outcome);
        }
      };

      const onCancel = () => {
        finishSession();
      };

      cleanupRef.current = finishSession;
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onCancel, true);
      window.addEventListener('keydown', onKeyChange, true);
      window.addEventListener('keyup', onKeyChange, true);
      window.addEventListener('blur', onCancel);
      document.documentElement.addEventListener('pointerleave', onDocumentLeave);
    },
    [api, isLiveBackend, onDropToExplorer, onExternalDragFinished, paneId],
  );

  return { startRowPointerDrag };
}
