import { commandBus } from '@/domain/commands';
import { collectWorkspaceRunningSessions } from '@/domain/workspace';
import { useExplorerStore } from '@/stores/explorerStore';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';

export interface CommandRegistryOptions {
  onTerminateSession?: (sessionId: string) => void;
  onSyncPending?: (paneId: string, tabId: string, sessionId: string, targetPath: string) => void;
  onInsertPaths?: (sessionId: string, paths: string[]) => void;
  onCopyTerminal?: (sessionId: string) => void;
  onPasteTerminal?: (sessionId: string) => void;
  onTogglePreventSleep?: (sessionId: string) => void;
  onPopoutToWindowsTerminal?: (sessionId: string) => void;
}

/**
 * Registers all application commands onto the central CommandBus.
 * UI buttons, context menus, command palette, and keybinding router all dispatch
 * through these identical CommandIds.
 */
export function registerCoreCommands(options: CommandRegistryOptions = {}): () => void {
  const {
    onTerminateSession,
    onSyncPending,
    onInsertPaths,
    onCopyTerminal,
    onPasteTerminal,
    onTogglePreventSleep,
    onPopoutToWindowsTerminal,
  } = options;

  const terminateIfLive = (sessionId: string | null | undefined) => {
    if (sessionId && !sessionId.startsWith('pending-')) {
      onTerminateSession?.(sessionId);
    }
  };

  const unsubscribers: Array<() => void> = [
    commandBus.register('pane.toggleMode', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const targetPane = state.panes[targetId];
      if (!targetPane || targetPane.kind === 'session_list') return;
      const activeTab = getActiveTab(targetPane);
      const shouldKill =
        activeTab &&
        activeTab.activeView === 'terminal' &&
        !activeTab.keepAliveOnSwitch &&
        activeTab.terminalSessionId;
      if (shouldKill) {
        terminateIfLive(activeTab.terminalSessionId);
      }
      state.togglePaneMode(paneId);
    }),
    commandBus.register('pane.focusIndex', ({ index }) => {
      useLayoutStore.getState().focusPaneByIndex(index);
    }),
    commandBus.register('pane.focusDirection', ({ direction }) => {
      useLayoutStore.getState().focusPaneInDirection(direction);
    }),
    commandBus.register('pane.toggleZoom', ({ paneId }) => {
      useLayoutStore.getState().toggleZoom(paneId);
    }),
    commandBus.register('pane.split', ({ paneId, direction }) => {
      useLayoutStore.getState().splitPane(direction, paneId);
    }),
    commandBus.register('pane.close', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      if (!pane) return;
      const closed = state.closePane(targetId);
      if (!closed) return;
      for (const tab of pane.tabs) {
        terminateIfLive(tab.terminalSessionId);
      }
    }),
    commandBus.register('pane.setKind', ({ paneId, kind }) => {
      useLayoutStore.getState().setPaneKind(kind, paneId);
    }),
    commandBus.register('tab.new', ({ paneId, initialView }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      if (state.panes[targetId]?.kind === 'session_list') return;
      state.addTab(paneId, initialView);
    }),
    commandBus.register('tab.close', ({ paneId, tabId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      if (!pane || pane.kind === 'session_list') return;
      const closingTabId = tabId ?? pane.activeTabId;
      const closingTab = pane.tabs.find((t) => t.id === closingTabId);
      terminateIfLive(closingTab?.terminalSessionId);
      state.closeTab(paneId, tabId);
    }),
    commandBus.register('tab.cycle', ({ paneId, direction }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      if (state.panes[targetId]?.kind === 'session_list') return;
      state.cycleTab(direction, paneId);
    }),
    commandBus.register('tab.rename', ({ paneId, tabId, title }) => {
      const state = useLayoutStore.getState();
      const targetPaneId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetPaneId];
      if (!pane || pane.kind === 'session_list') return;
      const targetTabId = tabId ?? pane.activeTabId;
      state.renameTab(targetPaneId, targetTabId, title);
    }),
    commandBus.register('workspace.new', ({ name, template }) => {
      useLayoutStore.getState().addWorkspace({ name, template });
    }),
    commandBus.register('workspace.close', ({ workspaceId }) => {
      const layout = useLayoutStore.getState();
      const targetId = workspaceId ?? layout.activeWorkspaceId;
      const targetWs = layout.workspaces.find((w) => w.id === targetId);
      if (!targetWs) return;

      const sessionsMap = useTerminalStore.getState().sessions;
      const summary = collectWorkspaceRunningSessions(targetWs, sessionsMap);
      if (summary.runningSessionIds.length > 0) {
        useUiStore.getState().openCloseWorkspaceModal(targetId);
        return;
      }

      for (const sessionId of summary.allSessionIds) {
        terminateIfLive(sessionId);
      }
      layout.closeWorkspace(targetId);
    }),
    commandBus.register('workspace.select', ({ workspaceId }) => {
      useLayoutStore.getState().selectWorkspace(workspaceId);
    }),
    commandBus.register('workspace.focusIndex', ({ index }) => {
      useLayoutStore.getState().selectWorkspaceByIndex(index);
    }),
    commandBus.register('workspace.cycle', ({ direction }) => {
      useLayoutStore.getState().cycleWorkspace(direction);
    }),
    commandBus.register('workspace.rename', ({ workspaceId, name }) => {
      useLayoutStore.getState().renameWorkspace(workspaceId, name);
    }),
    commandBus.register('workspace.reorder', ({ fromIndex, toIndex }) => {
      useLayoutStore.getState().reorderWorkspace(fromIndex, toIndex);
    }),
    commandBus.register('sync.toggleLock', ({ paneId }) => {
      useLayoutStore.getState().toggleSyncLock(paneId);
    }),
    commandBus.register('sync.applyPending', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (
        activeTab &&
        activeTab.pendingSyncPath &&
        activeTab.terminalSessionId &&
        !activeTab.terminalSessionId.startsWith('pending-')
      ) {
        onSyncPending?.(
          targetId,
          activeTab.id,
          activeTab.terminalSessionId,
          activeTab.pendingSyncPath,
        );
      }
    }),
    commandBus.register('terminal.insertPaths', ({ paneId, paths }) => {
      const state = useLayoutStore.getState();
      const activeTab = getActiveTab(state.panes[paneId]);
      if (
        activeTab &&
        activeTab.terminalSessionId &&
        !activeTab.terminalSessionId.startsWith('pending-') &&
        paths.length > 0
      ) {
        onInsertPaths?.(activeTab.terminalSessionId, paths);
      }
    }),
    commandBus.register('terminal.toggleBroadcast', () => {
      useLayoutStore.getState().toggleBroadcast();
    }),
    commandBus.register('terminal.openShellMenu', ({ paneId }) => {
      const targetId = paneId ?? useLayoutStore.getState().focusedPaneId;
      useUiStore.getState().toggleShellMenu(targetId);
    }),
    commandBus.register('terminal.killActive', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (!activeTab) return;
      if (activeTab.terminalSessionId) {
        terminateIfLive(activeTab.terminalSessionId);
        state.clearTabTerminalSession(
          targetId,
          activeTab.id,
          activeTab.activeView === 'terminal',
        );
      }
    }),
    commandBus.register('terminal.popoutWt', ({ paneId, sessionId }) => {
      if (sessionId && !sessionId.startsWith('pending-')) {
        onPopoutToWindowsTerminal?.(sessionId);
        return;
      }
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (activeTab?.terminalSessionId && !activeTab.terminalSessionId.startsWith('pending-')) {
        onPopoutToWindowsTerminal?.(activeTab.terminalSessionId);
      }
    }),
    commandBus.register('terminal.togglePreventSleep', ({ paneId, sessionId }) => {
      if (sessionId && !sessionId.startsWith('pending-')) {
        onTogglePreventSleep?.(sessionId);
        return;
      }
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (activeTab?.terminalSessionId && !activeTab.terminalSessionId.startsWith('pending-')) {
        onTogglePreventSleep?.(activeTab.terminalSessionId);
      }
    }),
    commandBus.register('terminal.openBackgroundManager', () => {
      const ui = useUiStore.getState();
      if (ui.activeModal === 'background_terminals') {
        ui.closeModal();
      } else {
        ui.openModal('background_terminals');
      }
    }),
    commandBus.register('terminal.copy', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (
        activeTab &&
        activeTab.activeView === 'terminal' &&
        activeTab.terminalSessionId &&
        !activeTab.terminalSessionId.startsWith('pending-')
      ) {
        onCopyTerminal?.(activeTab.terminalSessionId);
      }
    }),
    commandBus.register('terminal.paste', ({ paneId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const activeTab = getActiveTab(state.panes[targetId]);
      if (
        activeTab &&
        activeTab.activeView === 'terminal' &&
        activeTab.terminalSessionId &&
        !activeTab.terminalSessionId.startsWith('pending-')
      ) {
        onPasteTerminal?.(activeTab.terminalSessionId);
      }
    }),
    commandBus.register('layout.applyTemplate', ({ template }) => {
      useLayoutStore.getState().applyTemplate(template);
    }),
    commandBus.register('explorer.navigate', ({ paneId, tabId, path }) => {
      useLayoutStore.getState().setTabPath(paneId, path, tabId);
    }),
    commandBus.register('explorer.openFilter', ({ paneId }) => {
      const targetId = paneId ?? useLayoutStore.getState().focusedPaneId;
      useExplorerStore.getState().requestFilterFocus(targetId);
    }),
    commandBus.register('preset.openPalette', () => {
      const ui = useUiStore.getState();
      if (ui.activeModal === 'command_palette') {
        ui.closeModal();
      } else {
        ui.openModal('command_palette');
      }
    }),
    commandBus.register('modal.close', () => {
      useUiStore.getState().closeModal();
    }),
  ];

  return () => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
  };
}
