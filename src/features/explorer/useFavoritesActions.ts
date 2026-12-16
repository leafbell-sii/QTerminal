import { useCallback } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { FavoriteNode } from '@/contracts/generated';
import {
  addFolder,
  moveFavoriteNode,
  removeBookmarkByPath,
  removeFavoriteNode,
  updateFavoriteNode,
  upsertBookmark,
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
    async (nextFavorites: FavoriteNode[]) => {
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

  const saveBookmark = useCallback(
    (parentFolderId: string | null, entry: { label: string; path: string }) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(upsertBookmark(current, parentFolderId, entry));
    },
    [persistFavorites],
  );

  const createFolder = useCallback(
    (parentFolderId: string | null, name: string): string => {
      const current = useExplorerStore.getState().favorites;
      const { nodes, createdId } = addFolder(current, parentFolderId, name);
      void persistFavorites(nodes);
      return createdId;
    },
    [persistFavorites],
  );

  const updateNode = useCallback(
    (
      nodeId: string,
      patch: { name?: string; label?: string; path?: string; parentFolderId?: string | null },
    ) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(updateFavoriteNode(current, nodeId, patch));
    },
    [persistFavorites],
  );

  const removeNode = useCallback(
    (nodeId: string) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(removeFavoriteNode(current, nodeId));
    },
    [persistFavorites],
  );

  const removeByPath = useCallback(
    (path: string) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(removeBookmarkByPath(current, path));
    },
    [persistFavorites],
  );

  const moveNode = useCallback(
    (sourceId: string, targetParentId: string | null, targetIndex?: number) => {
      const current = useExplorerStore.getState().favorites;
      void persistFavorites(moveFavoriteNode(current, sourceId, targetParentId, targetIndex));
    },
    [persistFavorites],
  );

  const replaceAll = useCallback(
    (nextNodes: FavoriteNode[]) => {
      void persistFavorites(nextNodes);
    },
    [persistFavorites],
  );

  return {
    saveBookmark,
    createFolder,
    updateNode,
    removeNode,
    removeByPath,
    moveNode,
    replaceAll,
  };
}
