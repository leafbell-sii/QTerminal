export {
  collectWorkspaceRunningSessions,
  collectWorkspaceSessionIds,
  deriveNextWorkspaceName,
  findTabAcrossWorkspaces,
  findTabByIdAcrossWorkspaces,
  reconcilePersistedSessionsAcrossWorkspaces,
  reorderWorkspaces,
  resolveNextActiveWorkspaceId,
} from './operations';
export type {
  ReconcileWorkspacesResult,
  WorkspaceId,
  WorkspaceRunningSummary,
  WorkspaceSession,
  WorkspaceSessionBinding,
  WorkspaceTabLocation,
} from './types';
