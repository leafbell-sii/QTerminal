import { useCallback } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { FavoriteEntry } from '@/contracts/generated';
import {
  addFavorite,
  findFavoriteIndexByPath,
  moveFavorite,
  removeFavorite,
  updateFavorite,
} from '@/domain/explorer';
import { useExplorerStore } from '@/stores/explorerStore';
import { useSettingsStore } from '@/stores/settingsStore';

interface UseFavoritesActionsParams {
  api: BackendApi;
  isLiveBackend: boolean;
  onError: (message: string) => void;
}

export function useFavoritesActions({ api, isLiveBackend, onError }: UseFavoritesActionsParams) {
  const persistFavorites = useCallback(
    async (nextFavorites: FavoriteEntry[]) => {
      const prevSettings = useSettingsStore.getState().settings;
      const nextSettings = {
        ...prevSettings,
        explorer: {
          ...prevSettings.explorer,
          favorites: nextFavorites,
        },
      };
      useSettingsStore.getState().setSettings(nextSettings);
      useExplorerStore.getState().setFavorites(nextFavorites);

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

  const add = useCallback(
    (entry: FavoriteEntry) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(addFavorite(current, entry));
    },
    [persistFavorites],
  );

  const update = useCallback(
    (index: number, entry: FavoriteEntry) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(updateFavorite(current, index, entry));
    },
    [persistFavorites],
  );

  const remove = useCallback(
    (index: number) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(removeFavorite(current, index));
    },
    [persistFavorites],
  );

  const removeByPath = useCallback(
    (path: string) => {
      const current = useExplorerStore.getState().favorites;
      const idx = findFavoriteIndexByPath(current, path);
      if (idx >= 0) {
        void persistFavorites(removeFavorite(current, idx));
      }
    },
    [persistFavorites],
  );

  const reorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(moveFavorite(current, fromIndex, toIndex));
    },
    [persistFavorites],
  );

  return {
    add,
    update,
    remove,
    removeByPath,
    reorder,
  };
}
