import { create } from 'zustand';
import type {
  DriveInfo,
  ExplorerViewMode,
  FavoriteNode,
  FileColorRule,
  SortField as ProtocolSortField,
  SortOrder as ProtocolSortOrder,
} from '@/contracts/generated';
import {
  DEFAULT_FAVORITE_NODES,
  DEFAULT_FILE_COLOR_RULES,
  type PinnedItemsByDir,
  type SortByDirMap,
  type ViewModeByDirMap,
} from '@/domain/explorer';

export type ExplorerFavorite = FavoriteNode;

interface ExplorerStoreState {
  drives: DriveInfo[];
  favorites: FavoriteNode[];
  prioritizePinnedItems: boolean;
  pinnedItemsByDir: PinnedItemsByDir;
  knownDownloadsPath: string | null;
  defaultSortField: ProtocolSortField;
  defaultSortOrder: ProtocolSortOrder;
  sortByDir: SortByDirMap;
  defaultViewMode: ExplorerViewMode;
  viewModeByDir: ViewModeByDirMap;
  cutPaths: string[];
  showHiddenFiles: boolean;
  enableFileColorCoding: boolean;
  foldersFirst: boolean;
  colorRules: FileColorRule[];
  fsRefreshSeq: number;
  fsRefreshDirs: string[];
  gitRefreshSeq: number;
  filterFocusRequest: { paneId: string; seq: number } | null;

  setDrives: (drives: DriveInfo[]) => void;
  setFavorites: (favorites: FavoriteNode[]) => void;
  setPrioritizePinnedItems: (enabled: boolean) => void;
  setPinnedItemsByDir: (pinnedItemsByDir: PinnedItemsByDir) => void;
  setKnownDownloadsPath: (path: string | null) => void;
  setDefaultSort: (field: ProtocolSortField, order: ProtocolSortOrder) => void;
  setFoldersFirst: (enabled: boolean) => void;
  setSortByDir: (sortByDir: SortByDirMap) => void;
  setDefaultViewMode: (mode: ExplorerViewMode) => void;
  setViewModeByDir: (viewModeByDir: ViewModeByDirMap) => void;
  setCutPaths: (paths: string[]) => void;
  clearCutPaths: () => void;
  toggleShowHiddenFiles: () => void;
  setEnableFileColorCoding: (enabled: boolean) => void;
  setColorRules: (rules: FileColorRule[]) => void;
  notifyDirsChanged: (dirs: readonly string[]) => void;
  notifyGitStatusMayHaveChanged: () => void;
  requestFilterFocus: (paneId: string) => void;
}

export const useExplorerStore = create<ExplorerStoreState>((set) => ({
  drives: [],
  favorites: [...DEFAULT_FAVORITE_NODES],
  prioritizePinnedItems: true,
  pinnedItemsByDir: {},
  knownDownloadsPath: null,
  defaultSortField: 'name',
  defaultSortOrder: 'asc',
  sortByDir: {},
  defaultViewMode: 'details',
  viewModeByDir: {},
  cutPaths: [],
  showHiddenFiles: false,
  enableFileColorCoding: true,
  foldersFirst: true,
  colorRules: [...DEFAULT_FILE_COLOR_RULES],
  fsRefreshSeq: 0,
  fsRefreshDirs: [],
  gitRefreshSeq: 0,
  filterFocusRequest: null,

  setDrives: (drives) => set({ drives }),
  setFavorites: (favorites) => set({ favorites }),
  setPrioritizePinnedItems: (prioritizePinnedItems) => set({ prioritizePinnedItems }),
  setPinnedItemsByDir: (pinnedItemsByDir) => set({ pinnedItemsByDir }),
  setKnownDownloadsPath: (knownDownloadsPath) => set({ knownDownloadsPath }),
  setDefaultSort: (defaultSortField, defaultSortOrder) =>
    set({ defaultSortField, defaultSortOrder }),
  setFoldersFirst: (foldersFirst) => set({ foldersFirst }),
  setSortByDir: (sortByDir) => set({ sortByDir }),
  setDefaultViewMode: (defaultViewMode) => set({ defaultViewMode }),
  setViewModeByDir: (viewModeByDir) => set({ viewModeByDir }),
  setCutPaths: (cutPaths) => set({ cutPaths }),
  clearCutPaths: () => set({ cutPaths: [] }),
  toggleShowHiddenFiles: () =>
    set((state) => ({ showHiddenFiles: !state.showHiddenFiles })),
  setEnableFileColorCoding: (enableFileColorCoding) => set({ enableFileColorCoding }),
  setColorRules: (colorRules) => set({ colorRules }),
  notifyDirsChanged: (dirs) =>
    set((state) => ({
      fsRefreshSeq: state.fsRefreshSeq + 1,
      fsRefreshDirs: dirs.filter(Boolean),
    })),
  notifyGitStatusMayHaveChanged: () =>
    set((state) => ({
      gitRefreshSeq: state.gitRefreshSeq + 1,
    })),
  requestFilterFocus: (paneId) =>
    set((state) => ({
      filterFocusRequest: {
        paneId,
        seq: (state.filterFocusRequest?.seq ?? 0) + 1,
      },
    })),
}));
