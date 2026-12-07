import { create } from 'zustand';
import type { PaneId } from '@/domain/layout';

export type ActiveModalKind =
  | 'command_palette'
  | 'settings'
  | 'preset_editor'
  | 'untrusted_startup'
  | null;

export interface NoticeBanner {
  kind: 'info' | 'error';
  message: string;
}

export interface UiStoreState {
  activeModal: ActiveModalKind;
  shellMenuPaneId: PaneId | null;
  internalDragPaths: string[] | null;
  dropHoverPaneId: PaneId | null;
  noticeBanner: NoticeBanner | null;

  openModal: (modal: Exclude<ActiveModalKind, null>) => void;
  closeModal: () => void;
  toggleShellMenu: (paneId: PaneId) => void;
  closeShellMenu: () => void;
  setInternalDragPaths: (paths: string[] | null) => void;
  setDropHoverPaneId: (paneId: PaneId | null) => void;
  setNoticeBanner: (banner: NoticeBanner | null) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  activeModal: null,
  shellMenuPaneId: null,
  internalDragPaths: null,
  dropHoverPaneId: null,
  noticeBanner: null,

  openModal: (modal) => set({ activeModal: modal, shellMenuPaneId: null }),
  closeModal: () => set({ activeModal: null, shellMenuPaneId: null }),
  toggleShellMenu: (paneId) =>
    set((state) => ({
      shellMenuPaneId: state.shellMenuPaneId === paneId ? null : paneId,
    })),
  closeShellMenu: () => set({ shellMenuPaneId: null }),
  setInternalDragPaths: (paths) => set({ internalDragPaths: paths }),
  setDropHoverPaneId: (paneId) => set({ dropHoverPaneId: paneId }),
  setNoticeBanner: (banner) => set({ noticeBanner: banner }),
}));
