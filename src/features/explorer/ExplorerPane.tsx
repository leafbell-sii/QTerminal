import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DirListing, FileEntry } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import {
  buildFlattenedTreeRows,
  isValidExplorerDropTarget,
  resolveExplorerDropOperation,
  type SortField,
  type SortOrder,
} from '@/domain/explorer';
import type { PaneId, PaneTab } from '@/domain/layout';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useExplorerStore } from '@/stores/explorerStore';
import { useLayoutStore } from '@/stores/layoutStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useUiStore } from '@/stores/uiStore';
import { AddressBar } from './AddressBar';
import { ContextMenu, type ContextMenuState } from './ContextMenu';
import { DriveBar } from './DriveBar';
import { ConfirmDeleteModal, ConflictModal, CreateItemModal } from './ExplorerModals';
import { FileTable } from './FileTable';
import { InlineFileViewer } from './InlineFileViewer';
import { SelectionActionBar } from './SelectionActionBar';
import { useExplorerActions } from './useExplorerActions';
import { useExplorerSelection } from './useExplorerSelection';
import { useExplorerTree } from './useExplorerTree';
import './explorer.css';

const INTERNAL_DRAG_MIME = 'application/x-qterminal-paths';

interface ExplorerPaneProps {
  paneId: PaneId;
  tab: PaneTab;
  t: Translator;
}

export function ExplorerPane({ paneId, tab, t }: ExplorerPaneProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();

  const theme = useSettingsStore((s) => s.theme);
  const drives = useExplorerStore((s) => s.drives);
  const favorites = useExplorerStore((s) => s.favorites);
  const cutPaths = useExplorerStore((s) => s.cutPaths);
  const showHiddenFiles = useExplorerStore((s) => s.showHiddenFiles);
  const enableFileColorCoding = useExplorerStore((s) => s.enableFileColorCoding);
  const foldersFirst = useExplorerStore((s) => s.foldersFirst);
  const colorRules = useExplorerStore((s) => s.colorRules);
  const setCutPaths = useExplorerStore((s) => s.setCutPaths);
  const clearCutPaths = useExplorerStore((s) => s.clearCutPaths);
  const toggleShowHiddenFiles = useExplorerStore((s) => s.toggleShowHiddenFiles);

  const setTabPath = useLayoutStore((s) => s.setTabPath);
  const navigateBack = useLayoutStore((s) => s.navigateBack);
  const navigateForward = useLayoutStore((s) => s.navigateForward);

  const [listing, setListing] = useState<DirListing | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [filterQuery, setFilterQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [viewingEntry, setViewingEntry] = useState<FileEntry | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const watchId = `${paneId}:${tab.id}`;

  const tree = useExplorerTree({
    api,
    isLiveBackend,
    rootPath: tab.path,
    showHiddenFiles,
    onError: setErrorMsg,
  });

  const loadDirectory = useCallback(
    async (targetPath: string) => {
      if (!isLiveBackend) {
        setListing(null);
        setErrorMsg(null);
        return;
      }
      try {
        const res = await api.explorerListDir(targetPath, showHiddenFiles);
        setListing(res);
        setErrorMsg(null);
        if (res.path !== tab.path) {
          setTabPath(paneId, res.path, tab.id);
        }
        await tree.refreshExpandedFolders();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    },
    [api, isLiveBackend, paneId, setTabPath, showHiddenFiles, tab.id, tab.path, tree],
  );

  useEffect(() => {
    setRenamingPath(null);
    setFilterQuery('');
    setFilterOpen(false);
    setViewingEntry(null);
    void loadDirectory(tab.path);
  }, [tab.path, showHiddenFiles, loadDirectory]);

  useEffect(() => {
    if (!isLiveBackend) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void api.explorerWatchDir(watchId, tab.path).catch(() => {});
    void api
      .onFsDirChanged((evt) => {
        if (active && evt.watchId === watchId) {
          void loadDirectory(tab.path);
        }
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });

    return () => {
      active = false;
      unlisten?.();
      void api.explorerUnwatchDir(watchId).catch(() => {});
    };
  }, [api, isLiveBackend, loadDirectory, tab.path, watchId]);

  const visibleRows = useMemo(
    () =>
      buildFlattenedTreeRows({
        rootPath: tab.path,
        rootEntries: listing?.entries ?? [],
        childrenByPath: tree.childrenByPath,
        expandedPaths: tree.expandedPaths,
        loadingPaths: tree.loadingPaths,
        sortField,
        sortOrder,
        foldersFirst,
        filterQuery,
      }),
    [
      filterQuery,
      foldersFirst,
      listing,
      sortField,
      sortOrder,
      tab.path,
      tree.childrenByPath,
      tree.expandedPaths,
      tree.loadingPaths,
    ],
  );

  const selection = useExplorerSelection({ rootPath: tab.path, rows: visibleRows });
  const cutPathSet = useMemo(() => new Set(cutPaths.map((p) => p.toLowerCase())), [cutPaths]);

  const actions = useExplorerActions({
    api,
    isLiveBackend,
    currentPath: tab.path,
    listing,
    selectedEntries: selection.effectiveActionEntries,
    onReload: loadDirectory,
    onError: setErrorMsg,
    onItemsRemoved: selection.removePathsFromChecks,
    setCutPaths,
    clearCutPaths,
  });

  const syncTerminalIfLive = useCallback(
    (nextPath: string) => {
      if (!isLiveBackend || tab.syncLocked) return;
      const sessionId = tab.terminalSessionId;
      if (!sessionId || sessionId.startsWith('pending-')) return;
      void api
        .terminalSyncCd(sessionId, nextPath, false)
        .then((res) => {
          if (res.applied) {
            useLayoutStore.getState().setTabPendingSyncPath(paneId, tab.id, null);
          } else if (res.reason === 'busy_foreground') {
            useLayoutStore.getState().setTabPendingSyncPath(paneId, tab.id, nextPath);
          }
        })
        .catch(() => {});
    },
    [api, isLiveBackend, paneId, tab.id, tab.syncLocked, tab.terminalSessionId],
  );

  const navigateTo = useCallback(
    (nextPath: string) => {
      setViewingEntry(null);
      setTabPath(paneId, nextPath, tab.id);
      syncTerminalIfLive(nextPath);
    },
    [paneId, setTabPath, syncTerminalIfLive, tab.id],
  );

  const handleBack = useCallback(() => {
    setViewingEntry(null);
    navigateBack(paneId, tab.id);
    const updated = useLayoutStore
      .getState()
      .panes[paneId]?.tabs.find((item) => item.id === tab.id);
    if (updated) syncTerminalIfLive(updated.path);
  }, [navigateBack, paneId, syncTerminalIfLive, tab.id]);

  const handleForward = useCallback(() => {
    setViewingEntry(null);
    navigateForward(paneId, tab.id);
    const updated = useLayoutStore
      .getState()
      .panes[paneId]?.tabs.find((item) => item.id === tab.id);
    if (updated) syncTerminalIfLive(updated.path);
  }, [navigateForward, paneId, syncTerminalIfLive, tab.id]);

  const handleDropToDir = useCallback(
    (destDir: string, event: React.DragEvent<HTMLDivElement>) => {
      useUiStore.getState().setDropHoverPaneId(null);
      let sources: string[] = [];
      const raw = event.dataTransfer.getData(INTERNAL_DRAG_MIME);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            sources = parsed.filter((p): p is string => typeof p === 'string');
          }
        } catch {
          // Fallback to uiStore
        }
      }
      if (sources.length === 0) {
        sources = useUiStore.getState().internalDragPaths ?? [];
      }
      useUiStore.getState().setInternalDragPaths(null);
      if (!isLiveBackend || sources.length === 0) return;

      const op = resolveExplorerDropOperation(sources, destDir, {
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
      });
      if (!isValidExplorerDropTarget(sources, destDir, op)) return;

      const run =
        op === 'move'
          ? api.explorerMoveItems(sources, destDir, 'rename')
          : api.explorerCopyItems(sources, destDir, 'rename');
      void run
        .then(() => {
          if (op === 'move') selection.removePathsFromChecks(sources);
          return loadDirectory(tab.path);
        })
        .catch((err) => setErrorMsg(err instanceof Error ? err.message : String(err)));
    },
    [api, isLiveBackend, loadDirectory, selection, tab.path],
  );

  const openEntry = useCallback(
    (entry: FileEntry) => {
      if (entry.kind === 'directory') {
        navigateTo(entry.path);
      } else if (isLiveBackend) {
        void api.explorerOpenDefault(entry.path).catch((e) => setErrorMsg(String(e)));
      }
    },
    [api, isLiveBackend, navigateTo],
  );

  const openInlineViewer = useCallback((entry: FileEntry) => {
    if (entry.kind !== 'directory') {
      setViewingEntry(entry);
    }
  }, []);

  const handleRowClick = useCallback(
    (index: number, entry: FileEntry, event: React.MouseEvent) => {
      if (event.altKey && entry.kind !== 'directory') {
        event.preventDefault();
        openInlineViewer(entry);
        return;
      }
      selection.handleRowSelect(index, entry, {
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
      });
      containerRef.current?.focus();
    },
    [openInlineViewer, selection],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (viewingEntry || editingAddress || renamingPath || e.nativeEvent.isComposing) return;
    if (document.activeElement === filterInputRef.current) return;

    if (e.ctrlKey && !e.altKey && !e.shiftKey) {
      if (e.code === 'KeyL') {
        e.preventDefault();
        setEditingAddress(true);
        return;
      }
      if (e.code === 'KeyA') {
        e.preventDefault();
        selection.setSelectedPaths(new Set(visibleRows.map((r) => r.entry.path)));
        return;
      }
      if (e.code === 'KeyC') {
        e.preventDefault();
        void actions.copyOrCut('copy');
        return;
      }
      if (e.code === 'KeyX') {
        e.preventDefault();
        void actions.copyOrCut('cut');
        return;
      }
      if (e.code === 'KeyV') {
        e.preventDefault();
        void actions.requestPaste();
        return;
      }
    }

    const focusedRow = visibleRows[selection.focusedIndex];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selection.moveSelection(selection.focusedIndex + 1, e.shiftKey);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selection.moveSelection(selection.focusedIndex <= 0 ? 0 : selection.focusedIndex - 1, e.shiftKey);
    } else if (e.key === 'ArrowRight' && focusedRow) {
      e.preventDefault();
      if (focusedRow.entry.kind === 'directory') {
        if (!focusedRow.isExpanded) {
          tree.expandFolder(focusedRow.entry.path);
        } else if (selection.focusedIndex + 1 < visibleRows.length) {
          selection.moveSelection(selection.focusedIndex + 1, false);
        }
      }
    } else if (e.key === 'ArrowLeft' && focusedRow) {
      e.preventDefault();
      if (focusedRow.entry.kind === 'directory' && focusedRow.isExpanded) {
        tree.collapseFolder(focusedRow.entry.path);
      } else if (focusedRow.depth > 0) {
        const parentIdx = visibleRows.findIndex((r) => r.entry.path === focusedRow.parentPath);
        if (parentIdx >= 0) selection.moveSelection(parentIdx, false);
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      selection.moveSelection(0, e.shiftKey);
    } else if (e.key === 'End') {
      e.preventDefault();
      selection.moveSelection(visibleRows.length - 1, e.shiftKey);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      selection.moveSelection(selection.focusedIndex + 15, e.shiftKey);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      selection.moveSelection(selection.focusedIndex - 15, e.shiftKey);
    } else if (e.key === 'Enter' && selection.selectedEntries.length === 1 && selection.selectedEntries[0]) {
      e.preventDefault();
      openEntry(selection.selectedEntries[0]);
    } else if (e.key === 'Backspace' && listing?.parentPath) {
      e.preventDefault();
      navigateTo(listing.parentPath);
    } else if (e.key === 'F2' && selection.selectedEntries.length === 1 && selection.selectedEntries[0]) {
      e.preventDefault();
      setRenamingPath(selection.selectedEntries[0].path);
    } else if (e.key === 'Delete' && selection.effectiveActionEntries.length > 0) {
      e.preventDefault();
      void actions.requestDelete(e.shiftKey);
    } else if (e.key === 'F5') {
      e.preventDefault();
      void loadDirectory(tab.path);
    } else if (e.key === 'Escape' && filterOpen) {
      e.preventDefault();
      setFilterQuery('');
      setFilterOpen(false);
    } else if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1 && e.key.trim()) {
      e.preventDefault();
      setFilterOpen(true);
      setFilterQuery((prev) => prev + e.key);
      requestAnimationFrame(() => filterInputRef.current?.focus());
    }
  };

  return (
    <div
      ref={containerRef}
      className="qt-explorer"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragOver={(e) => {
        if (
          e.dataTransfer.types.includes(INTERNAL_DRAG_MIME) ||
          useUiStore.getState().internalDragPaths !== null
        ) {
          e.preventDefault();
          useUiStore.getState().setDropHoverPaneId(paneId);
        }
      }}
      onDragLeave={() => {
        if (useUiStore.getState().dropHoverPaneId === paneId) {
          useUiStore.getState().setDropHoverPaneId(null);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        handleDropToDir(tab.path, e);
      }}
    >
      <DriveBar
        drives={drives}
        favorites={favorites}
        currentPath={tab.path}
        onNavigate={navigateTo}
      />

      <AddressBar
        path={tab.path}
        canBack={tab.historyIndex > 0}
        canForward={tab.historyIndex < tab.history.length - 1}
        canUp={Boolean(listing?.parentPath)}
        showHidden={showHiddenFiles}
        editing={editingAddress}
        onStartEdit={() => setEditingAddress(true)}
        onCancelEdit={() => setEditingAddress(false)}
        onNavigate={navigateTo}
        onBack={handleBack}
        onForward={handleForward}
        onUp={() => {
          if (listing?.parentPath) navigateTo(listing.parentPath);
        }}
        onRefresh={() => void loadDirectory(tab.path)}
        onToggleHidden={toggleShowHiddenFiles}
        t={t}
      />

      {viewingEntry ? (
        <InlineFileViewer
          entry={viewingEntry}
          api={api}
          isLiveBackend={isLiveBackend}
          onClose={() => {
            setViewingEntry(null);
            requestAnimationFrame(() => containerRef.current?.focus());
          }}
          onSaved={() => void loadDirectory(tab.path)}
          onOpenExternal={(filePath) => {
            if (isLiveBackend) {
              void api.explorerOpenDefault(filePath).catch((e) => setErrorMsg(String(e)));
            }
          }}
          t={t}
        />
      ) : (
        <>
          {!isLiveBackend && (
            <div className="qt-explorer-error-banner">{t('explorer.previewNotice')}</div>
          )}
          {errorMsg && (
            <div className="qt-explorer-error-banner">
              <span>{errorMsg}</span>
              <button
                type="button"
                className="qt-explorer-nav-btn"
                onClick={() => setErrorMsg(null)}
              >
                ✕
              </button>
            </div>
          )}

          <SelectionActionBar
            checkedCount={selection.checkedEntries.length}
            onCopy={() => void actions.copyOrCut('copy')}
            onCut={() => void actions.copyOrCut('cut')}
            onDeleteTrash={() => void actions.requestDelete(false)}
            onDeletePermanent={() => void actions.requestDelete(true)}
            onClear={selection.clearChecks}
            t={t}
          />

          <FileTable
            rows={visibleRows}
            selectedPaths={selection.selectedPaths}
            checkedPaths={selection.checkedPaths}
            allVisibleChecked={selection.allVisibleChecked}
            someVisibleChecked={selection.someVisibleChecked}
            cutPathSet={cutPathSet}
            sortField={sortField}
            sortOrder={sortOrder}
            theme={theme}
            enableFileColorCoding={enableFileColorCoding}
            colorRules={colorRules}
            renamingPath={renamingPath}
            focusedIndex={selection.focusedIndex}
            onSortChange={(field) => {
              if (sortField === field) {
                setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
              } else {
                setSortField(field);
                setSortOrder('asc');
              }
            }}
            onToggleCheck={selection.toggleCheck}
            onToggleCheckAll={selection.toggleCheckAllVisible}
            onToggleExpand={tree.toggleExpand}
            onOpenInlineViewer={openInlineViewer}
            onRowClick={handleRowClick}
            onRowDoubleClick={openEntry}
            onRowContextMenu={(entry, event) => {
              event.preventDefault();
              if (entry && !selection.selectedPaths.has(entry.path)) {
                selection.setSelectedPaths(new Set([entry.path]));
              }
              setContextMenu({ x: event.clientX, y: event.clientY, targetEntry: entry });
            }}
            onRowDragStart={(entry, event) => {
              const dragPaths = selection.checkedPaths.has(entry.path)
                ? selection.effectiveActionEntries.map((e) => e.path)
                : selection.selectedPaths.has(entry.path)
                  ? Array.from(selection.selectedPaths)
                  : [entry.path];
              event.dataTransfer.setData(INTERNAL_DRAG_MIME, JSON.stringify(dragPaths));
              event.dataTransfer.effectAllowed = 'copyMove';
              useUiStore.getState().setInternalDragPaths(dragPaths);
            }}
            onRowDragEnd={() => {
              useUiStore.getState().setInternalDragPaths(null);
              useUiStore.getState().setDropHoverPaneId(null);
            }}
            onFolderDrop={(folderPath, event) => {
              handleDropToDir(folderPath, event);
            }}
            onCommitRename={(entry, newName) => {
              setRenamingPath(null);
              void actions.commitRename(entry, newName);
            }}
            onCancelRename={() => setRenamingPath(null)}
            t={t}
          />

          {filterOpen && (
            <div className="qt-explorer-filterbar">
              <input
                ref={filterInputRef}
                className="qt-explorer-filterbar__input"
                value={filterQuery}
                placeholder={t('explorer.filterPlaceholder')}
                onChange={(e) => setFilterQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setFilterQuery('');
                    setFilterOpen(false);
                    containerRef.current?.focus();
                  }
                }}
              />
            </div>
          )}

          <div className="qt-explorer-footer">
            <span>{t('explorer.itemsCount', { count: visibleRows.length })}</span>
            {selection.checkedEntries.length > 0 ? (
              <span>{t('explorer.checkedCount', { count: selection.checkedEntries.length })}</span>
            ) : (
              selection.selectedEntries.length > 0 && (
                <span>
                  {t('explorer.selectedCount', { count: selection.selectedEntries.length })}
                </span>
              )
            )}
          </div>
        </>
      )}

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          actionTargetCount={selection.effectiveActionEntries.length}
          canRename={Boolean(contextMenu.targetEntry)}
          onClose={() => setContextMenu(null)}
          onOpen={() => {
            if (contextMenu.targetEntry) openEntry(contextMenu.targetEntry);
          }}
          onOpenInlineViewer={() => {
            if (contextMenu.targetEntry) openInlineViewer(contextMenu.targetEntry);
          }}
          onOpenTerminalHere={() => {
            const dir =
              contextMenu.targetEntry?.kind === 'directory'
                ? contextMenu.targetEntry.path
                : tab.path;
            setTabPath(paneId, dir, tab.id);
            dispatchCommand('pane.toggleMode', { paneId });
          }}
          onCopy={() => void actions.copyOrCut('copy')}
          onCut={() => void actions.copyOrCut('cut')}
          onPaste={() => void actions.requestPaste()}
          onCopyPath={() => {
            const p = contextMenu.targetEntry?.path ?? tab.path;
            void navigator.clipboard?.writeText(p).catch(() => {});
          }}
          onRename={() => {
            if (contextMenu.targetEntry) setRenamingPath(contextMenu.targetEntry.path);
          }}
          onDelete={(permanent) => void actions.requestDelete(permanent)}
          onNewFolder={() => actions.setCreateKind('folder')}
          onNewFile={() => actions.setCreateKind('file')}
          onRevealInOs={() => {
            if (!isLiveBackend) return;
            const target = contextMenu.targetEntry?.path ?? tab.path;
            void api.explorerRevealInOs(target).catch((e) => setErrorMsg(String(e)));
          }}
          t={t}
        />
      )}

      {actions.pendingPaste && (
        <ConflictModal
          conflictCount={actions.pendingPaste.conflictCount}
          onResolve={(policy) => {
            const job = actions.pendingPaste;
            actions.setPendingPaste(null);
            if (job) void actions.executePaste(job.sources, job.effect, policy);
          }}
          onCancel={() => actions.setPendingPaste(null)}
          t={t}
        />
      )}

      {actions.pendingPermDelete && (
        <ConfirmDeleteModal
          count={actions.pendingPermDelete.length}
          onConfirm={() => void actions.confirmPermanentDelete()}
          onCancel={() => actions.setPendingPermDelete(null)}
          t={t}
        />
      )}

      {actions.createKind && (
        <CreateItemModal
          kind={actions.createKind}
          onSubmit={(name) => void actions.submitCreateItem(name)}
          onCancel={() => actions.setCreateKind(null)}
          t={t}
        />
      )}
    </div>
  );
}
