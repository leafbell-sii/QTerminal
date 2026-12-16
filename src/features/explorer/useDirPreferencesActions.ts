import { useCallback, useEffect, useRef } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { ExplorerViewMode } from '@/contracts/generated';
import {
  DIR_PREFERENCES_MAX_ENTRIES,
  pruneDirPreferencesOnDelete,
  remapDirPreferencesOnMove,
  remapDirPreferencesOnRename,
  toProtocolSortField,
  upsertDirPreferenceLru,
  type SortByDirMap,
  type SortField,
  type SortOrder,
  type ViewModeByDirMap,
} from '@/domain/explorer';
import { useExplorerStore } from '@/stores/explorerStore';
import { useSettingsStore } from '@/stores/settingsStore';

interface UseDirPreferencesActionsParams {
  api: BackendApi;
  isLiveBackend: boolean;
  onError: (message: string) => void;
}

const PERSIST_DEBOUNCE_MS = 250;

export function useDirPreferencesActions({
  api,
  isLiveBackend,
  onError,
}: UseDirPreferencesActionsParams) {
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const schedulePersist = useCallback(
    (patch: { sortByDir?: SortByDirMap; viewModeByDir?: ViewModeByDirMap }) => {
      const prevSettings = useSettingsStore.getState().settings;
      const nextSettings = {
        ...prevSettings,
        explorer: {
          ...prevSettings.explorer,
          ...(patch.sortByDir !== undefined ? { sortByDir: patch.sortByDir } : {}),
          ...(patch.viewModeByDir !== undefined ? { viewModeByDir: patch.viewModeByDir } : {}),
        },
      };
      useSettingsStore.getState().setSettings(nextSettings);
      if (patch.sortByDir !== undefined) {
        useExplorerStore.getState().setSortByDir(patch.sortByDir);
      }
      if (patch.viewModeByDir !== undefined) {
        useExplorerStore.getState().setViewModeByDir(patch.viewModeByDir);
      }

      if (!isLiveBackend) return;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const latest = useSettingsStore.getState().settings;
        void api.settingsSave(latest).catch((err) => {
          onError(err instanceof Error ? err.message : String(err));
        });
      }, PERSIST_DEBOUNCE_MS);
    },
    [api, isLiveBackend, onError],
  );

  const setDirSort = useCallback(
    (dirPath: string, field: SortField, order: SortOrder) => {
      const current = useExplorerStore.getState().sortByDir;
      const next = upsertDirPreferenceLru(
        current,
        dirPath,
        {
          field: toProtocolSortField(field),
          order,
          updatedAtMs: Date.now(),
        },
        DIR_PREFERENCES_MAX_ENTRIES,
      );
      schedulePersist({ sortByDir: next });
    },
    [schedulePersist],
  );

  const setDirViewMode = useCallback(
    (dirPath: string, mode: ExplorerViewMode) => {
      const current = useExplorerStore.getState().viewModeByDir;
      const next = upsertDirPreferenceLru(
        current,
        dirPath,
        {
          mode,
          updatedAtMs: Date.now(),
        },
        DIR_PREFERENCES_MAX_ENTRIES,
      );
      schedulePersist({ viewModeByDir: next });
    },
    [schedulePersist],
  );

  const syncRename = useCallback(
    (oldFullPath: string, newName: string) => {
      const state = useExplorerStore.getState();
      const nextSort = remapDirPreferencesOnRename(state.sortByDir, oldFullPath, newName);
      const nextView = remapDirPreferencesOnRename(state.viewModeByDir, oldFullPath, newName);
      if (nextSort !== state.sortByDir || nextView !== state.viewModeByDir) {
        schedulePersist({
          ...(nextSort !== state.sortByDir ? { sortByDir: nextSort } : {}),
          ...(nextView !== state.viewModeByDir ? { viewModeByDir: nextView } : {}),
        });
      }
    },
    [schedulePersist],
  );

  const syncMove = useCallback(
    (sourcePaths: readonly string[], destDir: string) => {
      const state = useExplorerStore.getState();
      const nextSort = remapDirPreferencesOnMove(state.sortByDir, sourcePaths, destDir);
      const nextView = remapDirPreferencesOnMove(state.viewModeByDir, sourcePaths, destDir);
      if (nextSort !== state.sortByDir || nextView !== state.viewModeByDir) {
        schedulePersist({
          ...(nextSort !== state.sortByDir ? { sortByDir: nextSort } : {}),
          ...(nextView !== state.viewModeByDir ? { viewModeByDir: nextView } : {}),
        });
      }
    },
    [schedulePersist],
  );

  const syncDelete = useCallback(
    (deletedPaths: readonly string[]) => {
      const state = useExplorerStore.getState();
      const nextSort = pruneDirPreferencesOnDelete(state.sortByDir, deletedPaths);
      const nextView = pruneDirPreferencesOnDelete(state.viewModeByDir, deletedPaths);
      if (nextSort !== state.sortByDir || nextView !== state.viewModeByDir) {
        schedulePersist({
          ...(nextSort !== state.sortByDir ? { sortByDir: nextSort } : {}),
          ...(nextView !== state.viewModeByDir ? { viewModeByDir: nextView } : {}),
        });
      }
    },
    [schedulePersist],
  );

  return {
    setDirSort,
    setDirViewMode,
    syncRename,
    syncMove,
    syncDelete,
  };
}
