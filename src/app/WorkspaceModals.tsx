import { useCallback, useEffect } from 'react';
import { buildSessionFromWorkspace } from '@/domain/presets';
import {
  CommandPaletteModal,
  PresetEditorModal,
  UntrustedStartupModal,
  usePresetActions,
} from '@/features/presets';
import { SettingsModal } from '@/features/settings';
import { terminalPool } from '@/features/terminal';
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

  const killAllTerminals = useCallback(() => {
    const sessions = Object.keys(useTerminalStore.getState().sessions);
    for (const sessionId of sessions) {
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
  } = usePresetActions(t, killAllTerminals);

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
      timer = window.setTimeout(() => {
        const layout = useLayoutStore.getState();
        const activePresetId = usePresetStore.getState().activePresetId;
        const snapshot = buildSessionFromWorkspace({
          activePresetId,
          activePaneId: layout.focusedPaneId,
          zoomedPaneId: layout.zoomedPaneId,
          root: layout.root,
          panes: layout.panes,
          windowBounds: {
            width: window.innerWidth,
            height: window.innerHeight,
            x: window.screenX,
            y: window.screenY,
            maximized: false,
          },
        });
        void api.sessionSave(snapshot).catch(() => {});
      }, 500);
    };

    const unsubLayout = useLayoutStore.subscribe(scheduleSave);
    const unsubPreset = usePresetStore.subscribe((state, prev) => {
      if (state.activePresetId !== prev.activePresetId) {
        scheduleSave();
      }
    });

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      unsubLayout();
      unsubPreset();
    };
  }, [api, hydrated, isLiveBackend]);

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
    </>
  );
}
