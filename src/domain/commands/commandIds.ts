import type {
  FocusDirection,
  LayoutTemplateId,
  PaneId,
  PaneKind,
  PaneViewMode,
  SplitDirection,
  TabId,
} from '@/domain/layout';

export interface CommandPayloadMap {
  'pane.toggleMode': { paneId?: PaneId };
  'pane.focusIndex': { index: number };
  'pane.focusDirection': { direction: FocusDirection };
  'pane.toggleZoom': { paneId?: PaneId };
  'pane.split': { paneId?: PaneId; direction: SplitDirection };
  'pane.close': { paneId?: PaneId };
  'pane.setKind': { paneId?: PaneId; kind: PaneKind };
  'tab.new': { paneId?: PaneId; initialView?: PaneViewMode };
  'tab.close': { paneId?: PaneId; tabId?: TabId };
  'tab.cycle': { paneId?: PaneId; direction: 'next' | 'prev' };
  'tab.rename': { paneId?: PaneId; tabId?: TabId; title: string | null };
  'workspace.new': { name?: string; template?: LayoutTemplateId };
  'workspace.close': { workspaceId?: string };
  'workspace.select': { workspaceId: string };
  'workspace.focusIndex': { index: number };
  'workspace.cycle': { direction: 'next' | 'prev' };
  'workspace.rename': { workspaceId: string; name: string };
  'workspace.reorder': { fromIndex: number; toIndex: number };
  'sync.toggleLock': { paneId?: PaneId };
  'sync.applyPending': { paneId?: PaneId };
  'terminal.toggleBroadcast': undefined;
  'terminal.openShellMenu': { paneId?: PaneId };
  'terminal.killActive': { paneId?: PaneId };
  'terminal.popoutWt': { paneId?: PaneId; sessionId?: string };
  'terminal.togglePreventSleep': { paneId?: PaneId; sessionId?: string };
  'terminal.openBackgroundManager': undefined;
  'terminal.copy': { paneId?: PaneId };
  'terminal.paste': { paneId?: PaneId };
  'terminal.insertPaths': { paneId: PaneId; paths: string[] };
  'preset.openPalette': undefined;
  'preset.apply': { presetId: string };
  'layout.applyTemplate': { template: LayoutTemplateId };
  'explorer.navigate': { paneId: PaneId; tabId?: TabId; path: string };
  'explorer.openFilter': { paneId?: PaneId };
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
