import { create } from 'zustand';
import type { DriveInfo, FileColorRule } from '@/contracts/generated';
import { DEFAULT_FILE_COLOR_RULES } from '@/domain/explorer';

export interface ExplorerFavorite {
  label: string;
  path: string;
}

const DEFAULT_FAVORITES: ExplorerFavorite[] = [
  { label: 'Desktop', path: '%USERPROFILE%\\Desktop' },
  { label: 'Downloads', path: '%USERPROFILE%\\Downloads' },
];

interface ExplorerStoreState {
  drives: DriveInfo[];
  favorites: ExplorerFavorite[];
  cutPaths: string[];
  showHiddenFiles: boolean;
  enableFileColorCoding: boolean;
  foldersFirst: boolean;
  colorRules: FileColorRule[];

  setDrives: (drives: DriveInfo[]) => void;
  setCutPaths: (paths: string[]) => void;
  clearCutPaths: () => void;
  toggleShowHiddenFiles: () => void;
  setEnableFileColorCoding: (enabled: boolean) => void;
  setColorRules: (rules: FileColorRule[]) => void;
}

export const useExplorerStore = create<ExplorerStoreState>((set) => ({
  drives: [],
  favorites: DEFAULT_FAVORITES,
  cutPaths: [],
  showHiddenFiles: false,
  enableFileColorCoding: true,
  foldersFirst: true,
  colorRules: [...DEFAULT_FILE_COLOR_RULES],

  setDrives: (drives) => set({ drives }),
  setCutPaths: (cutPaths) => set({ cutPaths }),
  clearCutPaths: () => set({ cutPaths: [] }),
  toggleShowHiddenFiles: () =>
    set((state) => ({ showHiddenFiles: !state.showHiddenFiles })),
  setEnableFileColorCoding: (enableFileColorCoding) => set({ enableFileColorCoding }),
  setColorRules: (colorRules) => set({ colorRules }),
}));
