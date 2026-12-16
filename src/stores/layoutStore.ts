import { create } from 'zustand';
import {
  collectPaneIds,
  createLayoutFromTemplate,
  findFallbackFocusPaneId,
  findNeighborInDirection,
  getPaneAtIndex,
  hasPane,
  inferTemplateFromLayout,
  nextUniquePaneId,
  nextUniqueSplitId,
  removePane as removeTreePane,
  resetSplitRatio as resetTreeSplitRatio,
  splitPane as splitTreePane,
  updateSplitRatio as updateTreeSplitRatio,
  type FocusDirection,
  type LayoutNode,
  type LayoutTemplateId,
  type PaneId,
  type PaneKind,
  type PaneState,
  type PaneTab,
  type PaneViewMode,
  type SplitDirection,
  type TabId,
} from '@/domain/layout';
import {
  deriveNextWorkspaceName,
  findTabByIdAcrossWorkspaces,
  reorderWorkspaces,
  resolveNextActiveWorkspaceId,
  type WorkspaceId,
  type WorkspaceSession,
} from '@/domain/workspace';

const DEFAULT_HOME_PATHS: Record<string, string> = {
  'pane-1': 'C:\\',
  'pane-2': 'C:\\Users',
  'pane-3': 'C:\\Windows',
  'pane-4': 'C:\\Program Files',
};

const DEFAULT_FALLBACK_PATH = 'C:\\';
const DEFAULT_SHELL_PROFILE_ID = 'auto:pwsh';

let tabSequence = 1;
let workspaceSequence = 1;

function nextWorkspaceId(): WorkspaceId {
  workspaceSequence += 1;
  return `ws-${Date.now().toString(36)}-${workspaceSequence}`;
}

function nextTabId(workspaceId: WorkspaceId, paneId: PaneId): TabId {
  tabSequence += 1;
  return `${workspaceId}::${paneId}-tab-${tabSequence}`;
}

export function createDefaultTab(
  paneId: PaneId,
  overrides: Partial<PaneTab> = {},
  workspaceId: WorkspaceId = 'ws-1',
): PaneTab {
  const initialPath = overrides.path ?? DEFAULT_HOME_PATHS[paneId] ?? DEFAULT_FALLBACK_PATH;
  return {
    id: overrides.id ?? nextTabId(workspaceId, paneId),
    activeView: overrides.activeView ?? 'explorer',
    path: initialPath,
    history: overrides.history ?? [initialPath],
    historyIndex: overrides.historyIndex ?? 0,
    terminalSessionId: overrides.terminalSessionId ?? null,
    shellProfileId: overrides.shellProfileId ?? DEFAULT_SHELL_PROFILE_ID,
    elevated: overrides.elevated ?? false,
    syncLocked: overrides.syncLocked ?? false,
    keepAliveOnSwitch: overrides.keepAliveOnSwitch ?? true,
    pendingSyncPath: overrides.pendingSyncPath ?? null,
    ...(overrides.startupCommand !== undefined ? { startupCommand: overrides.startupCommand } : {}),
    ...(overrides.startupCommandWaitForPrompt !== undefined
      ? { startupCommandWaitForPrompt: overrides.startupCommandWaitForPrompt }
      : {}),
    ...(overrides.customTitle !== undefined ? { customTitle: overrides.customTitle } : {}),
  };
}

function createInitialPaneState(workspaceId: WorkspaceId, paneId: PaneId): PaneState {
  const firstTab = createDefaultTab(paneId, { id: `${workspaceId}::${paneId}-tab-1` }, workspaceId);
  return {
    id: paneId,
    tabs: [firstTab],
    activeTabId: firstTab.id,
  };
}

function buildInitialPanes(
  workspaceId: WorkspaceId,
  root: LayoutNode,
  existing?: Record<PaneId, PaneState>,
): Record<PaneId, PaneState> {
  const next: Record<PaneId, PaneState> = existing ? { ...existing } : {};
  for (const paneId of collectPaneIds(root)) {
    if (!next[paneId]) {
      next[paneId] = createInitialPaneState(workspaceId, paneId);
    }
  }
  return next;
}

export function createWorkspaceSession(options?: {
  id?: WorkspaceId;
  name?: string;
  template?: LayoutTemplateId;
}): WorkspaceSession {
  const id = options?.id ?? nextWorkspaceId();
  const template = options?.template ?? 'quad_2x2';
  const root = createLayoutFromTemplate(template);
  const visibleIds = collectPaneIds(root);
  return {
    id,
    name: options?.name ?? '세션 1',
    root,
    activeTemplate: template,
    panes: buildInitialPanes(id, root),
    focusedPaneId: visibleIds[0] ?? 'pane-1',
    zoomedPaneId: null,
    broadcastEnabled: false,
    broadcastExcludedPaneIds: {},
    activePresetId: null,
  };
}

export function getActiveTab(pane: PaneState | undefined): PaneTab | undefined {
  if (!pane) return undefined;
  return pane.tabs.find((tab) => tab.id === pane.activeTabId) ?? pane.tabs[0];
}

function mirrorWorkspace(ws: WorkspaceSession) {
  return {
    root: ws.root,
    activeTemplate: ws.activeTemplate,
    panes: ws.panes,
    focusedPaneId: ws.focusedPaneId,
    zoomedPaneId: ws.zoomedPaneId,
    broadcastEnabled: ws.broadcastEnabled,
    broadcastExcludedPaneIds: ws.broadcastExcludedPaneIds,
    activePresetId: ws.activePresetId,
  };
}

function findWorkspace(
  workspaces: readonly WorkspaceSession[],
  id: WorkspaceId,
): WorkspaceSession {
  return workspaces.find((w) => w.id === id) ?? workspaces[0]!;
}

function patchWorkspace(
  state: Pick<LayoutStoreState, 'workspaces' | 'activeWorkspaceId'>,
  workspaceId: WorkspaceId,
  updater: (ws: WorkspaceSession) => WorkspaceSession | null,
): Partial<LayoutStoreState> | null {
  const target = state.workspaces.find((w) => w.id === workspaceId);
  if (!target) return null;
  const updated = updater(target);
  if (!updated || updated === target) return null;

  const workspaces = state.workspaces.map((w) => (w.id === workspaceId ? updated : w));
  const active = findWorkspace(workspaces, state.activeWorkspaceId);
  return {
    workspaces,
    ...mirrorWorkspace(active),
  };
}

export interface LayoutStoreState {
  workspaces: WorkspaceSession[];
  activeWorkspaceId: WorkspaceId;

  // Active workspace mirrored fields (kept atomically in sync for all existing subscribers)
  root: LayoutNode;
  activeTemplate: LayoutTemplateId;
  panes: Record<PaneId, PaneState>;
  focusedPaneId: PaneId;
  zoomedPaneId: PaneId | null;
  broadcastEnabled: boolean;
  broadcastExcludedPaneIds: Record<PaneId, boolean>;
  activePresetId: string | null;

  // Workspace tab operations
  addWorkspace: (options?: { name?: string; template?: LayoutTemplateId }) => WorkspaceId;
  duplicateWorkspace: (workspaceId: WorkspaceId) => WorkspaceId | null;
  selectWorkspace: (workspaceId: WorkspaceId) => void;
  selectWorkspaceByIndex: (index: number) => void;
  cycleWorkspace: (direction: 'next' | 'prev') => void;
  renameWorkspace: (workspaceId: WorkspaceId, name: string) => void;
  reorderWorkspace: (fromIndex: number, toIndex: number) => void;
  closeWorkspace: (workspaceId: WorkspaceId) => void;
  setActivePresetId: (presetId: string | null, workspaceId?: WorkspaceId) => void;

  // Pane & tab operations (operate on active workspace unless workspaceId/tabId resolves another)
  focusPane: (paneId: PaneId, workspaceId?: WorkspaceId) => void;
  focusPaneByIndex: (index: number) => void;
  focusPaneInDirection: (direction: FocusDirection) => void;
  setSplitRatio: (splitId: string, ratio: number, workspaceId?: WorkspaceId) => void;
  resetSplitRatio: (splitId: string, workspaceId?: WorkspaceId) => void;
  applyTemplate: (template: LayoutTemplateId) => void;
  splitPane: (direction: SplitDirection, paneId?: PaneId) => PaneId | null;
  closePane: (paneId?: PaneId) => boolean;
  setPaneKind: (kind: PaneKind, paneId?: PaneId, workspaceId?: WorkspaceId) => void;
  toggleZoom: (paneId?: PaneId) => void;
  togglePaneMode: (paneId?: PaneId) => void;
  addTab: (paneId?: PaneId, initialView?: PaneViewMode, initialPath?: string) => void;
  closeTab: (paneId?: PaneId, tabId?: TabId) => void;
  selectTab: (paneId: PaneId, tabId: TabId, workspaceId?: WorkspaceId) => void;
  renameTab: (
    paneId: PaneId,
    tabId: TabId,
    title: string | null,
    workspaceId?: WorkspaceId,
  ) => void;
  cycleTab: (direction: 'next' | 'prev', paneId?: PaneId) => void;
  toggleSyncLock: (paneId?: PaneId) => void;
  toggleKeepAlive: (paneId?: PaneId) => void;
  toggleBroadcast: () => void;
  toggleBroadcastPaneExcluded: (paneId: PaneId, workspaceId?: WorkspaceId) => void;
  setTabPath: (paneId: PaneId, path: string, tabId?: TabId, workspaceId?: WorkspaceId) => void;
  setTabPathFromTerminal: (paneId: PaneId, tabId: TabId, path: string, workspaceId?: WorkspaceId) => void;
  setTabPendingSyncPath: (
    paneId: PaneId,
    tabId: TabId,
    pendingSyncPath: string | null,
    workspaceId?: WorkspaceId,
  ) => void;
  setTabTerminalSession: (
    paneId: PaneId,
    tabId: TabId,
    sessionId: string | null,
    workspaceId?: WorkspaceId,
  ) => void;
  attachSessionToTab: (
    paneId: PaneId,
    tabId: TabId,
    sessionId: string,
    cwd?: string,
    workspaceId?: WorkspaceId,
  ) => void;
  clearTabTerminalSession: (
    paneId: PaneId,
    tabId: TabId,
    switchToExplorer?: boolean,
    workspaceId?: WorkspaceId,
  ) => void;
  openDetachedTerminalTab: (
    paneId: PaneId,
    session: {
      sessionId: string;
      path: string;
      shellProfileId: string;
      elevated: boolean;
    },
  ) => TabId | null;
  setTabShellProfile: (
    paneId: PaneId,
    tabId: TabId,
    shellProfileId: string,
    elevated?: boolean,
    workspaceId?: WorkspaceId,
  ) => void;
  navigateBack: (paneId: PaneId, tabId?: TabId, workspaceId?: WorkspaceId) => void;
  navigateForward: (paneId: PaneId, tabId?: TabId, workspaceId?: WorkspaceId) => void;
  restoreWorkspaceSnapshot: (snapshot: {
    root: LayoutNode;
    panes: Record<PaneId, PaneState>;
    focusedPaneId?: PaneId;
    zoomedPaneId?: PaneId | null;
    activePresetId?: string | null;
  }) => void;
  restoreAllWorkspacesSnapshot: (snapshot: {
    workspaces: Array<{
      id: WorkspaceId;
      name: string;
      root: LayoutNode;
      panes: Record<PaneId, PaneState>;
      focusedPaneId?: PaneId;
      zoomedPaneId?: PaneId | null;
      activePresetId?: string | null;
    }>;
    activeWorkspaceId: WorkspaceId;
  }) => void;
  resetLayout: () => void;
}

function createInitialState() {
  const first = createWorkspaceSession({ id: 'ws-1', name: '세션 1', template: 'quad_2x2' });
  return {
    workspaces: [first],
    activeWorkspaceId: first.id,
    ...mirrorWorkspace(first),
  };
}

function resolveTargetWorkspaceId(
  state: Pick<LayoutStoreState, 'workspaces' | 'activeWorkspaceId'>,
  explicitWorkspaceId?: WorkspaceId,
  tabId?: TabId,
  paneId?: PaneId,
): WorkspaceId {
  if (explicitWorkspaceId) return explicitWorkspaceId;
  if (tabId) {
    const found = findTabByIdAcrossWorkspaces(state.workspaces, tabId, paneId);
    if (found) return found.workspaceId;
  }
  return state.activeWorkspaceId;
}

export const useLayoutStore = create<LayoutStoreState>((set) => ({
  ...createInitialState(),

  addWorkspace: (options) => {
    let createdId: WorkspaceId = '';
    set((state) => {
      const name = options?.name?.trim() || deriveNextWorkspaceName(state.workspaces, '세션');
      const ws = createWorkspaceSession({
        name,
        template: options?.template ?? state.activeTemplate,
      });
      createdId = ws.id;
      const workspaces = [...state.workspaces, ws];
      return {
        workspaces,
        activeWorkspaceId: ws.id,
        ...mirrorWorkspace(ws),
      };
    });
    return createdId;
  },

  duplicateWorkspace: (workspaceId) => {
    let createdId: WorkspaceId | null = null;
    set((state) => {
      const idx = state.workspaces.findIndex((w) => w.id === workspaceId);
      const source = state.workspaces[idx];
      if (!source) return state;

      const newId = nextWorkspaceId();
      createdId = newId;
      const nextPanes: Record<PaneId, PaneState> = {};
      for (const [paneId, pane] of Object.entries(source.panes)) {
        const tabs = pane.tabs.map((tab) =>
          createDefaultTab(
            paneId,
            {
              activeView: 'explorer',
              path: tab.path,
              history: [...tab.history],
              historyIndex: tab.historyIndex,
              terminalSessionId: null,
              shellProfileId: tab.shellProfileId,
              elevated: tab.elevated,
              syncLocked: tab.syncLocked,
              keepAliveOnSwitch: tab.keepAliveOnSwitch,
              pendingSyncPath: null,
            },
            newId,
          ),
        );
        const activeIdx = Math.max(
          0,
          pane.tabs.findIndex((t) => t.id === pane.activeTabId),
        );
        nextPanes[paneId] = {
          id: paneId,
          kind: pane.kind ?? 'normal',
          tabs,
          activeTabId: tabs[activeIdx]?.id ?? tabs[0]!.id,
        };
      }

      const cloned: WorkspaceSession = {
        ...source,
        id: newId,
        name: deriveNextWorkspaceName(state.workspaces, source.name.replace(/\s+\d+$/, '') || '세션'),
        panes: nextPanes,
        broadcastEnabled: false,
        broadcastExcludedPaneIds: {},
      };
      const workspaces = [...state.workspaces];
      workspaces.splice(idx + 1, 0, cloned);
      return {
        workspaces,
        activeWorkspaceId: cloned.id,
        ...mirrorWorkspace(cloned),
      };
    });
    return createdId;
  },

  selectWorkspace: (workspaceId) =>
    set((state) => {
      if (state.activeWorkspaceId === workspaceId) return state;
      const target = state.workspaces.find((w) => w.id === workspaceId);
      if (!target) return state;
      return {
        activeWorkspaceId: target.id,
        ...mirrorWorkspace(target),
      };
    }),

  selectWorkspaceByIndex: (index) =>
    set((state) => {
      if (index < 1 || state.workspaces.length === 0) return state;
      const clampedIdx = Math.min(index - 1, state.workspaces.length - 1);
      const target = state.workspaces[clampedIdx];
      if (!target || target.id === state.activeWorkspaceId) return state;
      return {
        activeWorkspaceId: target.id,
        ...mirrorWorkspace(target),
      };
    }),

  cycleWorkspace: (direction) =>
    set((state) => {
      if (state.workspaces.length <= 1) return state;
      const idx = state.workspaces.findIndex((w) => w.id === state.activeWorkspaceId);
      const offset = direction === 'next' ? 1 : -1;
      const nextIdx = (idx + offset + state.workspaces.length) % state.workspaces.length;
      const target = state.workspaces[nextIdx];
      if (!target) return state;
      return {
        activeWorkspaceId: target.id,
        ...mirrorWorkspace(target),
      };
    }),

  renameWorkspace: (workspaceId, name) =>
    set((state) => {
      const trimmed = name.trim();
      if (!trimmed) return state;
      const next = patchWorkspace(state, workspaceId, (ws) =>
        ws.name === trimmed ? ws : { ...ws, name: trimmed },
      );
      return next ?? state;
    }),

  reorderWorkspace: (fromIndex, toIndex) =>
    set((state) => {
      const nextWorkspaces = reorderWorkspaces(state.workspaces, fromIndex, toIndex);
      return { workspaces: nextWorkspaces };
    }),

  closeWorkspace: (workspaceId) =>
    set((state) => {
      if (state.workspaces.length <= 1) {
        const fresh = createWorkspaceSession({ id: 'ws-1', name: '세션 1', template: 'quad_2x2' });
        return {
          workspaces: [fresh],
          activeWorkspaceId: fresh.id,
          ...mirrorWorkspace(fresh),
        };
      }
      const nextActiveId =
        state.activeWorkspaceId === workspaceId
          ? resolveNextActiveWorkspaceId(state.workspaces, workspaceId)
          : state.activeWorkspaceId;
      const remaining = state.workspaces.filter((w) => w.id !== workspaceId);
      if (remaining.length === state.workspaces.length) return state;
      const active = findWorkspace(remaining, nextActiveId ?? remaining[0]!.id);
      return {
        workspaces: remaining,
        activeWorkspaceId: active.id,
        ...mirrorWorkspace(active),
      };
    }),

  setActivePresetId: (presetId, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) =>
        ws.activePresetId === presetId ? ws : { ...ws, activePresetId: presetId },
      );
      return next ?? state;
    }),

  focusPane: (paneId, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) => {
        if (!hasPane(ws.root, paneId) || ws.focusedPaneId === paneId) return ws;
        return { ...ws, focusedPaneId: paneId };
      });
      return next ?? state;
    }),

  focusPaneByIndex: (index) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const target = getPaneAtIndex(ws.root, index);
        if (!target) return ws;
        return {
          ...ws,
          focusedPaneId: target,
          zoomedPaneId: ws.zoomedPaneId ? target : null,
        };
      });
      return next ?? state;
    }),

  focusPaneInDirection: (direction) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        if (ws.zoomedPaneId) return ws;
        const neighbor = findNeighborInDirection(ws.root, ws.focusedPaneId, direction);
        if (!neighbor) return ws;
        return { ...ws, focusedPaneId: neighbor };
      });
      return next ?? state;
    }),

  setSplitRatio: (splitId, ratio, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) => {
        const nextRoot = updateTreeSplitRatio(ws.root, splitId, ratio);
        if (nextRoot === ws.root) return ws;
        return { ...ws, root: nextRoot };
      });
      return next ?? state;
    }),

  resetSplitRatio: (splitId, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) => {
        const nextRoot = resetTreeSplitRatio(ws.root, splitId);
        if (nextRoot === ws.root) return ws;
        return { ...ws, root: nextRoot };
      });
      return next ?? state;
    }),

  applyTemplate: (template) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const nextRoot = createLayoutFromTemplate(template);
        const nextPanes = buildInitialPanes(ws.id, nextRoot, ws.panes);
        const visibleIds = collectPaneIds(nextRoot);
        const focusedPaneId = visibleIds.includes(ws.focusedPaneId)
          ? ws.focusedPaneId
          : (visibleIds[0] ?? 'pane-1');
        const zoomedPaneId =
          ws.zoomedPaneId && visibleIds.includes(ws.zoomedPaneId) ? ws.zoomedPaneId : null;
        return {
          ...ws,
          root: nextRoot,
          activeTemplate: template,
          panes: nextPanes,
          focusedPaneId,
          zoomedPaneId,
        };
      });
      return next ?? state;
    }),

  splitPane: (direction, paneId) => {
    let createdPaneId: PaneId | null = null;
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        if (!hasPane(ws.root, targetId)) return ws;

        const existingIds = new Set<PaneId>([
          ...collectPaneIds(ws.root),
          ...Object.keys(ws.panes),
        ]);
        const newPaneId = nextUniquePaneId(existingIds);
        const splitId = nextUniqueSplitId(ws.root);
        const nextRoot = splitTreePane(ws.root, targetId, newPaneId, direction, splitId);
        if (nextRoot === ws.root) return ws;

        const sourceTab = getActiveTab(ws.panes[targetId]);
        const initialTab = createDefaultTab(
          newPaneId,
          { path: sourceTab?.path ?? DEFAULT_FALLBACK_PATH },
          ws.id,
        );
        const newPaneState: PaneState = {
          id: newPaneId,
          kind: 'normal',
          tabs: [initialTab],
          activeTabId: initialTab.id,
        };
        createdPaneId = newPaneId;

        return {
          ...ws,
          root: nextRoot,
          activeTemplate: inferTemplateFromLayout(nextRoot),
          panes: {
            ...ws.panes,
            [newPaneId]: newPaneState,
          },
          focusedPaneId: newPaneId,
          zoomedPaneId: null,
        };
      });
      return next ?? state;
    });
    return createdPaneId;
  },

  closePane: (paneId) => {
    let closed = false;
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const visibleIds = collectPaneIds(ws.root);
        if (visibleIds.length <= 1) return ws;

        const targetId = paneId ?? ws.focusedPaneId;
        if (!visibleIds.includes(targetId)) return ws;

        const fallbackFocus = findFallbackFocusPaneId(ws.root, targetId);
        const nextRoot = removeTreePane(ws.root, targetId);
        if (!nextRoot) return ws;

        const nextPanes = { ...ws.panes };
        delete nextPanes[targetId];

        const nextExcluded = { ...ws.broadcastExcludedPaneIds };
        delete nextExcluded[targetId];

        const remainingIds = collectPaneIds(nextRoot);
        const nextFocus =
          ws.focusedPaneId === targetId
            ? (fallbackFocus ?? remainingIds[0] ?? 'pane-1')
            : remainingIds.includes(ws.focusedPaneId)
              ? ws.focusedPaneId
              : (remainingIds[0] ?? 'pane-1');
        const nextZoom = ws.zoomedPaneId === targetId ? null : ws.zoomedPaneId;

        closed = true;
        return {
          ...ws,
          root: nextRoot,
          activeTemplate: inferTemplateFromLayout(nextRoot),
          panes: nextPanes,
          broadcastExcludedPaneIds: nextExcluded,
          focusedPaneId: nextFocus,
          zoomedPaneId: nextZoom,
        };
      });
      return next ?? state;
    });
    return closed;
  },

  setPaneKind: (kind, paneId, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        if (!pane) return ws;
        const currentKind = pane.kind ?? 'normal';
        if (currentKind === kind) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [targetId]: {
              ...pane,
              kind,
            },
          },
        };
      });
      return next ?? state;
    }),

  toggleZoom: (paneId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const target = paneId ?? ws.focusedPaneId;
        if (!hasPane(ws.root, target)) return ws;
        return {
          ...ws,
          focusedPaneId: target,
          zoomedPaneId: ws.zoomedPaneId === target ? null : target,
        };
      });
      return next ?? state;
    }),

  togglePaneMode: (paneId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        const activeTab = getActiveTab(pane);
        if (!pane || !activeTab) return ws;

        const nextView: PaneViewMode =
          activeTab.activeView === 'explorer' ? 'terminal' : 'explorer';
        const nextTabs = pane.tabs.map((tab) => {
          if (tab.id !== activeTab.id) return tab;
          if (nextView === 'terminal') {
            return {
              ...tab,
              activeView: 'terminal' as const,
              terminalSessionId: tab.terminalSessionId ?? `pending-${tab.id}`,
            };
          }
          return {
            ...tab,
            activeView: 'explorer' as const,
            terminalSessionId: tab.keepAliveOnSwitch ? tab.terminalSessionId : null,
          };
        });

        return {
          ...ws,
          focusedPaneId: targetId,
          panes: {
            ...ws.panes,
            [targetId]: { ...pane, tabs: nextTabs },
          },
        };
      });
      return next ?? state;
    }),

  addTab: (paneId, initialView, initialPath) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        if (!pane) return ws;
        const currentTab = getActiveTab(pane);
        const newTab = createDefaultTab(
          targetId,
          {
            path: initialPath ?? currentTab?.path ?? DEFAULT_FALLBACK_PATH,
            activeView: initialView ?? 'explorer',
          },
          ws.id,
        );
        return {
          ...ws,
          focusedPaneId: targetId,
          panes: {
            ...ws.panes,
            [targetId]: {
              ...pane,
              tabs: [...pane.tabs, newTab],
              activeTabId: newTab.id,
            },
          },
        };
      });
      return next ?? state;
    }),

  closeTab: (paneId, tabId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        if (!pane) return ws;
        const targetTabId = tabId ?? pane.activeTabId;

        if (pane.tabs.length <= 1) {
          const resetTab = createDefaultTab(targetId, {}, ws.id);
          return {
            ...ws,
            panes: {
              ...ws.panes,
              [targetId]: {
                ...pane,
                tabs: [resetTab],
                activeTabId: resetTab.id,
              },
            },
          };
        }

        const closingIdx = pane.tabs.findIndex((tab) => tab.id === targetTabId);
        if (closingIdx === -1) return ws;

        const remaining = pane.tabs.filter((tab) => tab.id !== targetTabId);
        const fallbackTab = remaining[Math.min(closingIdx, remaining.length - 1)] ?? remaining[0];
        if (!fallbackTab) return ws;

        const nextActiveTabId =
          pane.activeTabId === targetTabId ? fallbackTab.id : pane.activeTabId;

        return {
          ...ws,
          panes: {
            ...ws.panes,
            [targetId]: {
              ...pane,
              tabs: remaining,
              activeTabId: nextActiveTabId,
            },
          },
        };
      });
      return next ?? state;
    }),

  selectTab: (paneId, tabId, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const targetWs = state.workspaces.find((w) => w.id === wsId);
      const pane = targetWs?.panes[paneId];
      if (!targetWs || !pane || !pane.tabs.some((tab) => tab.id === tabId)) return state;
      const updatedWs: WorkspaceSession = {
        ...targetWs,
        focusedPaneId: paneId,
        panes: {
          ...targetWs.panes,
          [paneId]: { ...pane, activeTabId: tabId },
        },
      };
      const workspaces = state.workspaces.map((w) => (w.id === wsId ? updatedWs : w));
      const active = findWorkspace(workspaces, wsId);
      return {
        workspaces,
        activeWorkspaceId: active.id,
        ...mirrorWorkspace(active),
      };
    }),

  renameTab: (paneId, tabId, title, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const trimmed = title?.trim() ?? '';
      const normalized = trimmed.length > 0 ? trimmed.slice(0, 64) : null;
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        const target = pane.tabs.find((t) => t.id === tabId);
        if (!target || (target.customTitle ?? null) === normalized) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((t) =>
                t.id === tabId ? { ...t, customTitle: normalized } : t,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  cycleTab: (direction, paneId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        if (!pane || pane.tabs.length <= 1) return ws;

        const idx = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId);
        const offset = direction === 'next' ? 1 : -1;
        const nextIdx = (idx + offset + pane.tabs.length) % pane.tabs.length;
        const nextTab = pane.tabs[nextIdx];
        if (!nextTab) return ws;

        return {
          ...ws,
          focusedPaneId: targetId,
          panes: {
            ...ws.panes,
            [targetId]: { ...pane, activeTabId: nextTab.id },
          },
        };
      });
      return next ?? state;
    }),

  toggleSyncLock: (paneId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        const activeTab = getActiveTab(pane);
        if (!pane || !activeTab) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [targetId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === activeTab.id ? { ...tab, syncLocked: !tab.syncLocked } : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  toggleKeepAlive: (paneId) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const targetId = paneId ?? ws.focusedPaneId;
        const pane = ws.panes[targetId];
        const activeTab = getActiveTab(pane);
        if (!pane || !activeTab) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [targetId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === activeTab.id
                  ? { ...tab, keepAliveOnSwitch: !tab.keepAliveOnSwitch }
                  : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  toggleBroadcast: () =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => ({
        ...ws,
        broadcastEnabled: !ws.broadcastEnabled,
      }));
      return next ?? state;
    }),

  toggleBroadcastPaneExcluded: (paneId, workspaceId) =>
    set((state) => {
      const wsId = workspaceId ?? state.activeWorkspaceId;
      const next = patchWorkspace(state, wsId, (ws) => ({
        ...ws,
        broadcastExcludedPaneIds: {
          ...ws.broadcastExcludedPaneIds,
          [paneId]: !ws.broadcastExcludedPaneIds[paneId],
        },
      }));
      return next ?? state;
    }),

  setTabPath: (paneId, path, tabId, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        const targetTabId = tabId ?? pane.activeTabId;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) => {
                if (tab.id !== targetTabId) return tab;
                if (tab.path.toLowerCase() === path.toLowerCase()) return tab;
                const truncated = [...tab.history.slice(0, tab.historyIndex + 1), path];
                const nextHistory = truncated.length > 100 ? truncated.slice(-100) : truncated;
                return {
                  ...tab,
                  path,
                  history: nextHistory,
                  historyIndex: nextHistory.length - 1,
                };
              }),
            },
          },
        };
      });
      return next ?? state;
    }),

  setTabPathFromTerminal: (paneId, tabId, path, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) => {
                if (tab.id !== tabId || tab.syncLocked) return tab;
                if (tab.path.toLowerCase() === path.toLowerCase() && tab.pendingSyncPath === null) {
                  return tab;
                }
                const truncated = [...tab.history.slice(0, tab.historyIndex + 1), path];
                const nextHistory = truncated.length > 100 ? truncated.slice(-100) : truncated;
                return {
                  ...tab,
                  path,
                  history: nextHistory,
                  historyIndex: nextHistory.length - 1,
                  pendingSyncPath: null,
                };
              }),
            },
          },
        };
      });
      return next ?? state;
    }),

  setTabPendingSyncPath: (paneId, tabId, pendingSyncPath, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === tabId ? { ...tab, pendingSyncPath } : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  setTabTerminalSession: (paneId, tabId, sessionId, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === tabId ? { ...tab, terminalSessionId: sessionId } : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  attachSessionToTab: (paneId, tabId, sessionId, cwd, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) => {
                if (tab.id !== tabId) return tab;
                const nextPath = cwd && !tab.syncLocked ? cwd : tab.path;
                return {
                  ...tab,
                  terminalSessionId: sessionId,
                  path: nextPath,
                };
              }),
            },
          },
        };
      });
      return next ?? state;
    }),

  clearTabTerminalSession: (paneId, tabId, switchToExplorer = false, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === tabId
                  ? {
                      ...tab,
                      terminalSessionId: null,
                      pendingSyncPath: null,
                      activeView: switchToExplorer ? 'explorer' : tab.activeView,
                    }
                  : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  openDetachedTerminalTab: (paneId, session) => {
    let createdTabId: TabId | null = null;
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        const newTab = createDefaultTab(
          paneId,
          {
            path: session.path || DEFAULT_FALLBACK_PATH,
            activeView: 'terminal',
            terminalSessionId: session.sessionId,
            shellProfileId: session.shellProfileId,
            elevated: session.elevated,
            keepAliveOnSwitch: true,
          },
          ws.id,
        );
        createdTabId = newTab.id;
        return {
          ...ws,
          focusedPaneId: paneId,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: [...pane.tabs, newTab],
              activeTabId: newTab.id,
            },
          },
        };
      });
      return next ?? state;
    });
    return createdTabId;
  },

  setTabShellProfile: (paneId, tabId, shellProfileId, elevated, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) =>
                tab.id === tabId
                  ? {
                      ...tab,
                      shellProfileId,
                      elevated: elevated ?? tab.elevated,
                      activeView: 'terminal' as const,
                      terminalSessionId: `pending-${tab.id}`,
                    }
                  : tab,
              ),
            },
          },
        };
      });
      return next ?? state;
    }),

  navigateBack: (paneId, tabId, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        const targetTabId = tabId ?? pane.activeTabId;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) => {
                if (tab.id !== targetTabId || tab.historyIndex <= 0) return tab;
                const nextIndex = tab.historyIndex - 1;
                const nextPath = tab.history[nextIndex];
                if (!nextPath) return tab;
                return { ...tab, path: nextPath, historyIndex: nextIndex };
              }),
            },
          },
        };
      });
      return next ?? state;
    }),

  navigateForward: (paneId, tabId, workspaceId) =>
    set((state) => {
      const wsId = resolveTargetWorkspaceId(state, workspaceId, tabId, paneId);
      const next = patchWorkspace(state, wsId, (ws) => {
        const pane = ws.panes[paneId];
        if (!pane) return ws;
        const targetTabId = tabId ?? pane.activeTabId;
        return {
          ...ws,
          panes: {
            ...ws.panes,
            [paneId]: {
              ...pane,
              tabs: pane.tabs.map((tab) => {
                if (tab.id !== targetTabId || tab.historyIndex >= tab.history.length - 1) {
                  return tab;
                }
                const nextIndex = tab.historyIndex + 1;
                const nextPath = tab.history[nextIndex];
                if (!nextPath) return tab;
                return { ...tab, path: nextPath, historyIndex: nextIndex };
              }),
            },
          },
        };
      });
      return next ?? state;
    }),

  restoreWorkspaceSnapshot: ({ root, panes, focusedPaneId, zoomedPaneId, activePresetId }) =>
    set((state) => {
      const next = patchWorkspace(state, state.activeWorkspaceId, (ws) => {
        const nextPanes = buildInitialPanes(ws.id, root, panes);
        const visibleIds = collectPaneIds(root);
        const nextFocus =
          focusedPaneId && visibleIds.includes(focusedPaneId)
            ? focusedPaneId
            : (visibleIds[0] ?? 'pane-1');
        const nextZoom =
          zoomedPaneId && visibleIds.includes(zoomedPaneId) ? zoomedPaneId : null;
        return {
          ...ws,
          root,
          activeTemplate: inferTemplateFromLayout(root),
          panes: nextPanes,
          focusedPaneId: nextFocus,
          zoomedPaneId: nextZoom,
          ...(activePresetId !== undefined ? { activePresetId } : {}),
        };
      });
      return next ?? state;
    }),

  restoreAllWorkspacesSnapshot: ({ workspaces: incoming, activeWorkspaceId }) =>
    set(() => {
      if (incoming.length === 0) {
        return createInitialState();
      }
      const hydrated: WorkspaceSession[] = incoming.map((item, idx) => {
        const wsId = item.id || `ws-${idx + 1}`;
        const nextPanes = buildInitialPanes(wsId, item.root, item.panes);
        const visibleIds = collectPaneIds(item.root);
        const nextFocus =
          item.focusedPaneId && visibleIds.includes(item.focusedPaneId)
            ? item.focusedPaneId
            : (visibleIds[0] ?? 'pane-1');
        const nextZoom =
          item.zoomedPaneId && visibleIds.includes(item.zoomedPaneId) ? item.zoomedPaneId : null;
        return {
          id: wsId,
          name: item.name || `세션 ${idx + 1}`,
          root: item.root,
          activeTemplate: inferTemplateFromLayout(item.root),
          panes: nextPanes,
          focusedPaneId: nextFocus,
          zoomedPaneId: nextZoom,
          broadcastEnabled: false,
          broadcastExcludedPaneIds: {},
          activePresetId: item.activePresetId ?? null,
        };
      });
      const active = findWorkspace(hydrated, activeWorkspaceId);
      return {
        workspaces: hydrated,
        activeWorkspaceId: active.id,
        ...mirrorWorkspace(active),
      };
    }),

  resetLayout: () => set(() => createInitialState()),
}));
