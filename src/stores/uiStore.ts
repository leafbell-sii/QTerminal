import { create } from 'zustand';
import type { PaneId } from '@/domain/layout';

export type ActiveModalKind = 'command_palette' | 'settings' | null;

export interface UiStoreState {
  activeModal: ActiveModalKind;
  shellMenuPaneId: PaneId | null;

  openModal: (modal: Exclude<ActiveModalKind, null>) => void;
  closeModal: () => void;
  toggleShellMenu: (paneId: PaneId) => void;
  closeShellMenu: () => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  activeModal: null,
  shellMenuPaneId: null,

  openModal: (modal) => set({ activeModal: modal, shellMenuPaneId: null }),
  closeModal: () => set({ activeModal: null, shellMenuPaneId: null }),
  toggleShellMenu: (paneId) =>
    set((state) => ({
      shellMenuPaneId: state.shellMenuPaneId === paneId ? null : paneId,
    })),
  closeShellMenu: () => set({ shellMenuPaneId: null }),
}));
