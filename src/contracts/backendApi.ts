import type {
  AppHealthDto,
  BatchOpResult,
  ClipboardFileEffect,
  ClipboardFiles,
  ConflictPolicy,
  CreateItemResult,
  DirListing,
  DriveInfo,
  FsDirChangedEvent,
  PtyStreamEvent,
  RenameItemResult,
  ShellProfile,
  TerminalSpawnRequest,
  TerminalSpawnResponse,
} from './generated';

export type Unsubscribe = () => void;

export interface BackendApi {
  getSystemHealth(): Promise<AppHealthDto>;
  getIconUrl(iconKey: string, size?: 16 | 24 | 32): string;

  explorerListDir(path: string, includeHidden: boolean): Promise<DirListing>;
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

  shellListProfiles(): Promise<ShellProfile[]>;
  terminalSpawn(
    request: TerminalSpawnRequest,
    onEvent: (event: PtyStreamEvent) => void,
  ): Promise<TerminalSpawnResponse>;
  terminalWrite(sessionIds: string[], data: string): Promise<void>;
  terminalResize(sessionId: string, cols: number, rows: number): Promise<void>;
  terminalKill(sessionId: string): Promise<void>;

  onFsDirChanged(handler: (event: FsDirChangedEvent) => void): Promise<Unsubscribe>;
}
