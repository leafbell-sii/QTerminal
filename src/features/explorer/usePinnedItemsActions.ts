import { useCallback } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import {
  syncPinnedOnDelete,
  syncPinnedOnMove,
  syncPinnedOnRename,
  togglePinnedItem,
  togglePinnedItemsBatch,
  type PinnedItemsByDir,
} from '@/domain/explorer';
import { useExplorerStore } from '@/stores/explorerStore';
import { useSettingsStore } from '@/stores/settingsStore';

interface UsePinnedItemsActionsParams {
  api: BackendApi;
  isLiveBackend: boolean;
  onError: (message: string) => void;
}

export function usePinnedItemsActions({
  api,
  isLiveBackend,
  onError,
}: UsePinnedItemsActionsParams) {
  const persistExplorerPinPatch = useCallback(
    async (patch: { prioritizePinnedItems?: boolean; pinnedItemsByDir?: PinnedItemsByDir }) => {
      const prevSettings = useSettingsStore.getState().settings;
      const nextSettings = {
        ...prevSettings,
        explorer: {
          ...prevSettings.explorer,
          ...(patch.prioritizePinnedItems !== undefined
            ? { prioritizePinnedItems: patch.prioritizePinnedItems }
            : {}),
          ...(patch.pinnedItemsByDir !== undefined
            ? { pinnedItemsByDir: patch.pinnedItemsByDir }
            : {}),
        },
      };
      useSettingsStore.getState().setSettings(nextSettings);
      if (patch.prioritizePinnedItems !== undefined) {
        useExplorerStore.getState().setPrioritizePinnedItems(patch.prioritizePinnedItems);
      }
      if (patch.pinnedItemsByDir !== undefined) {
        useExplorerStore.getState().setPinnedItemsByDir(patch.pinnedItemsByDir);
      }

      if (isLiveBackend) {
        try {
          await api.settingsSave(nextSettings);
        } catch (err) {
          onError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [api, isLiveBackend, onError],
  );

  const togglePrioritizePinned = useCallback(() => {
    const current = useExplorerStore.getState().prioritizePinnedItems;
    void persistExplorerPinPatch({ prioritizePinnedItems: !current });
  }, [persistExplorerPinPatch]);

  const togglePinItem = useCallback(
    (parentPath: string, itemName: string) => {
      const current = useExplorerStore.getState().pinnedItemsByDir;
      const next = togglePinnedItem(current, parentPath, itemName);
      if (next !== current) {
        void persistExplorerPinPatch({ pinnedItemsByDir: next });
      }
    },
    [persistExplorerPinPatch],
  );

  const togglePinItemsBatch = useCallback(
    (items: ReadonlyArray<{ parentPath: string; name: string }>) => {
      const current = useExplorerStore.getState().pinnedItemsByDir;
      const next = togglePinnedItemsBatch(current, items);
      if (next !== current) {
        void persistExplorerPinPatch({ pinnedItemsByDir: next });
      }
    },
    [persistExplorerPinPatch],
  );

  const syncRename = useCallback(
    (oldFullPath: string, newName: string) => {
      const current = useExplorerStore.getState().pinnedItemsByDir;
      const next = syncPinnedOnRename(current, oldFullPath, newName);
      if (next !== current) {
        void persistExplorerPinPatch({ pinnedItemsByDir: next });
      }
    },
    [persistExplorerPinPatch],
  );

  const syncMove = useCallback(
    (sourcePaths: readonly string[], destDir: string) => {
      const current = useExplorerStore.getState().pinnedItemsByDir;
      const next = syncPinnedOnMove(current, sourcePaths, destDir);
      if (next !== current) {
        void persistExplorerPinPatch({ pinnedItemsByDir: next });
      }
    },
    [persistExplorerPinPatch],
  );

  const syncDelete = useCallback(
    (deletedPaths: readonly string[]) => {
      const current = useExplorerStore.getState().pinnedItemsByDir;
      const next = syncPinnedOnDelete(current, deletedPaths);
      if (next !== current) {
        void persistExplorerPinPatch({ pinnedItemsByDir: next });
      }
    },
    [persistExplorerPinPatch],
  );

  return {
    togglePrioritizePinned,
    togglePinItem,
    togglePinItemsBatch,
    syncRename,
    syncMove,
    syncDelete,
  };
}
