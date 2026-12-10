import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConflictPolicy, DirListing, ExternalDragEffect, FileEntry } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import {
  buildFlattenedTreeRows,
  deduplicateAncestorPaths,
  deriveFavoriteLabel,
  findFavoriteIndexByPath,
  getParentDirPath,
  isPathFavorited,
  normalizeWinPathKey,
  resolveCreateTargetDir,
  type DropOperation,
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
import { FavoriteModal, type FavoriteModalState } from './FavoriteModal';
import { FileTable } from './FileTable';
import { InlineFileViewer } from './InlineFileViewer';
import { SelectionActionBar } from './SelectionActionBar';
import { useExplorerActions } from './useExplorerActions';
import { useExplorerSelection } from './useExplorerSelection';
import { useExplorerTree } from './useExplorerTree';
import { useFavoritesActions } from './useFavoritesActions';
import { usePointerFileDrag } from './usePointerFileDrag';
import './explorer.css';

interface PendingDropConflict {
  sources: string[];
  destDir: string;
  operation: DropOperation;
  conflictCount: number;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
  'image',
]);

function isEditableOrDialogTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[role="dialog"], .qt-explorer-modal-backdrop'));
}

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
  const fsRefreshSeq = useExplorerStore((s) => s.fsRefreshSeq);
  const fsRefreshDirs = useExplorerStore((s) => s.fsRefreshDirs);
  const setCutPaths = useExplorerStore((s) => s.setCutPaths);
  const clearCutPaths = useExplorerStore((s) => s.clearCutPaths);
  const toggleShowHiddenFiles = useExplorerStore((s) => s.toggleShowHiddenFiles);
  const notifyDirsChanged = useExplorerStore((s) => s.notifyDirsChanged);

  const activeFileDrag = useUiStore((s) => s.activeFileDrag);
  const externalDropHover = useUiStore((s) => s.externalDropHover);
  const activeModal = useUiStore((s) => s.activeModal);

  const focusedPaneId = useLayoutStore((s) => s.focusedPaneId);
  const setTabPath = useLayoutStore((s) => s.setTabPath);
  const navigateBack = useLayoutStore((s) => s.navigateBack);
  const navigateForward = useLayoutStore((s) => s.navigateForward);
  const isFocused = focusedPaneId === paneId;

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
  const [favoriteModal, setFavoriteModal] = useState<FavoriteModalState | null>(null);
  const [pendingDrop, setPendingDrop] = useState<PendingDropConflict | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const watchId = `${paneId}:${tab.id}`;

  const {
    expandedPaths,
    loadingPaths,
    childrenByPath,
    toggleExpand,
    expandFolder,
    collapseFolder,
    refreshExpandedFolders,
  } = useExplorerTree({
    api,
    isLiveBackend,
    rootPath: tab.path,
    showHiddenFiles,
    onError: setErrorMsg,
  });

  const expandedPathsRef = useRef(expandedPaths);
  expandedPathsRef.current = expandedPaths;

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
        await refreshExpandedFolders();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    },
    [api, isLiveBackend, paneId, refreshExpandedFolders, setTabPath, showHiddenFiles, tab.id, tab.path],
  );

  const loadDirectoryRef = useRef(loadDirectory);
  loadDirectoryRef.current = loadDirectory;

  // Reset navigation-scoped UI whenever active tab or workspace path changes.
  useEffect(() => {
    setRenamingPath(null);
    setEditingAddress(false);
    setFilterQuery('');
    setFilterOpen(false);
    setViewingEntry(null);
  }, [tab.id, tab.path]);

  // Load directory listing when path or hidden-file visibility changes.
  useEffect(() => {
    void loadDirectory(tab.path);
  }, [tab.path, showHiddenFiles, loadDirectory]);

  // Subscribe to OS directory watcher (depends only on path/watchId — never torn down on renders).
  useEffect(() => {
    if (!isLiveBackend) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void api.explorerWatchDir(watchId, tab.path).catch(() => {});
    void api
      .onFsDirChanged((evt) => {
        if (active && evt.watchId === watchId) {
          void loadDirectoryRef.current(tab.path);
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
  }, [api, isLiveBackend, tab.path, watchId]);

  // Cross-pane refresh bus (e.g. after internal or external drag-and-drop).
  useEffect(() => {
    if (fsRefreshSeq === 0 || !isLiveBackend) return;
    if (fsRefreshDirs.includes('*')) {
      void loadDirectoryRef.current(tab.path);
      return;
    }
    const normalizedTargets = new Set(fsRefreshDirs.map(normalizeWinPathKey));
    const currentKey = normalizeWinPathKey(tab.path);
    if (normalizedTargets.has(currentKey)) {
      void loadDirectoryRef.current(tab.path);
      return;
    }
    for (const expanded of expandedPathsRef.current) {
      if (normalizedTargets.has(normalizeWinPathKey(expanded))) {
        void loadDirectoryRef.current(tab.path);
        return;
      }
    }
  }, [fsRefreshDirs, fsRefreshSeq, isLiveBackend, tab.path]);

  const visibleRows = useMemo(
    () =>
      buildFlattenedTreeRows({
        rootPath: tab.path,
        rootEntries: listing?.entries ?? [],
        childrenByPath,
        expandedPaths,
        loadingPaths,
        sortField,
        sortOrder,
        foldersFirst,
        filterQuery,
      }),
    [
      childrenByPath,
      expandedPaths,
      filterQuery,
      foldersFirst,
      listing,
      loadingPaths,
      sortField,
      sortOrder,
      tab.path,
    ],
  );

  const selection = useExplorerSelection({ rootPath: tab.path, rows: visibleRows });
  const { handleRowSelect, removePathsFromChecks } = selection;
  const cutPathSet = useMemo(() => new Set(cutPaths.map((p) => p.toLowerCase())), [cutPaths]);

  const handleItemCreated = useCallback(
    (targetDir: string) => {
      if (normalizeWinPathKey(targetDir) !== normalizeWinPathKey(tab.path)) {
        expandFolder(targetDir);
      }
      notifyDirsChanged([targetDir]);
    },
    [expandFolder, notifyDirsChanged, tab.path],
  );

  const actions = useExplorerActions({
    api,
    isLiveBackend,
    currentPath: tab.path,
    listing,
    selectedEntries: selection.effectiveActionEntries,
    onReload: loadDirectory,
    onError: setErrorMsg,
    onItemsRemoved: removePathsFromChecks,
    onItemCreated: handleItemCreated,
    setCutPaths,
    clearCutPaths,
  });

  // Keep DOM focus synchronized with logical focusedPaneId on keyboard navigation,
  // mode/tab/zoom switches, and global modal dismissal.
  useEffect(() => {
    if (!isFocused || activeModal !== null) return;
    const container = containerRef.current;
    if (!container) return;

    if (
      actions.createRequest ||
      favoriteModal ||
      actions.pendingPaste ||
      pendingDrop ||
      actions.pendingPermDelete
    ) {
      return;
    }

    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLElement && container.contains(activeEl)) {
      const tag = activeEl.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        activeEl.isContentEditable ||
        Boolean(activeEl.closest('.qt-viewer')) ||
        activeEl === container
      ) {
        return;
      }
    }

    if (viewingEntry) {
      const viewerTextarea = container.querySelector<HTMLTextAreaElement>('.qt-viewer__textarea');
      if (viewerTextarea) {
        viewerTextarea.focus({ preventScroll: true });
        return;
      }
      const viewerRoot = container.querySelector<HTMLElement>('.qt-viewer');
      if (viewerRoot) {
        viewerRoot.focus({ preventScroll: true });
        return;
      }
    }

    if (filterOpen && filterInputRef.current) {
      filterInputRef.current.focus({ preventScroll: true });
      return;
    }

    container.focus({ preventScroll: true });
  }, [
    activeModal,
    actions.createRequest,
    actions.pendingPaste,
    actions.pendingPermDelete,
    favoriteModal,
    filterOpen,
    isFocused,
    pendingDrop,
    tab.id,
    viewingEntry,
  ]);

  const restoreFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      if (container.querySelector('[role="dialog"], .qt-explorer-modal-backdrop')) {
        return;
      }
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        container.contains(active) &&
        isEditableOrDialogTarget(active)
      ) {
        return;
      }
      container.focus({ preventScroll: true });
    });
  }, []);

  const favActions = useFavoritesActions({ api, isLiveBackend, onError: setErrorMsg });

  const executeDrop = useCallback(
    async (sources: string[], destDir: string, operation: DropOperation, policy: ConflictPolicy) => {
      if (!isLiveBackend || sources.length === 0) return;
      try {
        const res =
          operation === 'move'
            ? await api.explorerMoveItems(sources, destDir, policy)
            : await api.explorerCopyItems(sources, destDir, policy);
        if (operation === 'move') {
          removePathsFromChecks(sources);
        }
        if (res.failed.length > 0) {
          setErrorMsg(res.failed[0]?.error.detail ?? res.failed[0]?.error.messageKey ?? 'Drop failed');
        }
        const changedDirs = [destDir, ...sources.map(getParentDirPath)];
        notifyDirsChanged(changedDirs);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    },
    [api, isLiveBackend, notifyDirsChanged, removePathsFromChecks],
  );

  const handleDropToExplorer = useCallback(
    (sources: string[], destDir: string, operation: DropOperation) => {
      if (!isLiveBackend || sources.length === 0) return;
      void api
        .explorerListDir(destDir, true)
        .then((destListing) => {
          const existing = new Set(destListing.entries.map((e) => e.name.toLowerCase()));
          const conflictCount = sources.filter((src) => {
            const base = src.split(/[\\/]/).pop()?.toLowerCase() ?? '';
            return Boolean(base) && existing.has(base);
          }).length;
          if (conflictCount > 0) {
            setPendingDrop({ sources, destDir, operation, conflictCount });
          } else {
            void executeDrop(sources, destDir, operation, 'rename');
          }
        })
        .catch(() => {
          void executeDrop(sources, destDir, operation, 'rename');
        });
    },
    [api, executeDrop, isLiveBackend],
  );

  const handleExternalDragFinished = useCallback(
    (sources: string[], effect: ExternalDragEffect) => {
      if (effect === 'move') {
        removePathsFromChecks(sources);
      }
      if (effect !== 'cancelled') {
        notifyDirsChanged(['*']);
      }
    },
    [notifyDirsChanged, removePathsFromChecks],
  );

  const { startRowPointerDrag } = usePointerFileDrag({
    api,
    isLiveBackend,
    paneId,
    onDropToExplorer: handleDropToExplorer,
    onExternalDragFinished: handleExternalDragFinished,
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
      handleRowSelect(index, entry, {
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
      });
      containerRef.current?.focus();
    },
    [handleRowSelect, openInlineViewer],
  );

  const handleRowPointerDown = useCallback(
    (entry: FileEntry, event: React.PointerEvent<HTMLDivElement>) => {
      const dragPaths = selection.checkedPaths.has(entry.path)
        ? selection.effectiveActionEntries.map((e) => e.path)
        : selection.selectedPaths.has(entry.path)
          ? deduplicateAncestorPaths(Array.from(selection.selectedPaths))
          : [entry.path];
      startRowPointerDrag(entry, dragPaths, event);
    },
    [
      selection.checkedPaths,
      selection.effectiveActionEntries,
      selection.selectedPaths,
      startRowPointerDrag,
    ],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      viewingEntry ||
      editingAddress ||
      renamingPath ||
      actions.createRequest ||
      favoriteModal ||
      actions.pendingPaste ||
      pendingDrop ||
      actions.pendingPermDelete ||
      e.nativeEvent.isComposing
    ) {
      return;
    }
    if (
      document.activeElement === filterInputRef.current ||
      isEditableOrDialogTarget(e.target) ||
      isEditableOrDialogTarget(document.activeElement)
    ) {
      return;
    }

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
          expandFolder(focusedRow.entry.path);
        } else if (selection.focusedIndex + 1 < visibleRows.length) {
          selection.moveSelection(selection.focusedIndex + 1, false);
        }
      }
    } else if (e.key === 'ArrowLeft' && focusedRow) {
      e.preventDefault();
      if (focusedRow.entry.kind === 'directory' && focusedRow.isExpanded) {
        collapseFolder(focusedRow.entry.path);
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
    }
  };

  const currentFavoritedIndex = findFavoriteIndexByPath(favorites, tab.path);
  const dropHoverFolderPath =
    activeFileDrag && activeFileDrag.hoverPaneId === paneId && activeFileDrag.operation !== 'invalid'
      ? activeFileDrag.hoverFolderRowPath
      : externalDropHover.paneId === paneId
        ? externalDropHover.folderRowPath
        : null;
  const dropHoverCrumbOrFavDir =
    activeFileDrag &&
    activeFileDrag.hoverPaneId === paneId &&
    activeFileDrag.operation !== 'invalid' &&
    (activeFileDrag.hoverElementKind === 'crumb' || activeFileDrag.hoverElementKind === 'favorite')
      ? activeFileDrag.hoverTargetDir
      : null;

  const contextFavoritePath =
    contextMenu?.targetEntry?.kind === 'directory'
      ? contextMenu.targetEntry.path
      : contextMenu && contextMenu.targetEntry === null
        ? tab.path
        : null;
  const contextTargetFavorited = contextFavoritePath
    ? isPathFavorited(favorites, contextFavoritePath)
    : false;

  return (
    <div
      ref={containerRef}
      className="qt-explorer"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <DriveBar
        drives={drives}
        favorites={favorites}
        currentPath={tab.path}
        dropHoverTargetDir={dropHoverCrumbOrFavDir}
        onNavigate={navigateTo}
        onAddFavorite={() =>
          setFavoriteModal({
            mode: 'add',
            initialLabel: deriveFavoriteLabel(tab.path),
            initialPath: tab.path,
          })
        }
        onEditFavorite={(index) => {
          const fav = favorites[index];
          if (fav) {
            setFavoriteModal({
              mode: 'edit',
              index,
              initialLabel: fav.label,
              initialPath: fav.path,
            });
          }
        }}
        onDeleteFavorite={(index) => favActions.remove(index)}
        onReorderFavorite={(from, to) => favActions.reorder(from, to)}
        t={t}
      />

      <AddressBar
        path={tab.path}
        canBack={tab.historyIndex > 0}
        canForward={tab.historyIndex < tab.history.length - 1}
        canUp={Boolean(listing?.parentPath)}
        showHidden={showHiddenFiles}
        isFavorited={currentFavoritedIndex >= 0}
        dropHoverTargetDir={dropHoverCrumbOrFavDir}
        editing={editingAddress}
        onStartEdit={() => setEditingAddress(true)}
        onCancelEdit={() => {
          setEditingAddress(false);
          restoreFocus();
        }}
        onNavigate={navigateTo}
        onBack={handleBack}
        onForward={handleForward}
        onUp={() => {
          if (listing?.parentPath) navigateTo(listing.parentPath);
        }}
        onRefresh={() => void loadDirectory(tab.path)}
        onToggleHidden={toggleShowHiddenFiles}
        onToggleFavorite={() => {
          if (currentFavoritedIndex >= 0) {
            const fav = favorites[currentFavoritedIndex];
            if (fav) {
              setFavoriteModal({
                mode: 'edit',
                index: currentFavoritedIndex,
                initialLabel: fav.label,
                initialPath: fav.path,
              });
            }
          } else {
            favActions.add({ label: deriveFavoriteLabel(tab.path), path: tab.path });
          }
        }}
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
            dropHoverFolderPath={dropHoverFolderPath}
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
            onToggleExpand={toggleExpand}
            onOpenInlineViewer={openInlineViewer}
            onRowClick={handleRowClick}
            onRowDoubleClick={openEntry}
            onRowPointerDown={handleRowPointerDown}
            onRowContextMenu={(entry, event) => {
              event.preventDefault();
              if (entry && !selection.selectedPaths.has(entry.path)) {
                selection.setSelectedPaths(new Set([entry.path]));
              }
              setContextMenu({ x: event.clientX, y: event.clientY, targetEntry: entry });
            }}
            onCommitRename={(entry, newName) => {
              setRenamingPath(null);
              void actions.commitRename(entry, newName);
              restoreFocus();
            }}
            onCancelRename={() => {
              setRenamingPath(null);
              restoreFocus();
            }}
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
          isFavoriteTarget={Boolean(contextFavoritePath)}
          isTargetAlreadyFavorited={contextTargetFavorited}
          onClose={() => {
            setContextMenu(null);
            restoreFocus();
          }}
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
          onToggleFavoriteTarget={() => {
            if (!contextFavoritePath) return;
            if (contextTargetFavorited) {
              favActions.removeByPath(contextFavoritePath);
            } else {
              favActions.add({
                label: deriveFavoriteLabel(contextFavoritePath),
                path: contextFavoritePath,
              });
            }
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
          onNewFolder={() =>
            actions.setCreateRequest({
              kind: 'folder',
              targetDir: resolveCreateTargetDir(contextMenu.targetEntry, tab.path),
            })
          }
          onNewFile={() =>
            actions.setCreateRequest({
              kind: 'file',
              targetDir: resolveCreateTargetDir(contextMenu.targetEntry, tab.path),
            })
          }
          onRevealInOs={() => {
            if (!isLiveBackend) return;
            const target = contextMenu.targetEntry?.path ?? tab.path;
            void api.explorerRevealInOs(target).catch((e) => setErrorMsg(String(e)));
          }}
          t={t}
        />
      )}

      {favoriteModal && (
        <FavoriteModal
          state={favoriteModal}
          onSave={(entry) => {
            if (favoriteModal.mode === 'edit' && favoriteModal.index !== undefined) {
              favActions.update(favoriteModal.index, entry);
            } else {
              favActions.add(entry);
            }
            setFavoriteModal(null);
            restoreFocus();
          }}
          onDelete={
            favoriteModal.mode === 'edit' && favoriteModal.index !== undefined
              ? () => {
                  favActions.remove(favoriteModal.index!);
                  setFavoriteModal(null);
                  restoreFocus();
                }
              : undefined
          }
          onCancel={() => {
            setFavoriteModal(null);
            restoreFocus();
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
            restoreFocus();
          }}
          onCancel={() => {
            actions.setPendingPaste(null);
            restoreFocus();
          }}
          t={t}
        />
      )}

      {pendingDrop && (
        <ConflictModal
          conflictCount={pendingDrop.conflictCount}
          onResolve={(policy) => {
            const job = pendingDrop;
            setPendingDrop(null);
            if (job) void executeDrop(job.sources, job.destDir, job.operation, policy);
            restoreFocus();
          }}
          onCancel={() => {
            setPendingDrop(null);
            restoreFocus();
          }}
          t={t}
        />
      )}

      {actions.pendingPermDelete && (
        <ConfirmDeleteModal
          count={actions.pendingPermDelete.length}
          onConfirm={() => {
            void actions.confirmPermanentDelete();
            restoreFocus();
          }}
          onCancel={() => {
            actions.setPendingPermDelete(null);
            restoreFocus();
          }}
          t={t}
        />
      )}

      {actions.createRequest && (
        <CreateItemModal
          kind={actions.createRequest.kind}
          targetDir={actions.createRequest.targetDir}
          onSubmit={(name) => {
            void actions.submitCreateItem(name);
            requestAnimationFrame(() => containerRef.current?.focus());
          }}
          onCancel={() => {
            actions.setCreateRequest(null);
            requestAnimationFrame(() => containerRef.current?.focus());
          }}
          t={t}
        />
      )}
    </div>
  );
}
