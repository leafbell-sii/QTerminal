import { useCallback, useEffect } from 'react';
import { buildSessionFromWorkspaces } from '@/domain/presets';
import { findTabForSession } from '@/domain/terminal';
import {
  CommandPaletteModal,
  PresetEditorModal,
  UntrustedStartupModal,
  usePresetActions,
} from '@/features/presets';
import { SettingsModal } from '@/features/settings';
import {
  BackgroundTerminalsModal,
  ElevatedCloseConfirmModal,
  terminalPool,
} from '@/features/terminal';
import { CloseWorkspaceModal } from '@/features/workspace';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePresetStore } from '@/stores/presetStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';

interface WorkspaceModalsProps {
  t: Translator;
}

export function WorkspaceModals({ t }: WorkspaceModalsProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const hydrated = useSettingsStore((s) => s.hydrated);

  // On preset.apply: clean up workspace-bound terminal sessions while keeping
  // detached background terminals alive so the user can manage them in the tracker.
  const killBoundWorkspaceTerminals = useCallback(() => {
    const panes = useLayoutStore.getState().panes;
    const sessions = Object.keys(useTerminalStore.getState().sessions);
    for (const sessionId of sessions) {
      if (findTabForSession(panes, sessionId) === null) {
        continue;
      }
      if (isLiveBackend) {
        void api.terminalKill(sessionId).catch(() => {});
      }
      terminalPool.destroy(sessionId);
      useTerminalStore.getState().removeSession(sessionId);
    }
  }, [api, isLiveBackend]);

  const {
    applyPresetById,
    executeApplyPreset,
    openNewPresetEditor,
    openEditPresetById,
    savePreset,
    deletePreset,
    stopTrackedProcess,
  } = usePresetActions(t, killBoundWorkspaceTerminals);

  const saveSessionNow = useCallback(() => {
    if (!isLiveBackend || !hydrated) return;
    const layout = useLayoutStore.getState();
    const snapshot = buildSessionFromWorkspaces({
      activeWorkspaceId: layout.activeWorkspaceId,
      workspaces: layout.workspaces,
      // Window geometry is persisted exclusively by Rust in window-state.json;
      // keep a schema-valid neutral placeholder in session.json for v2 compatibility.
      windowBounds: {
        width: 1440,
        height: 900,
        x: 120,
        y: 80,
        maximized: false,
      },
    });
    void api.sessionSave(snapshot).catch(() => {});
  }, [api, hydrated, isLiveBackend]);

  // 500ms debounced session.json auto-save whenever layout or activePresetId changes.
  useEffect(() => {
    if (!isLiveBackend || !hydrated) {
      return;
    }
    let timer: number | null = null;
    const scheduleSave = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(saveSessionNow, 500);
    };

    const unsubLayout = useLayoutStore.subscribe(scheduleSave);
    const unsubPreset = usePresetStore.subscribe((state, prev) => {
      if (state.activePresetId !== prev.activePresetId) {
        scheduleSave();
      }
    });
    window.addEventListener('beforeunload', saveSessionNow);

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      window.removeEventListener('beforeunload', saveSessionNow);
      unsubLayout();
      unsubPreset();
    };
  }, [api, hydrated, isLiveBackend, saveSessionNow]);

  return (
    <>
      <CommandPaletteModal
        t={t}
        onApplyPreset={(id) => void applyPresetById(id)}
        onEditPreset={(id) => void openEditPresetById(id)}
        onDeletePreset={(id) => void deletePreset(id)}
        onSaveNewPreset={openNewPresetEditor}
      />
      <PresetEditorModal
        t={t}
        onSave={(preset) => void savePreset(preset)}
        onStopProcess={(pid, force) => void stopTrackedProcess(pid, force)}
      />
      <UntrustedStartupModal
        t={t}
        onConfirm={(preset, opts) => void executeApplyPreset(preset, opts)}
      />
      <SettingsModal t={t} />
      <BackgroundTerminalsModal t={t} />
      <ElevatedCloseConfirmModal t={t} />
      <CloseWorkspaceModal
        t={t}
        onDestroyTerminalPoolSession={(id) => terminalPool.destroy(id)}
        onDetachTerminalPoolSession={(id) => terminalPool.detach(id)}
      />
    </>
  );
}
