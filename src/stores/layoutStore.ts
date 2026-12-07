import { create } from 'zustand';
import {
  collectPaneIds,
  createLayoutFromTemplate,
  findNeighborInDirection,
  getPaneAtIndex,
  hasPane,
  resetSplitRatio as resetTreeSplitRatio,
  updateSplitRatio as updateTreeSplitRatio,
  type FocusDirection,
  type LayoutNode,
  type LayoutTemplateId,
  type PaneId,
  type PaneState,
  type PaneTab,
  type PaneViewMode,
  type TabId,
} from '@/domain/layout';

const DEFAULT_HOME_PATHS: Record<string, string> = {
  'pane-1': 'C:\\',
  'pane-2': 'C:\\Users',
  'pane-3': 'C:\\Windows',
  'pane-4': 'C:\\Program Files',
};

const DEFAULT_FALLBACK_PATH = 'C:\\';
const DEFAULT_SHELL_PROFILE_ID = 'auto:pwsh';

let tabSequence = 1;

function nextTabId(paneId: PaneId): TabId {
  tabSequence += 1;
  return `${paneId}-tab-${tabSequence}`;
}

export function createDefaultTab(
  paneId: PaneId,
  overrides: Partial<PaneTab> = {},
): PaneTab {
  const initialPath = overrides.path ?? DEFAULT_HOME_PATHS[paneId] ?? DEFAULT_FALLBACK_PATH;
  return {
    id: overrides.id ?? nextTabId(paneId),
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
  };
}

function createInitialPaneState(paneId: PaneId): PaneState {
  const firstTab = createDefaultTab(paneId, { id: `${paneId}-tab-1` });
  return {
    id: paneId,
    tabs: [firstTab],
    activeTabId: firstTab.id,
  };
}

function buildInitialPanes(root: LayoutNode, existing?: Record<PaneId, PaneState>): Record<PaneId, PaneState> {
  const next: Record<PaneId, PaneState> = existing ? { ...existing } : {};
  for (const paneId of collectPaneIds(root)) {
    if (!next[paneId]) {
      next[paneId] = createInitialPaneState(paneId);
    }
  }
  return next;
}

export function getActiveTab(pane: PaneState | undefined): PaneTab | undefined {
  if (!pane) return undefined;
  return pane.tabs.find((tab) => tab.id === pane.activeTabId) ?? pane.tabs[0];
}

export interface LayoutStoreState {
  root: LayoutNode;
  activeTemplate: LayoutTemplateId;
  panes: Record<PaneId, PaneState>;
  focusedPaneId: PaneId;
  zoomedPaneId: PaneId | null;
  broadcastEnabled: boolean;

  focusPane: (paneId: PaneId) => void;
  focusPaneByIndex: (index: 1 | 2 | 3 | 4) => void;
  focusPaneInDirection: (direction: FocusDirection) => void;
  setSplitRatio: (splitId: string, ratio: number) => void;
  resetSplitRatio: (splitId: string) => void;
  applyTemplate: (template: LayoutTemplateId) => void;
  toggleZoom: (paneId?: PaneId) => void;
  togglePaneMode: (paneId?: PaneId) => void;
  addTab: (paneId?: PaneId, initialView?: PaneViewMode) => void;
  closeTab: (paneId?: PaneId, tabId?: TabId) => void;
  selectTab: (paneId: PaneId, tabId: TabId) => void;
  cycleTab: (direction: 'next' | 'prev', paneId?: PaneId) => void;
  toggleSyncLock: (paneId?: PaneId) => void;
  toggleKeepAlive: (paneId?: PaneId) => void;
  toggleBroadcast: () => void;
  setTabPath: (paneId: PaneId, path: string, tabId?: TabId) => void;
  setTabPathFromTerminal: (paneId: PaneId, tabId: TabId, path: string) => void;
  setTabPendingSyncPath: (paneId: PaneId, tabId: TabId, pendingSyncPath: string | null) => void;
  setTabTerminalSession: (paneId: PaneId, tabId: TabId, sessionId: string | null) => void;
  setTabShellProfile: (
    paneId: PaneId,
    tabId: TabId,
    shellProfileId: string,
    elevated?: boolean,
  ) => void;
  navigateBack: (paneId: PaneId, tabId?: TabId) => void;
  navigateForward: (paneId: PaneId, tabId?: TabId) => void;
  restoreWorkspaceSnapshot: (snapshot: {
    root: LayoutNode;
    panes: Record<PaneId, PaneState>;
    focusedPaneId?: PaneId;
    zoomedPaneId?: PaneId | null;
  }) => void;
  resetLayout: () => void;
}

function createInitialState() {
  const root = createLayoutFromTemplate('quad_2x2');
  return {
    root,
    activeTemplate: 'quad_2x2' as LayoutTemplateId,
    panes: buildInitialPanes(root),
    focusedPaneId: 'pane-1',
    zoomedPaneId: null as PaneId | null,
    broadcastEnabled: false,
  };
}

export const useLayoutStore = create<LayoutStoreState>((set) => ({
  ...createInitialState(),

  focusPane: (paneId) =>
    set((state) => {
      if (!hasPane(state.root, paneId) || state.focusedPaneId === paneId) {
        return state;
      }
      return { focusedPaneId: paneId };
    }),

  focusPaneByIndex: (index) =>
    set((state) => {
      const target = getPaneAtIndex(state.root, index);
      if (!target) return state;
      return {
        focusedPaneId: target,
        zoomedPaneId: state.zoomedPaneId ? target : null,
      };
    }),

  focusPaneInDirection: (direction) =>
    set((state) => {
      if (state.zoomedPaneId) {
        return state;
      }
      const neighbor = findNeighborInDirection(state.root, state.focusedPaneId, direction);
      if (!neighbor) return state;
      return { focusedPaneId: neighbor };
    }),

  setSplitRatio: (splitId, ratio) =>
    set((state) => {
      const nextRoot = updateTreeSplitRatio(state.root, splitId, ratio);
      if (nextRoot === state.root) return state;
      return { root: nextRoot };
    }),

  resetSplitRatio: (splitId) =>
    set((state) => {
      const nextRoot = resetTreeSplitRatio(state.root, splitId);
      if (nextRoot === state.root) return state;
      return { root: nextRoot };
    }),

  applyTemplate: (template) =>
    set((state) => {
      const nextRoot = createLayoutFromTemplate(template);
      const nextPanes = buildInitialPanes(nextRoot, state.panes);
      const visibleIds = collectPaneIds(nextRoot);
      const focusedPaneId = visibleIds.includes(state.focusedPaneId)
        ? state.focusedPaneId
        : (visibleIds[0] ?? 'pane-1');
      const zoomedPaneId =
        state.zoomedPaneId && visibleIds.includes(state.zoomedPaneId)
          ? state.zoomedPaneId
          : null;

      return {
        root: nextRoot,
        activeTemplate: template,
        panes: nextPanes,
        focusedPaneId,
        zoomedPaneId,
      };
    }),

  toggleZoom: (paneId) =>
    set((state) => {
      const target = paneId ?? state.focusedPaneId;
      if (!hasPane(state.root, target)) return state;
      return {
        focusedPaneId: target,
        zoomedPaneId: state.zoomedPaneId === target ? null : target,
      };
    }),

  togglePaneMode: (paneId) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      const activeTab = getActiveTab(pane);
      if (!pane || !activeTab) return state;

      const nextView: PaneViewMode = activeTab.activeView === 'explorer' ? 'terminal' : 'explorer';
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
        focusedPaneId: targetId,
        panes: {
          ...state.panes,
          [targetId]: {
            ...pane,
            tabs: nextTabs,
          },
        },
      };
    }),

  addTab: (paneId, initialView) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      if (!pane) return state;
      const currentTab = getActiveTab(pane);
      const newTab = createDefaultTab(targetId, {
        path: currentTab?.path ?? DEFAULT_FALLBACK_PATH,
        activeView: initialView ?? 'explorer',
      });
      return {
        focusedPaneId: targetId,
        panes: {
          ...state.panes,
          [targetId]: {
            ...pane,
            tabs: [...pane.tabs, newTab],
            activeTabId: newTab.id,
          },
        },
      };
    }),

  closeTab: (paneId, tabId) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      if (!pane) return state;
      const targetTabId = tabId ?? pane.activeTabId;

      // Last tab in pane: reset to a clean default explorer tab rather than closing the pane.
      if (pane.tabs.length <= 1) {
        const resetTab = createDefaultTab(targetId);
        return {
          panes: {
            ...state.panes,
            [targetId]: {
              ...pane,
              tabs: [resetTab],
              activeTabId: resetTab.id,
            },
          },
        };
      }

      const closingIdx = pane.tabs.findIndex((tab) => tab.id === targetTabId);
      if (closingIdx === -1) return state;

      const remaining = pane.tabs.filter((tab) => tab.id !== targetTabId);
      const fallbackTab = remaining[Math.min(closingIdx, remaining.length - 1)] ?? remaining[0];
      if (!fallbackTab) return state;

      const nextActiveTabId =
        pane.activeTabId === targetTabId ? fallbackTab.id : pane.activeTabId;

      return {
        panes: {
          ...state.panes,
          [targetId]: {
            ...pane,
            tabs: remaining,
            activeTabId: nextActiveTabId,
          },
        },
      };
    }),

  selectTab: (paneId, tabId) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane || !pane.tabs.some((tab) => tab.id === tabId)) return state;
      return {
        focusedPaneId: paneId,
        panes: {
          ...state.panes,
          [paneId]: {
            ...pane,
            activeTabId: tabId,
          },
        },
      };
    }),

  cycleTab: (direction, paneId) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      if (!pane || pane.tabs.length <= 1) return state;

      const idx = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId);
      const offset = direction === 'next' ? 1 : -1;
      const nextIdx = (idx + offset + pane.tabs.length) % pane.tabs.length;
      const nextTab = pane.tabs[nextIdx];
      if (!nextTab) return state;

      return {
        focusedPaneId: targetId,
        panes: {
          ...state.panes,
          [targetId]: {
            ...pane,
            activeTabId: nextTab.id,
          },
        },
      };
    }),

  toggleSyncLock: (paneId) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      const activeTab = getActiveTab(pane);
      if (!pane || !activeTab) return state;

      return {
        panes: {
          ...state.panes,
          [targetId]: {
            ...pane,
            tabs: pane.tabs.map((tab) =>
              tab.id === activeTab.id ? { ...tab, syncLocked: !tab.syncLocked } : tab,
            ),
          },
        },
      };
    }),

  toggleKeepAlive: (paneId) =>
    set((state) => {
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      const activeTab = getActiveTab(pane);
      if (!pane || !activeTab) return state;

      return {
        panes: {
          ...state.panes,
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
    }),

  toggleBroadcast: () =>
    set((state) => ({
      broadcastEnabled: !state.broadcastEnabled,
    })),

  setTabPath: (paneId, path, tabId) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      const targetTabId = tabId ?? pane.activeTabId;
      return {
        panes: {
          ...state.panes,
          [paneId]: {
            ...pane,
            tabs: pane.tabs.map((tab) => {
              if (tab.id !== targetTabId) return tab;
              if (tab.path.toLowerCase() === path.toLowerCase()) {
                return tab;
              }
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
    }),

  setTabPathFromTerminal: (paneId, tabId, path) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      return {
        panes: {
          ...state.panes,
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
    }),

  setTabPendingSyncPath: (paneId, tabId, pendingSyncPath) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      return {
        panes: {
          ...state.panes,
          [paneId]: {
            ...pane,
            tabs: pane.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, pendingSyncPath } : tab,
            ),
          },
        },
      };
    }),

  setTabTerminalSession: (paneId, tabId, sessionId) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      return {
        panes: {
          ...state.panes,
          [paneId]: {
            ...pane,
            tabs: pane.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, terminalSessionId: sessionId } : tab,
            ),
          },
        },
      };
    }),

  setTabShellProfile: (paneId, tabId, shellProfileId, elevated) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      return {
        panes: {
          ...state.panes,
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
    }),

  navigateBack: (paneId, tabId) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      const targetTabId = tabId ?? pane.activeTabId;
      return {
        panes: {
          ...state.panes,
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
    }),

  navigateForward: (paneId, tabId) =>
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      const targetTabId = tabId ?? pane.activeTabId;
      return {
        panes: {
          ...state.panes,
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
    }),

  restoreWorkspaceSnapshot: ({ root, panes, focusedPaneId, zoomedPaneId }) =>
    set(() => {
      const nextPanes = buildInitialPanes(root, panes);
      const visibleIds = collectPaneIds(root);
      const nextFocus =
        focusedPaneId && visibleIds.includes(focusedPaneId)
          ? focusedPaneId
          : (visibleIds[0] ?? 'pane-1');
      const nextZoom =
        zoomedPaneId && visibleIds.includes(zoomedPaneId) ? zoomedPaneId : null;
      return {
        root,
        panes: nextPanes,
        focusedPaneId: nextFocus,
        zoomedPaneId: nextZoom,
      };
    }),

  resetLayout: () => set(() => createInitialState()),
}));
