import { commandBus } from '@/domain/commands';
import { useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';

/**
 * Registers all application commands onto the central CommandBus.
 * UI buttons, context menus, command palette, and keybinding router all dispatch
 * through these identical CommandIds.
 */
export function registerCoreCommands(): () => void {
  const unsubscribers: Array<() => void> = [
    commandBus.register('pane.toggleMode', ({ paneId }) => {
      useLayoutStore.getState().togglePaneMode(paneId);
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
      useLayoutStore.getState().closeTab(paneId, tabId);
    }),
    commandBus.register('tab.cycle', ({ paneId, direction }) => {
      useLayoutStore.getState().cycleTab(direction, paneId);
    }),
    commandBus.register('sync.toggleLock', ({ paneId }) => {
      useLayoutStore.getState().toggleSyncLock(paneId);
    }),
    commandBus.register('terminal.toggleBroadcast', () => {
      useLayoutStore.getState().toggleBroadcast();
    }),
    commandBus.register('terminal.openShellMenu', ({ paneId }) => {
      const targetId = paneId ?? useLayoutStore.getState().focusedPaneId;
      useUiStore.getState().toggleShellMenu(targetId);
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
