import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { BackendApi, ExternalDragDropEvent, Unsubscribe } from '@/contracts/backendApi';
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
} from '@/contracts/generated';
import { buildIconUrl, buildThumbnailUrl } from './iconUrl';

export function isTauriRuntime(): boolean {
  return isTauri();
}

export class TauriBackend implements BackendApi {
  getIconUrl(iconKey: string, size: 16 | 24 | 32 = 16): string {
    return buildIconUrl(iconKey, size);
  }

  getThumbnailUrl(path: string, size: 96 | 160, mtimeMs: number, fileSize: number): string {
    return buildThumbnailUrl(path, size, mtimeMs, fileSize);
  }

  async getSystemHealth(): Promise<AppHealthDto> {
    return invoke<AppHealthDto>('system_health');
  }

  async windowConfirmClose(): Promise<void> {
    return invoke<void>('window_confirm_close');
  }

  async windowMinimize(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().minimize();
  }

  async windowToggleMaximize(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().toggleMaximize();
  }

  async windowClose(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().close();
  }

  async windowStartDragging(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().startDragging();
  }

  async windowIsMaximized(): Promise<boolean> {
    if (!isTauri()) return false;
    return getCurrentWindow().isMaximized();
  }

  async onWindowResized(handler: () => void): Promise<Unsubscribe> {
    if (!isTauri()) return () => {};
    const unlisten = await getCurrentWindow().onResized(() => {
      handler();
    });
    return unlisten;
  }

  async systemNotifyDesktop(request: DesktopNotificationRequest): Promise<void> {
    return invoke<void>('system_notify_desktop', { request });
  }

  async systemSetSessionPreventSleep(
    sessionId: string,
    enabled: boolean,
  ): Promise<SleepPreventionStateDto> {
    return invoke<SleepPreventionStateDto>('system_set_session_prevent_sleep', {
      sessionId,
      enabled,
    });
  }

  async systemGetSleepPreventionState(): Promise<SleepPreventionStateDto> {
    return invoke<SleepPreventionStateDto>('system_get_sleep_prevention_state');
  }

  async explorerListDir(path: string, includeHidden: boolean): Promise<DirListing> {
    return invoke<DirListing>('explorer_list_dir', { path, includeHidden });
  }

  async explorerGetGitStatus(path: string): Promise<GitDirStatusDto> {
    return invoke<GitDirStatusDto>('explorer_get_git_status', { path });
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

  async terminalListSessions(): Promise<BackgroundTerminalDto[]> {
    return invoke<BackgroundTerminalDto[]>('terminal_list_sessions');
  }

  async terminalAttach(
    sessionId: string,
    onEvent: (event: PtyStreamEvent) => void,
  ): Promise<TerminalAttachResponse> {
    const channel = new Channel<PtyStreamEvent>();
    channel.onmessage = onEvent;
    return invoke<TerminalAttachResponse>('terminal_attach', {
      sessionId,
      onEvent: channel,
    });
  }

  async terminalDetach(sessionId: string): Promise<void> {
    return invoke<void>('terminal_detach', { sessionId });
  }

  async terminalPopoutWt(sessionId: string, title?: string | null): Promise<void> {
    return invoke<void>('terminal_popout_wt', { sessionId, title: title ?? null });
  }

  async terminalUpdateBinding(
    sessionId: string,
    paneId: string | null,
    tabId: string | null,
  ): Promise<void> {
    return invoke<void>('terminal_update_binding', { sessionId, paneId, tabId });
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

  async terminalKillAll(): Promise<number> {
    return invoke<number>('terminal_kill_all');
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

  async onTerminalSessionsChanged(
    handler: (event: TerminalSessionsChangedEvent) => void,
  ): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<TerminalSessionsChangedEvent>(
      'terminal:sessions-changed',
      (evt) => {
        handler(evt.payload);
      },
    );
    return unlisten;
  }

  async onTerminalNotification(
    handler: (event: TerminalNotificationEvent) => void,
  ): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<TerminalNotificationEvent>('terminal:notification', (evt) => {
      handler(evt.payload);
    });
    return unlisten;
  }

  async onTerminalFocusSession(handler: (sessionId: string) => void): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<string>('terminal:focus-session', (evt) => {
      handler(evt.payload);
    });
    return unlisten;
  }

  async onSleepPreventionChanged(
    handler: (state: SleepPreventionStateDto) => void,
  ): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen<SleepPreventionStateDto>(
      'system:sleep-prevention-changed',
      (evt) => {
        handler(evt.payload);
      },
    );
    return unlisten;
  }

  async onWindowConfirmCloseElevated(handler: () => void): Promise<Unsubscribe> {
    if (!isTauri()) {
      return () => {};
    }
    const unlisten = await listen('window:confirm-close-elevated', () => {
      handler();
    });
    return unlisten;
  }
}

export const tauriBackend: BackendApi = new TauriBackend();
