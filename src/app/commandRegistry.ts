import { commandBus } from '@/domain/commands';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';

export interface CommandRegistryOptions {
  onTerminateSession?: (sessionId: string) => void;
  onSyncPending?: (paneId: string, tabId: string, sessionId: string, targetPath: string) => void;
  onInsertPaths?: (sessionId: string, paths: string[]) => void;
  onCopyTerminal?: (sessionId: string) => void;
  onPasteTerminal?: (sessionId: string) => void;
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
      const activeTab = getActiveTab(state.panes[targetId]);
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
    commandBus.register('tab.new', ({ paneId, initialView }) => {
      useLayoutStore.getState().addTab(paneId, initialView);
    }),
    commandBus.register('tab.close', ({ paneId, tabId }) => {
      const state = useLayoutStore.getState();
      const targetId = paneId ?? state.focusedPaneId;
      const pane = state.panes[targetId];
      const closingTabId = tabId ?? pane?.activeTabId;
      const closingTab = pane?.tabs.find((t) => t.id === closingTabId);
      terminateIfLive(closingTab?.terminalSessionId);
      state.closeTab(paneId, tabId);
    }),
    commandBus.register('tab.cycle', ({ paneId, direction }) => {
      useLayoutStore.getState().cycleTab(direction, paneId);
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
