import { useCallback } from 'react';
import type { Preset } from '@/contracts/generated';
import {
  buildPresetFromWorkspace,
  collectPaneTemplateVars,
  collectStartupCommands,
  dtoToLayout,
  dtoToPanes,
  slugifyPresetId,
} from '@/domain/presets';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePresetStore } from '@/stores/presetStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';

export function usePresetActions(t: Translator, onKillAllTerminals?: () => void) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();

  const refreshPresets = useCallback(async () => {
    if (!isLiveBackend) return;
    const list = await api.presetList();
    usePresetStore.getState().setPresets(list);
    const tracked = await api.externalAppListTracked();
    usePresetStore.getState().setTrackedProcesses(tracked);
  }, [api, isLiveBackend]);

  const executeApplyPreset = useCallback(
    async (preset: Preset, options: { runStartupCommands: boolean; markTrusted?: boolean }) => {
      const prevPresetId = usePresetStore.getState().activePresetId;

      if (options.markTrusted && !preset.trustedStartupCommands && isLiveBackend) {
        const trustedPreset: Preset = { ...preset, trustedStartupCommands: true };
        await api.presetSave(trustedPreset).catch(() => {});
      }

      onKillAllTerminals?.();

      const nextRoot = dtoToLayout(preset.layout);
      const nextPanes = dtoToPanes(preset.panes, {
        runStartupCommands: options.runStartupCommands,
      });

      useLayoutStore.getState().restoreWorkspaceSnapshot({
        root: nextRoot,
        panes: nextPanes,
        activePresetId: preset.id,
      });
      usePresetStore.getState().setActivePresetId(preset.id);

      if (isLiveBackend) {
        const templateVars = collectPaneTemplateVars(nextPanes);
        try {
          const report = await api.presetApplyExternalApps(prevPresetId, preset, templateVars);
          const tracked = await api.externalAppListTracked();
          usePresetStore.getState().setTrackedProcesses(tracked);

          const timeoutAction = report.previousActions.find(
            (a) => a.status === 'graceful_timeout',
          );
          if (timeoutAction) {
            useUiStore.getState().setNoticeBanner({
              kind: 'info',
              message: t('preset.gracefulCloseTimeout', { name: timeoutAction.appName }),
            });
            return;
          }
          const failedAction = report.launchedActions.find((a) => a.status === 'failed');
          if (failedAction) {
            useUiStore.getState().setNoticeBanner({
              kind: 'error',
              message: `${failedAction.appName}: ${failedAction.detail ?? t('error.externalAppLaunchFailed')}`,
            });
            return;
          }
        } catch (err) {
          useUiStore.getState().setNoticeBanner({
            kind: 'error',
            message: err instanceof Error ? err.message : t('error.externalAppLaunchFailed'),
          });
          return;
        }
      }

      useUiStore.getState().setNoticeBanner({
        kind: 'info',
        message: t('preset.applied', { name: preset.name }),
      });
    },
    [api, isLiveBackend, onKillAllTerminals, t],
  );

  const applyPresetById = useCallback(
    async (id: string) => {
      if (!isLiveBackend) return;
      const preset = await api.presetGet(id);
      const confirmUntrusted =
        useSettingsStore.getState().settings.terminal.confirmBeforeRunUntrustedStartupCmd;
      const commands = collectStartupCommands(preset);

      if (!preset.trustedStartupCommands && confirmUntrusted && commands.length > 0) {
        usePresetStore.getState().setPendingUntrustedPreset(preset);
        useUiStore.getState().openModal('untrusted_startup');
        return;
      }

      await executeApplyPreset(preset, { runStartupCommands: true });
    },
    [api, executeApplyPreset, isLiveBackend],
  );

  const openNewPresetEditor = useCallback(() => {
    const layout = useLayoutStore.getState();
    const draft = buildPresetFromWorkspace({
      id: slugifyPresetId(`workspace-${Date.now().toString(36).slice(-4)}`),
      name: 'New Workspace Preset',
      description: '',
      trustedStartupCommands: true,
      root: layout.root,
      panes: layout.panes,
      externalApps: [],
    });
    usePresetStore.getState().setEditingPreset(draft);
    useUiStore.getState().openModal('preset_editor');
  }, []);

  const openEditPresetById = useCallback(
    async (id: string) => {
      if (!isLiveBackend) return;
      const preset = await api.presetGet(id);
      usePresetStore.getState().setEditingPreset(preset);
      useUiStore.getState().openModal('preset_editor');
    },
    [api, isLiveBackend],
  );

  const savePreset = useCallback(
    async (preset: Preset) => {
      const normalized: Preset = {
        ...preset,
        id: preset.id.trim() ? slugifyPresetId(preset.id) : slugifyPresetId(preset.name),
        updatedAtIso: new Date().toISOString(),
      };
      if (isLiveBackend) {
        await api.presetSave(normalized);
        await refreshPresets();
      }
      usePresetStore.getState().setEditingPreset(null);
      useUiStore.getState().closeModal();
      useUiStore.getState().setNoticeBanner({
        kind: 'info',
        message: t('preset.saved', { name: normalized.name }),
      });
    },
    [api, isLiveBackend, refreshPresets, t],
  );

  const deletePreset = useCallback(
    async (id: string) => {
      if (!isLiveBackend) return;
      await api.presetDelete(id);
      if (usePresetStore.getState().activePresetId === id) {
        usePresetStore.getState().setActivePresetId(null);
      }
      await refreshPresets();
      useUiStore.getState().setNoticeBanner({
        kind: 'info',
        message: t('preset.deleted'),
      });
    },
    [api, isLiveBackend, refreshPresets, t],
  );

  const stopTrackedProcess = useCallback(
    async (pid: number, force: boolean) => {
      if (!isLiveBackend) return;
      await api.externalAppStop(pid, force);
      const tracked = await api.externalAppListTracked();
      usePresetStore.getState().setTrackedProcesses(tracked);
      // Clear exited terminal reference if needed
      void useTerminalStore.getState();
    },
    [api, isLiveBackend],
  );

  return {
    refreshPresets,
    applyPresetById,
    executeApplyPreset,
    openNewPresetEditor,
    openEditPresetById,
    savePreset,
    deletePreset,
    stopTrackedProcess,
  };
}
