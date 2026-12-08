import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import type { BackendApi, ExternalDragDropEvent, Unsubscribe } from '@/contracts/backendApi';
import type {
  AllConfigBundle,
  AppHealthDto,
  AppSettings,
  BatchOpResult,
  ClipboardFileEffect,
  ClipboardFiles,
  ConflictPolicy,
  CreateItemResult,
  DirListing,
  DriveInfo,
  ElevatedHelperDisconnectedEvent,
  ExternalAppApplyReport,
  ExternalAppStatusChangedEvent,
  ExternalDragResult,
  FileColorConfig,
  FileContentDto,
  FsDirChangedEvent,
  KeybindingOverridesFile,
  Preset,
  PresetSummary,
  PtyStreamEvent,
  RenameItemResult,
  SessionState,
  ShellProfile,
  TerminalFormatDropPathsResponse,
  TerminalSpawnRequest,
  TerminalSpawnResponse,
  TerminalSyncCdResponse,
  TrackedProcessDto,
  WriteFileResult,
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

  async explorerReadFilePreview(path: string, maxBytes?: number): Promise<FileContentDto> {
    return invoke<FileContentDto>('explorer_read_file_preview', {
      path,
      maxBytes: maxBytes ?? null,
    });
  }

  async explorerWriteTextFile(path: string, content: string): Promise<WriteFileResult> {
    return invoke<WriteFileResult>('explorer_write_text_file', { path, content });
  }

  async explorerStartExternalDrag(paths: string[]): Promise<ExternalDragResult> {
    return invoke<ExternalDragResult>('explorer_start_external_drag', { paths });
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

  async settingsLoadAll(): Promise<AllConfigBundle> {
    return invoke<AllConfigBundle>('settings_load_all');
  }

  async settingsSave(settings: AppSettings): Promise<void> {
    return invoke<void>('settings_save', { settings });
  }

  async keybindingsSave(overrides: KeybindingOverridesFile): Promise<void> {
    return invoke<void>('keybindings_save', { overrides });
  }

  async fileColorsSave(config: FileColorConfig): Promise<void> {
    return invoke<void>('file_colors_save', { config });
  }

  async sessionSave(session: SessionState): Promise<void> {
    return invoke<void>('session_save', { session });
  }

  async presetList(): Promise<PresetSummary[]> {
    return invoke<PresetSummary[]>('preset_list');
  }

  async presetGet(id: string): Promise<Preset> {
    return invoke<Preset>('preset_get', { id });
  }

  async presetSave(preset: Preset): Promise<void> {
    return invoke<void>('preset_save', { preset });
  }

  async presetDelete(id: string): Promise<void> {
    return invoke<void>('preset_delete', { id });
  }

  async presetApplyExternalApps(
    prevPresetId: string | null,
    nextPreset: Preset,
    templateVars: Record<string, string>,
  ): Promise<ExternalAppApplyReport> {
    return invoke<ExternalAppApplyReport>('preset_apply_external_apps', {
      prevPresetId,
      nextPreset,
      templateVars,
    });
  }

  async externalAppListTracked(): Promise<TrackedProcessDto[]> {
    return invoke<TrackedProcessDto[]>('external_app_list_tracked');
  }

  async externalAppStop(pid: number, force: boolean): Promise<void> {
    return invoke<void>('external_app_stop', { pid, force });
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

  async onExternalAppStatusChanged(
    handler: (event: ExternalAppStatusChangedEvent) => void,
  ): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<ExternalAppStatusChangedEvent>(
      'external-app:status-changed',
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
