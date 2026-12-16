import type {
  LayoutNode,
  LayoutTemplateId,
  PaneId,
  PaneState,
  TabId,
} from '@/domain/layout';

export type WorkspaceId = string;

export interface WorkspaceSession {
  id: WorkspaceId;
  name: string;
  root: LayoutNode;
  activeTemplate: LayoutTemplateId;
  panes: Record<PaneId, PaneState>;
  focusedPaneId: PaneId;
  zoomedPaneId: PaneId | null;
  broadcastEnabled: boolean;
  broadcastExcludedPaneIds: Record<PaneId, boolean>;
  activePresetId: string | null;
}

export interface WorkspaceTabLocation {
  workspaceId: WorkspaceId;
  paneId: PaneId;
  tabId: TabId;
}

export interface WorkspaceSessionBinding {
  workspaceId: WorkspaceId;
  paneId: PaneId;
  tabId: TabId;
  sessionId: string;
  cwd: string;
}

export interface ReconcileWorkspacesResult {
  bindings: WorkspaceSessionBinding[];
  detachedSessionIds: string[];
}

export interface WorkspaceRunningSummary {
  runningSessionIds: string[];
  elevatedSessionIds: string[];
  allSessionIds: string[];
}
