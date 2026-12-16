import { create } from 'zustand';
import type { DragTargetOutcome } from '@/domain/explorer';
import type { PaneId } from '@/domain/layout';

export type ActiveModalKind =
  | 'command_palette'
  | 'settings'
  | 'preset_editor'
  | 'untrusted_startup'
  | 'background_terminals'
  | 'confirm_close_elevated'
  | 'close_workspace'
  | null;

export interface NoticeBanner {
  kind: 'info' | 'error';
  message: string;
}

export interface ActiveFileDrag {
  sourcePaneId: PaneId;
  paths: string[];
  primaryLabel: string;
  cursorX: number;
  cursorY: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  hoverPaneId: PaneId | null;
  hoverPaneView: 'explorer' | 'terminal' | null;
  hoverTargetDir: string | null;
  hoverFolderRowPath: string | null;
  hoverElementKind: 'pane' | 'folder' | 'crumb' | 'favorite' | 'terminal' | null;
  operation: DragTargetOutcome;
  outboundStarted: boolean;
}

export interface ExternalDropHover {
  paneId: PaneId | null;
  folderRowPath: string | null;
}

export interface UiStoreState {
  activeModal: ActiveModalKind;
  pendingCloseWorkspaceId: string | null;
  shellMenuPaneId: PaneId | null;
  activeFileDrag: ActiveFileDrag | null;
  externalDropHover: ExternalDropHover;
  noticeBanner: NoticeBanner | null;

  openModal: (modal: Exclude<ActiveModalKind, null>) => void;
  openCloseWorkspaceModal: (workspaceId: string) => void;
  closeModal: () => void;
  toggleShellMenu: (paneId: PaneId) => void;
  closeShellMenu: () => void;
  setActiveFileDrag: (drag: ActiveFileDrag | null) => void;
  patchActiveFileDrag: (patch: Partial<ActiveFileDrag>) => void;
  setExternalDropHover: (hover: ExternalDropHover) => void;
  setNoticeBanner: (banner: NoticeBanner | null) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  activeModal: null,
  pendingCloseWorkspaceId: null,
  shellMenuPaneId: null,
  activeFileDrag: null,
  externalDropHover: { paneId: null, folderRowPath: null },
  noticeBanner: null,

  openModal: (modal) => set({ activeModal: modal, shellMenuPaneId: null }),
  openCloseWorkspaceModal: (workspaceId) =>
    set({
      activeModal: 'close_workspace',
      pendingCloseWorkspaceId: workspaceId,
      shellMenuPaneId: null,
    }),
  closeModal: () =>
    set({ activeModal: null, pendingCloseWorkspaceId: null, shellMenuPaneId: null }),
  toggleShellMenu: (paneId) =>
    set((state) => ({
      shellMenuPaneId: state.shellMenuPaneId === paneId ? null : paneId,
    })),
  closeShellMenu: () => set({ shellMenuPaneId: null }),
  setActiveFileDrag: (activeFileDrag) => set({ activeFileDrag }),
  patchActiveFileDrag: (patch) =>
    set((state) =>
      state.activeFileDrag
        ? { activeFileDrag: { ...state.activeFileDrag, ...patch } }
        : state,
    ),
  setExternalDropHover: (externalDropHover) => set({ externalDropHover }),
  setNoticeBanner: (noticeBanner) => set({ noticeBanner }),
}));
