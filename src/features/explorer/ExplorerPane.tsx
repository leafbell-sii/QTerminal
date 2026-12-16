import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConflictPolicy, DirListing, ExternalDragEffect, FileEntry } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import {
  buildFlattenedTreeRows,
  deduplicateAncestorPaths,
  deriveFavoriteLabel,
  getParentDirPath,
  isItemPinned,
  isPathFavorited,
  normalizeWinPathKey,
  resolveCreateTargetDir,
  resolveSortForDir,
  resolveViewModeForDir,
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
import { ExplorerFilterBar } from './ExplorerFilterBar';
import { ConfirmDeleteModal, ConflictModal, CreateItemModal } from './ExplorerModals';
import { FavoriteAddPopover } from './FavoriteAddPopover';
import { FavoritesPopover } from './FavoritesPopover';
import { FileGrid } from './FileGrid';
import { FileTable } from './FileTable';
import { InlineFileViewer } from './InlineFileViewer';
import { SelectionActionBar } from './SelectionActionBar';
import { useDirPreferencesActions } from './useDirPreferencesActions';
import { useExplorerActions } from './useExplorerActions';
import { useExplorerGitStatus } from './useExplorerGitStatus';
import { isEditableOrDialogTarget, useExplorerKeyboard } from './useExplorerKeyboard';
import { useExplorerSelection } from './useExplorerSelection';
import { useExplorerTree } from './useExplorerTree';
import { useFavoritesActions } from './useFavoritesActions';
import { usePinnedItemsActions } from './usePinnedItemsActions';
import { usePointerFileDrag } from './usePointerFileDrag';
import './explorer.css';

interface PendingDropConflict {
  sources: string[];
  destDir: string;
  operation: DropOperation;
  conflictCount: number;
}

interface ViewingState {
  entry: FileEntry;
  initialMarkdownMode: 'preview' | 'edit';
}

interface ExplorerPaneProps {
  workspaceId?: string;
  isActiveWorkspace?: boolean;
  paneId: PaneId;
  tab: PaneTab;
  t: Translator;
}

export function ExplorerPane({
  workspaceId,
  isActiveWorkspace = true,
  paneId,
  tab,
  t,
}: ExplorerPaneProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();

  const theme = useSettingsStore((s) => s.theme);
  const drives = useExplorerStore((s) => s.drives);
  const favorites = useExplorerStore((s) => s.favorites);
  const prioritizePinnedItems = useExplorerStore((s) => s.prioritizePinnedItems);
  const pinnedItemsByDir = useExplorerStore((s) => s.pinnedItemsByDir);
  const cutPaths = useExplorerStore((s) => s.cutPaths);
  const showHiddenFiles = useExplorerStore((s) => s.showHiddenFiles);
  const enableFileColorCoding = useExplorerStore((s) => s.enableFileColorCoding);
  const foldersFirst = useExplorerStore((s) => s.foldersFirst);
  const knownDownloadsPath = useExplorerStore((s) => s.knownDownloadsPath);
  const defaultSortField = useExplorerStore((s) => s.defaultSortField);
  const defaultSortOrder = useExplorerStore((s) => s.defaultSortOrder);
  const sortByDir = useExplorerStore((s) => s.sortByDir);
  const defaultViewMode = useExplorerStore((s) => s.defaultViewMode);
  const viewModeByDir = useExplorerStore((s) => s.viewModeByDir);
  const colorRules = useExplorerStore((s) => s.colorRules);
  const fsRefreshSeq = useExplorerStore((s) => s.fsRefreshSeq);
  const fsRefreshDirs = useExplorerStore((s) => s.fsRefreshDirs);
  const filterFocusRequest = useExplorerStore((s) => s.filterFocusRequest);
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
  const isFocused = isActiveWorkspace && focusedPaneId === paneId;

  const [listing, setListing] = useState<DirListing | null>(null);
  const [listingRefreshToken, setListingRefreshToken] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const resolvedSort = useMemo(
    () =>
      resolveSortForDir({
        dirPath: tab.path,
        sortByDir,
        knownDownloadsPath,
        defaultSortField,
        defaultSortOrder,
      }),
    [defaultSortField, defaultSortOrder, knownDownloadsPath, sortByDir, tab.path],
  );
  const sortField: SortField = resolvedSort.field;
  const sortOrder: SortOrder = resolvedSort.order;
  const viewMode = useMemo(
    () =>
      resolveViewModeForDir({
        dirPath: tab.path,
        viewModeByDir,
        defaultViewMode,
      }),
    [defaultViewMode, tab.path, viewModeByDir],
  );
  const [gridColumns, setGridColumns] = useState(4);
  const [filterQuery, setFilterQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterFocusTrigger, setFilterFocusTrigger] = useState(0);
  const [editingAddress, setEditingAddress] = useState(false);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [viewingState, setViewingState] = useState<ViewingState | null>(null);
  const viewingEntry = viewingState?.entry ?? null;
  const [favPopoverMode, setFavPopoverMode] = useState<'none' | 'add' | 'hub'>('none');
  const [pendingDrop, setPendingDrop] = useState<PendingDropConflict | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const watchId = `${workspaceId ?? 'ws-1'}:${paneId}:${tab.id}`;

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
        setListingRefreshToken((n) => n + 1);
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
    setViewingState(null);
  }, [tab.id, tab.path]);

  // Load directory listing when path or hidden-file visibility changes.
  useEffect(() => {
    void loadDirectory(tab.path);
  }, [tab.path, showHiddenFiles, loadDirectory]);

  // Subscribe to OS directory watcher only while this workspace tab is active.
  useEffect(() => {
    if (!isLiveBackend || !isActiveWorkspace) return;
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
  }, [api, isActiveWorkspace, isLiveBackend, tab.path, watchId]);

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

  const { gitLookup, gitBranch } = useExplorerGitStatus({
    api,
    isLiveBackend,
    isActiveWorkspace,
    dirPath: tab.path,
    listingRefreshToken,
  });

  const emptyExpandedPaths = useMemo(() => new Set<string>(), []);

  const visibleRows = useMemo(
    () =>
      buildFlattenedTreeRows({
        rootPath: tab.path,
        rootEntries: listing?.entries ?? [],
        childrenByPath,
        expandedPaths: viewMode === 'details' ? expandedPaths : emptyExpandedPaths,
        loadingPaths,
        sortField,
        sortOrder,
        foldersFirst,
        filterQuery,
        pinnedItemsByDir,
        prioritizePinned: prioritizePinnedItems,
      }),
    [
      childrenByPath,
      emptyExpandedPaths,
      expandedPaths,
      filterQuery,
      foldersFirst,
      listing,
      loadingPaths,
      pinnedItemsByDir,
      prioritizePinnedItems,
      sortField,
      sortOrder,
      tab.path,
      viewMode,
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

  const pinActions = usePinnedItemsActions({ api, isLiveBackend, onError: setErrorMsg });
  const dirPrefActions = useDirPreferencesActions({ api, isLiveBackend, onError: setErrorMsg });

  const handleItemsRemoved = useCallback(
    (paths: string[]) => {
      removePathsFromChecks(paths);
      pinActions.syncDelete(paths);
      dirPrefActions.syncDelete(paths);
    },
    [dirPrefActions, pinActions, removePathsFromChecks],
  );

  const handleItemsMoved = useCallback(
    (sourcePaths: readonly string[], destDir: string) => {
      pinActions.syncMove(sourcePaths, destDir);
      dirPrefActions.syncMove(sourcePaths, destDir);
    },
    [dirPrefActions, pinActions],
  );

  const handleItemRenamed = useCallback(
    (oldFullPath: string, newName: string) => {
      pinActions.syncRename(oldFullPath, newName);
      dirPrefActions.syncRename(oldFullPath, newName);
    },
    [dirPrefActions, pinActions],
  );

  const actions = useExplorerActions({
    api,
    isLiveBackend,
    currentPath: tab.path,
    listing,
    selectedEntries: selection.effectiveActionEntries,
    onReload: loadDirectory,
    onError: setErrorMsg,
    onItemsRemoved: handleItemsRemoved,
    onItemsMoved: handleItemsMoved,
    onItemRenamed: handleItemRenamed,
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
      favPopoverMode !== 'none' ||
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

    container.focus({ preventScroll: true });
  }, [
    activeModal,
    actions.createRequest,
    actions.pendingPaste,
    actions.pendingPermDelete,
    favPopoverMode,
    isFocused,
    pendingDrop,
    tab.id,
    viewingEntry,
  ]);

  // Open and auto-focus filter bar explicitly via Ctrl+Alt+F (explorer.openFilter).
  const lastFilterSeqRef = useRef(0);
  useEffect(() => {
    if (!isActiveWorkspace || !filterFocusRequest || filterFocusRequest.paneId !== paneId) return;
    if (filterFocusRequest.seq === lastFilterSeqRef.current) return;
    lastFilterSeqRef.current = filterFocusRequest.seq;

    if (
      activeModal !== null ||
      viewingEntry ||
      actions.createRequest ||
      favPopoverMode !== 'none' ||
      actions.pendingPaste ||
      pendingDrop ||
      actions.pendingPermDelete
    ) {
      return;
    }

    setFilterOpen(true);
    setFilterFocusTrigger((n) => n + 1);
  }, [
    activeModal,
    actions.createRequest,
    actions.pendingPaste,
    actions.pendingPermDelete,
    favPopoverMode,
    filterFocusRequest,
    isActiveWorkspace,
    paneId,
    pendingDrop,
    viewingEntry,
  ]);

  useEffect(() => {
    if (!filterOpen || filterFocusTrigger === 0) return;
    const input = filterInputRef.current;
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }, [filterFocusTrigger, filterOpen]);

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
          pinActions.syncMove(sources, destDir);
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
    [api, isLiveBackend, notifyDirsChanged, pinActions, removePathsFromChecks],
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
      setViewingState(null);
      setTabPath(paneId, nextPath, tab.id);
      syncTerminalIfLive(nextPath);
    },
    [paneId, setTabPath, syncTerminalIfLive, tab.id],
  );

  const handleBack = useCallback(() => {
    setViewingState(null);
    navigateBack(paneId, tab.id);
    const updated = useLayoutStore
      .getState()
      .panes[paneId]?.tabs.find((item) => item.id === tab.id);
    if (updated) syncTerminalIfLive(updated.path);
  }, [navigateBack, paneId, syncTerminalIfLive, tab.id]);

  const handleForward = useCallback(() => {
    setViewingState(null);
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

  const openInlineViewer = useCallback(
    (entry: FileEntry, initialMarkdownMode: 'preview' | 'edit' = 'preview') => {
      if (entry.kind !== 'directory') {
        setViewingState({ entry, initialMarkdownMode });
      }
    },
    [],
  );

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

  const handleTogglePinFocused = useCallback(() => {
    const targets =
      selection.effectiveActionEntries.length > 0
        ? selection.effectiveActionEntries
        : selection.focusedIndex >= 0 && selection.focusedIndex < visibleRows.length
          ? [visibleRows[selection.focusedIndex]!.entry]
          : [];
    if (targets.length === 0) return;
    pinActions.togglePinItemsBatch(
      targets.map((entry) => ({
        parentPath: getParentDirPath(entry.path) || tab.path,
        name: entry.name,
      })),
    );
  }, [pinActions, selection.effectiveActionEntries, selection.focusedIndex, tab.path, visibleRows]);

  const handleKeyDown = useExplorerKeyboard({
    disabled: Boolean(
      viewingState ||
        editingAddress ||
        renamingPath ||
        actions.createRequest ||
        favPopoverMode !== 'none' ||
        actions.pendingPaste ||
        pendingDrop ||
        actions.pendingPermDelete,
    ),
    filterOpen,
    gridColumns: viewMode === 'details' ? 0 : gridColumns,
    filterInputRef,
    visibleRows,
    focusedIndex: selection.focusedIndex,
    selectedEntries: selection.selectedEntries,
    effectiveActionCount: selection.effectiveActionEntries.length,
    parentPath: listing?.parentPath ?? null,
    onMoveSelection: selection.moveSelection,
    onSelectAll: () => selection.setSelectedPaths(new Set(visibleRows.map((r) => r.entry.path))),
    onExpandFolder: expandFolder,
    onCollapseFolder: collapseFolder,
    onOpenEntry: openEntry,
    onOpenInlineEditor: (entry) => openInlineViewer(entry, 'edit'),
    onTogglePinFocused: handleTogglePinFocused,
    onNavigateParent: navigateTo,
    onStartEditAddress: () => setEditingAddress(true),
    onStartRename: (path) => setRenamingPath(path),
    onCopy: () => void actions.copyOrCut('copy'),
    onCut: () => void actions.copyOrCut('cut'),
    onPaste: () => void actions.requestPaste(),
    onDelete: (permanent) => void actions.requestDelete(permanent),
    onRefresh: () => void loadDirectory(tab.path),
    onCloseFilter: () => {
      setFilterQuery('');
      setFilterOpen(false);
    },
  });

  const currentIsFavorited = isPathFavorited(favorites, tab.path);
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
  const contextPinTargets = contextMenu?.targetEntry
    ? selection.effectiveActionEntries.length > 0
      ? selection.effectiveActionEntries
      : [contextMenu.targetEntry]
    : [];
  const contextAllPinned =
    contextPinTargets.length > 0 &&
    contextPinTargets.every((entry) =>
      isItemPinned(pinnedItemsByDir, getParentDirPath(entry.path) || tab.path, entry.name),
    );

  return (
    <div
      ref={containerRef}
      className="qt-explorer"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <AddressBar
        drives={drives}
        path={tab.path}
        canBack={tab.historyIndex > 0}
        canForward={tab.historyIndex < tab.history.length - 1}
        canUp={Boolean(listing?.parentPath)}
        showHidden={showHiddenFiles}
        prioritizePinned={prioritizePinnedItems}
        viewMode={viewMode}
        isFavorited={currentIsFavorited}
        isFavoritesHubOpen={favPopoverMode === 'hub'}
        dropHoverTargetDir={dropHoverCrumbOrFavDir}
        gitBranch={gitBranch}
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
        onTogglePrioritizePinned={pinActions.togglePrioritizePinned}
        onViewModeChange={(nextMode) => dirPrefActions.setDirViewMode(tab.path, nextMode)}
        onToggleFavorite={() =>
          setFavPopoverMode((prev) => (prev === 'add' ? 'none' : 'add'))
        }
        onToggleFavoritesHub={() =>
          setFavPopoverMode((prev) => (prev === 'hub' ? 'none' : 'hub'))
        }
        popoverSlot={
          favPopoverMode === 'add' ? (
            <FavoriteAddPopover
              currentPath={tab.path}
              favorites={favorites}
              onSaveBookmark={favActions.saveBookmark}
              onUpdateBookmark={(nodeId, patch) => favActions.updateNode(nodeId, patch)}
              onCreateFolder={favActions.createFolder}
              onRemoveNode={favActions.removeNode}
              onClose={() => {
                setFavPopoverMode('none');
                restoreFocus();
              }}
              t={t}
            />
          ) : favPopoverMode === 'hub' ? (
            <FavoritesPopover
              drives={drives}
              favorites={favorites}
              currentPath={tab.path}
              onNavigate={navigateTo}
              onOpenInNewTab={(nextPath) => {
                useLayoutStore.getState().addTab(paneId, 'explorer', nextPath);
              }}
              onSaveBookmark={favActions.saveBookmark}
              onCreateFolder={favActions.createFolder}
              onUpdateNode={favActions.updateNode}
              onRemoveNode={favActions.removeNode}
              onMoveNode={favActions.moveNode}
              onClose={() => {
                setFavPopoverMode('none');
                restoreFocus();
              }}
              t={t}
            />
          ) : null
        }
        t={t}
      />

      {viewingState ? (
        <InlineFileViewer
          entry={viewingState.entry}
          initialMarkdownMode={viewingState.initialMarkdownMode}
          api={api}
          isLiveBackend={isLiveBackend}
          onClose={() => {
            setViewingState(null);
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

          {viewMode === 'details' ? (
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
              gitLookup={gitLookup}
              onSortChange={(field) => {
                const nextOrder: SortOrder =
                  sortField === field ? (sortOrder === 'asc' ? 'desc' : 'asc') : 'asc';
                dirPrefActions.setDirSort(tab.path, field, nextOrder);
              }}
              onToggleCheck={selection.toggleCheck}
              onToggleCheckAll={selection.toggleCheckAllVisible}
              onToggleExpand={toggleExpand}
              onTogglePin={pinActions.togglePinItem}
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
          ) : (
            <FileGrid
              rows={visibleRows}
              viewMode={viewMode}
              api={api}
              isLiveBackend={isLiveBackend}
              selectedPaths={selection.selectedPaths}
              checkedPaths={selection.checkedPaths}
              cutPathSet={cutPathSet}
              theme={theme}
              enableFileColorCoding={enableFileColorCoding}
              colorRules={colorRules}
              renamingPath={renamingPath}
              focusedIndex={selection.focusedIndex}
              dropHoverFolderPath={dropHoverFolderPath}
              gitLookup={gitLookup}
              onColumnsChange={setGridColumns}
              onToggleCheck={selection.toggleCheck}
              onTogglePin={pinActions.togglePinItem}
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
          )}

          {filterOpen && (
            <ExplorerFilterBar
              inputRef={filterInputRef}
              value={filterQuery}
              onChange={setFilterQuery}
              onClose={() => {
                setFilterQuery('');
                setFilterOpen(false);
                containerRef.current?.focus({ preventScroll: true });
              }}
              t={t}
            />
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
          canPinTarget={contextPinTargets.length > 0}
          isPinTargetPinned={contextAllPinned}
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
          onTogglePinTarget={() => {
            if (contextPinTargets.length === 0) return;
            pinActions.togglePinItemsBatch(
              contextPinTargets.map((entry) => ({
                parentPath: getParentDirPath(entry.path) || tab.path,
                name: entry.name,
              })),
            );
          }}
          onToggleFavoriteTarget={() => {
            if (!contextFavoritePath) return;
            if (contextTargetFavorited) {
              favActions.removeByPath(contextFavoritePath);
            } else {
              favActions.saveBookmark(null, {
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
