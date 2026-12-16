import type {
  AllConfigBundle,
  AppHealthDto,
  AppSettings,
  BackgroundTerminalDto,
  BatchOpResult,
  ClipboardFileEffect,
  ClipboardFiles,
  ConflictPolicy,
  CreateItemResult,
  DesktopNotificationRequest,
  DirListing,
  DriveInfo,
  ElevatedHelperDisconnectedEvent,
  ExternalAppApplyReport,
  ExternalAppStatusChangedEvent,
  ExternalDragResult,
  FileColorConfig,
  FileContentDto,
  FsDirChangedEvent,
  GitDirStatusDto,
  KeybindingOverridesFile,
  Preset,
  PresetSummary,
  PtyStreamEvent,
  RenameItemResult,
  SessionState,
  ShellProfile,
  SleepPreventionStateDto,
  TerminalAttachResponse,
  TerminalFormatDropPathsResponse,
  TerminalNotificationEvent,
  TerminalSessionsChangedEvent,
  TerminalSpawnRequest,
  TerminalSpawnResponse,
  TerminalSyncCdResponse,
  TrackedProcessDto,
  WriteFileResult,
} from './generated';

export type Unsubscribe = () => void;

export type ExternalDragDropEvent =
  | { type: 'enter' | 'over'; x: number; y: number }
  | { type: 'drop'; paths: string[]; x: number; y: number }
  | { type: 'leave' };

export interface BackendApi {
  getSystemHealth(): Promise<AppHealthDto>;
  windowConfirmClose(): Promise<void>;
  windowMinimize?(): Promise<void>;
  windowToggleMaximize?(): Promise<void>;
  windowClose?(): Promise<void>;
  windowStartDragging?(): Promise<void>;
  windowIsMaximized?(): Promise<boolean>;
  onWindowResized?(handler: () => void): Promise<Unsubscribe>;
  systemNotifyDesktop?(request: DesktopNotificationRequest): Promise<void>;
  systemSetSessionPreventSleep?(
    sessionId: string,
    enabled: boolean,
  ): Promise<SleepPreventionStateDto>;
  systemGetSleepPreventionState?(): Promise<SleepPreventionStateDto>;
  getIconUrl(iconKey: string, size?: 16 | 24 | 32): string;
  getThumbnailUrl?(path: string, size: 96 | 160, mtimeMs: number, fileSize: number): string;

  explorerListDir(path: string, includeHidden: boolean): Promise<DirListing>;
  explorerGetGitStatus?(path: string): Promise<GitDirStatusDto>;
  explorerListDrives(): Promise<DriveInfo[]>;
  explorerWatchDir(watchId: string, path: string): Promise<void>;
  explorerUnwatchDir(watchId: string): Promise<void>;
  explorerCopyItems(
    sources: string[],
    destDir: string,
    conflictPolicy: ConflictPolicy,
  ): Promise<BatchOpResult>;
  explorerMoveItems(
    sources: string[],
    destDir: string,
    conflictPolicy: ConflictPolicy,
  ): Promise<BatchOpResult>;
  explorerRenameItem(from: string, newName: string): Promise<RenameItemResult>;
  explorerCreateDir(parent: string, name: string): Promise<CreateItemResult>;
  explorerCreateFile(parent: string, name: string): Promise<CreateItemResult>;
  explorerDeleteItems(targets: string[], permanent: boolean): Promise<BatchOpResult>;
  explorerOpenDefault(path: string): Promise<void>;
  explorerRevealInOs(path: string): Promise<void>;
  explorerClipboardSet(paths: string[], effect: ClipboardFileEffect): Promise<void>;
  explorerClipboardGet(): Promise<ClipboardFiles | null>;
  explorerReadFilePreview(path: string, maxBytes?: number): Promise<FileContentDto>;
  explorerWriteTextFile(path: string, content: string): Promise<WriteFileResult>;
  explorerStartExternalDrag(paths: string[]): Promise<ExternalDragResult>;

  shellListProfiles(): Promise<ShellProfile[]>;
  terminalSpawn(
    request: TerminalSpawnRequest,
    onEvent: (event: PtyStreamEvent) => void,
  ): Promise<TerminalSpawnResponse>;
  terminalListSessions(): Promise<BackgroundTerminalDto[]>;
  terminalAttach(
    sessionId: string,
    onEvent: (event: PtyStreamEvent) => void,
  ): Promise<TerminalAttachResponse>;
  terminalDetach(sessionId: string): Promise<void>;
  terminalPopoutWt?(sessionId: string, title?: string | null): Promise<void>;
  terminalUpdateBinding(
    sessionId: string,
    paneId: string | null,
    tabId: string | null,
  ): Promise<void>;
  terminalWrite(sessionIds: string[], data: string): Promise<void>;
  terminalResize(sessionId: string, cols: number, rows: number): Promise<void>;
  terminalKill(sessionId: string): Promise<void>;
  terminalKillAll(): Promise<number>;
  terminalSyncCd(
    sessionId: string,
    targetWinPath: string,
    force?: boolean,
  ): Promise<TerminalSyncCdResponse>;
  terminalFormatDropPaths(
    sessionId: string,
    winPaths: string[],
  ): Promise<TerminalFormatDropPathsResponse>;

  settingsLoadAll(): Promise<AllConfigBundle>;
  settingsSave(settings: AppSettings): Promise<void>;
  keybindingsSave(overrides: KeybindingOverridesFile): Promise<void>;
  fileColorsSave(config: FileColorConfig): Promise<void>;
  sessionSave(session: SessionState): Promise<void>;

  presetList(): Promise<PresetSummary[]>;
  presetGet(id: string): Promise<Preset>;
  presetSave(preset: Preset): Promise<void>;
  presetDelete(id: string): Promise<void>;
  presetApplyExternalApps(
    prevPresetId: string | null,
    nextPreset: Preset,
    templateVars: Record<string, string>,
  ): Promise<ExternalAppApplyReport>;
  externalAppListTracked(): Promise<TrackedProcessDto[]>;
  externalAppStop(pid: number, force: boolean): Promise<void>;

  onFsDirChanged(handler: (event: FsDirChangedEvent) => void): Promise<Unsubscribe>;
  onElevatedHelperDisconnected(
    handler: (event: ElevatedHelperDisconnectedEvent) => void,
  ): Promise<Unsubscribe>;
  onExternalAppStatusChanged(
    handler: (event: ExternalAppStatusChangedEvent) => void,
  ): Promise<Unsubscribe>;
  onExternalDragDrop(handler: (event: ExternalDragDropEvent) => void): Promise<Unsubscribe>;
  onTerminalSessionsChanged(
    handler: (event: TerminalSessionsChangedEvent) => void,
  ): Promise<Unsubscribe>;
  onTerminalNotification?(
    handler: (event: TerminalNotificationEvent) => void,
  ): Promise<Unsubscribe>;
  onTerminalFocusSession?(handler: (sessionId: string) => void): Promise<Unsubscribe>;
  onSleepPreventionChanged?(
    handler: (state: SleepPreventionStateDto) => void,
  ): Promise<Unsubscribe>;
  onWindowConfirmCloseElevated(handler: () => void): Promise<Unsubscribe>;
}
