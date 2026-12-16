import type {
  ExternalAppConfig,
  LayoutNodeDto,
  Preset,
  PresetPaneDto,
  PresetTabDto,
  SessionState,
  WindowBounds,
  WorkspaceSessionDto,
} from '@/contracts/generated';
import type { LayoutNode, PaneId, PaneState, PaneTab } from '@/domain/layout';
import type { WorkspaceId, WorkspaceSession } from '@/domain/workspace';

export interface StartupCommandPreview {
  paneId: PaneId;
  tabId: string;
  command: string;
}

export function slugifyPresetId(name: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length > 0) {
    return ascii.slice(0, 48);
  }
  return `preset-${Date.now().toString(36)}`;
}

export function layoutToDto(node: LayoutNode): LayoutNodeDto {
  if (node.type === 'leaf') {
    return { type: 'leaf', paneId: node.paneId };
  }
  return {
    type: 'split',
    id: node.id,
    direction: node.direction,
    ratio: node.ratio,
    first: layoutToDto(node.first),
    second: layoutToDto(node.second),
  };
}

export function dtoToLayout(dto: LayoutNodeDto): LayoutNode {
  if (dto.type === 'leaf') {
    return { type: 'leaf', paneId: dto.paneId };
  }
  return {
    type: 'split',
    id: dto.id,
    direction: dto.direction,
    ratio: dto.ratio,
    first: dtoToLayout(dto.first),
    second: dtoToLayout(dto.second),
  };
}

export function panesToDto(panes: Record<PaneId, PaneState>): Record<string, PresetPaneDto> {
  const out: Record<string, PresetPaneDto> = {};
  for (const [paneId, pane] of Object.entries(panes)) {
    out[paneId] = {
      activeTabId: pane.activeTabId,
      kind: pane.kind ?? 'normal',
      tabs: pane.tabs.map(
        (tab): PresetTabDto => ({
          id: tab.id,
          activeView: tab.activeView,
          path: tab.path,
          shellProfileId: tab.shellProfileId,
          elevated: tab.elevated,
          syncLocked: tab.syncLocked,
          keepAliveOnSwitch: tab.keepAliveOnSwitch,
          startupCommand: tab.startupCommand ?? null,
          startupCommandWaitForPrompt: tab.startupCommandWaitForPrompt ?? true,
          ...(tab.customTitle ? { customTitle: tab.customTitle } : {}),
        }),
      ),
    };
  }
  return out;
}

export function dtoToPanes(
  panesDto: Record<string, PresetPaneDto | undefined>,
  options: { runStartupCommands?: boolean } = {},
): Record<PaneId, PaneState> {
  const runStartup = options.runStartupCommands ?? false;
  const out: Record<PaneId, PaneState> = {};

  for (const [paneId, paneDto] of Object.entries(panesDto)) {
    if (!paneDto) continue;
    const tabs: PaneTab[] = paneDto.tabs.map((tabDto) => {
      const hasStartup = runStartup && Boolean(tabDto.startupCommand?.trim());
      const shouldSpawnTerminal = tabDto.activeView === 'terminal' || hasStartup;
      return {
        id: tabDto.id,
        activeView: tabDto.activeView,
        path: tabDto.path,
        history: [tabDto.path],
        historyIndex: 0,
        terminalSessionId: shouldSpawnTerminal ? `pending-${tabDto.id}` : null,
        shellProfileId: tabDto.shellProfileId,
        elevated: tabDto.elevated,
        syncLocked: tabDto.syncLocked,
        keepAliveOnSwitch: tabDto.keepAliveOnSwitch,
        pendingSyncPath: null,
        startupCommand: runStartup ? (tabDto.startupCommand ?? null) : null,
        startupCommandWaitForPrompt: tabDto.startupCommandWaitForPrompt,
        customTitle: tabDto.customTitle ?? null,
      };
    });
    const fallbackActive = tabs[0]?.id ?? paneDto.activeTabId;
    out[paneId] = {
      id: paneId,
      kind: paneDto.kind === 'session_list' ? 'session_list' : 'normal',
      tabs,
      activeTabId: tabs.some((t) => t.id === paneDto.activeTabId)
        ? paneDto.activeTabId
        : fallbackActive,
    };
  }
  return out;
}

export function buildPresetFromWorkspace(params: {
  id: string;
  name: string;
  description: string;
  trustedStartupCommands: boolean;
  root: LayoutNode;
  panes: Record<PaneId, PaneState>;
  externalApps?: ExternalAppConfig[];
}): Preset {
  return {
    schemaVersion: 1,
    id: params.id,
    name: params.name,
    description: params.description,
    updatedAtIso: new Date().toISOString(),
    trustedStartupCommands: params.trustedStartupCommands,
    layout: layoutToDto(params.root),
    panes: panesToDto(params.panes),
    externalApps: params.externalApps ?? [],
  };
}

export function buildSessionFromWorkspaces(params: {
  activeWorkspaceId: WorkspaceId;
  workspaces: readonly WorkspaceSession[];
  windowBounds?: WindowBounds;
}): SessionState {
  const workspacesDto: WorkspaceSessionDto[] = params.workspaces.map((ws) => ({
    id: ws.id,
    name: ws.name,
    activePresetId: ws.activePresetId,
    activePaneId: ws.focusedPaneId,
    zoomedPaneId: ws.zoomedPaneId,
    layout: layoutToDto(ws.root),
    panes: panesToDto(ws.panes),
  }));

  return {
    schemaVersion: 2,
    activeWorkspaceId: params.activeWorkspaceId,
    workspaces: workspacesDto,
    window: params.windowBounds ?? {
      width: 1440,
      height: 900,
      x: 120,
      y: 80,
      maximized: false,
    },
  };
}

export function collectPaneTemplateVars(
  panes: Record<PaneId, PaneState>,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [paneId, pane] of Object.entries(panes)) {
    const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId) ?? pane.tabs[0];
    if (activeTab) {
      vars[`${paneId}.path`] = activeTab.path;
    }
  }
  return vars;
}

export function collectStartupCommands(preset: Preset): StartupCommandPreview[] {
  const commands: StartupCommandPreview[] = [];
  for (const [paneId, pane] of Object.entries(preset.panes)) {
    if (!pane) continue;
    for (const tab of pane.tabs) {
      const cmd = tab.startupCommand?.trim();
      if (cmd) {
        commands.push({ paneId, tabId: tab.id, command: cmd });
      }
    }
  }
  return commands;
}
