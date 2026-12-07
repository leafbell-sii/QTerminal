import type {
  FocusDirection,
  LayoutTemplateId,
  PaneId,
  PaneViewMode,
  TabId,
} from '@/domain/layout';

export interface CommandPayloadMap {
  'pane.toggleMode': { paneId?: PaneId };
  'pane.focusIndex': { index: 1 | 2 | 3 | 4 };
  'pane.focusDirection': { direction: FocusDirection };
  'pane.toggleZoom': { paneId?: PaneId };
  'tab.new': { paneId?: PaneId; initialView?: PaneViewMode };
  'tab.close': { paneId?: PaneId; tabId?: TabId };
  'tab.cycle': { paneId?: PaneId; direction: 'next' | 'prev' };
  'sync.toggleLock': { paneId?: PaneId };
  'sync.applyPending': { paneId?: PaneId };
  'terminal.toggleBroadcast': undefined;
  'terminal.openShellMenu': { paneId?: PaneId };
  'terminal.copy': { paneId?: PaneId };
  'terminal.paste': { paneId?: PaneId };
  'terminal.insertPaths': { paneId: PaneId; paths: string[] };
  'preset.openPalette': undefined;
  'preset.apply': { presetId: string };
  'layout.applyTemplate': { template: LayoutTemplateId };
  'explorer.navigate': { paneId: PaneId; tabId?: TabId; path: string };
  'modal.close': undefined;
}

export type CommandId = keyof CommandPayloadMap;

export type CommandHandler<K extends CommandId> = (
  payload: CommandPayloadMap[K],
) => void | Promise<void>;

export type CommandInvocation<K extends CommandId = CommandId> = {
  [P in K]: CommandPayloadMap[P] extends undefined
    ? { commandId: P; payload?: undefined }
    : { commandId: P; payload: CommandPayloadMap[P] };
}[K];
