import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import type { BackendApi, ExternalDragDropEvent, Unsubscribe } from '@/contracts/backendApi';
import type {
  AppHealthDto,
  BatchOpResult,
  ClipboardFileEffect,
  ClipboardFiles,
  ConflictPolicy,
  CreateItemResult,
  DirListing,
  DriveInfo,
  ElevatedHelperDisconnectedEvent,
  FsDirChangedEvent,
  PtyStreamEvent,
  RenameItemResult,
  ShellProfile,
  TerminalFormatDropPathsResponse,
  TerminalSpawnRequest,
  TerminalSpawnResponse,
  TerminalSyncCdResponse,
} from '@/contracts/generated';
import { buildIconUrl } from './iconUrl';

export function isTauriRuntime(): boolean {
  return isTauri();
}

export class TauriBackend implements BackendApi {
  getIconUrl(iconKey: string, size: 16 | 24 | 32 = 16): string {
    return buildIconUrl(iconKey, size);
  }

  async getSystemHealth(): Promise<AppHealthDto> {
    return invoke<AppHealthDto>('system_health');
  }

  async explorerListDir(path: string, includeHidden: boolean): Promise<DirListing> {
    return invoke<DirListing>('explorer_list_dir', { path, includeHidden });
  }

  async explorerListDrives(): Promise<DriveInfo[]> {
    return invoke<DriveInfo[]>('explorer_list_drives');
  }

  async explorerWatchDir(watchId: string, path: string): Promise<void> {
    return invoke<void>('explorer_watch_dir', { watchId, path });
  }

  async explorerUnwatchDir(watchId: string): Promise<void> {
    return invoke<void>('explorer_unwatch_dir', { watchId });
  }

  async explorerCopyItems(
    sources: string[],
    destDir: string,
    conflictPolicy: ConflictPolicy,
  ): Promise<BatchOpResult> {
    return invoke<BatchOpResult>('explorer_copy_items', {
      sources,
      destDir,
      conflictPolicy,
    });
  }

  async explorerMoveItems(
    sources: string[],
    destDir: string,
    conflictPolicy: ConflictPolicy,
  ): Promise<BatchOpResult> {
    return invoke<BatchOpResult>('explorer_move_items', {
      sources,
      destDir,
      conflictPolicy,
    });
  }

  async explorerRenameItem(from: string, newName: string): Promise<RenameItemResult> {
    return invoke<RenameItemResult>('explorer_rename_item', { from, newName });
  }

  async explorerCreateDir(parent: string, name: string): Promise<CreateItemResult> {
    return invoke<CreateItemResult>('explorer_create_dir', { parent, name });
  }

  async explorerCreateFile(parent: string, name: string): Promise<CreateItemResult> {
    return invoke<CreateItemResult>('explorer_create_file', { parent, name });
  }

  async explorerDeleteItems(targets: string[], permanent: boolean): Promise<BatchOpResult> {
    return invoke<BatchOpResult>('explorer_delete_items', { targets, permanent });
  }

  async explorerOpenDefault(path: string): Promise<void> {
    return invoke<void>('explorer_open_default', { path });
  }

  async explorerRevealInOs(path: string): Promise<void> {
    return invoke<void>('explorer_reveal_in_os', { path });
  }

  async explorerClipboardSet(paths: string[], effect: ClipboardFileEffect): Promise<void> {
    return invoke<void>('explorer_clipboard_set', { paths, effect });
  }

  async explorerClipboardGet(): Promise<ClipboardFiles | null> {
    return invoke<ClipboardFiles | null>('explorer_clipboard_get');
  }

  async shellListProfiles(): Promise<ShellProfile[]> {
    return invoke<ShellProfile[]>('shell_list_profiles');
  }

  async terminalSpawn(
    request: TerminalSpawnRequest,
    onEvent: (event: PtyStreamEvent) => void,
  ): Promise<TerminalSpawnResponse> {
    const channel = new Channel<PtyStreamEvent>();
    channel.onmessage = onEvent;
    return invoke<TerminalSpawnResponse>('terminal_spawn', {
      request,
      onEvent: channel,
    });
  }

  async terminalWrite(sessionIds: string[], data: string): Promise<void> {
    return invoke<void>('terminal_write', { sessionIds, data });
  }

  async terminalResize(sessionId: string, cols: number, rows: number): Promise<void> {
    return invoke<void>('terminal_resize', { sessionId, cols, rows });
  }

  async terminalKill(sessionId: string): Promise<void> {
    return invoke<void>('terminal_kill', { sessionId });
  }

  async terminalSyncCd(
    sessionId: string,
    targetWinPath: string,
    force = false,
  ): Promise<TerminalSyncCdResponse> {
    return invoke<TerminalSyncCdResponse>('terminal_sync_cd', {
      sessionId,
      targetWinPath,
      force,
    });
  }

  async terminalFormatDropPaths(
    sessionId: string,
    winPaths: string[],
  ): Promise<TerminalFormatDropPathsResponse> {
    return invoke<TerminalFormatDropPathsResponse>('terminal_format_drop_paths', {
      sessionId,
      winPaths,
    });
  }

  async onFsDirChanged(handler: (event: FsDirChangedEvent) => void): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<FsDirChangedEvent>('fs:dir-changed', (evt) => {
      handler(evt.payload);
    });
    return unlisten;
  }

  async onElevatedHelperDisconnected(
    handler: (event: ElevatedHelperDisconnectedEvent) => void,
  ): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<ElevatedHelperDisconnectedEvent>(
      'elevated-helper:disconnected',
      (evt) => {
        handler(evt.payload);
      },
    );
    return unlisten;
  }

  async onExternalDragDrop(handler: (event: ExternalDragDropEvent) => void): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const dpr = () => window.devicePixelRatio || 1;
    const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === 'enter' || payload.type === 'over') {
        const scale = dpr();
        handler({
          type: payload.type,
          x: payload.position.x / scale,
          y: payload.position.y / scale,
        });
      } else if (payload.type === 'drop') {
        const scale = dpr();
        handler({
          type: 'drop',
          paths: payload.paths,
          x: payload.position.x / scale,
          y: payload.position.y / scale,
        });
      } else {
        handler({ type: 'leave' });
      }
    });
    return unlisten;
  }
}

export const tauriBackend: BackendApi = new TauriBackend();
