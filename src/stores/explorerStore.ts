import { create } from 'zustand';
import type { DriveInfo, FavoriteEntry, FileColorRule } from '@/contracts/generated';
import { DEFAULT_FAVORITE_ENTRIES, DEFAULT_FILE_COLOR_RULES } from '@/domain/explorer';

export type ExplorerFavorite = FavoriteEntry;

interface ExplorerStoreState {
  drives: DriveInfo[];
  favorites: FavoriteEntry[];
  cutPaths: string[];
  showHiddenFiles: boolean;
  enableFileColorCoding: boolean;
  foldersFirst: boolean;
  colorRules: FileColorRule[];
  fsRefreshSeq: number;
  fsRefreshDirs: string[];

  setDrives: (drives: DriveInfo[]) => void;
  setFavorites: (favorites: FavoriteEntry[]) => void;
  setCutPaths: (paths: string[]) => void;
  clearCutPaths: () => void;
  toggleShowHiddenFiles: () => void;
  setEnableFileColorCoding: (enabled: boolean) => void;
  setColorRules: (rules: FileColorRule[]) => void;
  notifyDirsChanged: (dirs: readonly string[]) => void;
}

export const useExplorerStore = create<ExplorerStoreState>((set) => ({
  drives: [],
  favorites: [...DEFAULT_FAVORITE_ENTRIES],
  cutPaths: [],
  showHiddenFiles: false,
  enableFileColorCoding: true,
  foldersFirst: true,
  colorRules: [...DEFAULT_FILE_COLOR_RULES],
  fsRefreshSeq: 0,
  fsRefreshDirs: [],

  setDrives: (drives) => set({ drives }),
  setFavorites: (favorites) => set({ favorites }),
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
}));
