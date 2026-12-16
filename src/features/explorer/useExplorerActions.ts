import { useCallback, useState } from 'react';
import type {
  ClipboardFileEffect,
  ConflictPolicy,
  DirListing,
  FileEntry,
} from '@/contracts/generated';
import type { BackendApi } from '@/contracts/backendApi';

export interface PendingPaste {
  sources: string[];
  effect: ClipboardFileEffect;
  conflictCount: number;
}

export interface CreateItemRequest {
  kind: 'folder' | 'file';
  targetDir: string;
}

interface UseExplorerActionsParams {
  api: BackendApi;
  isLiveBackend: boolean;
  currentPath: string;
  listing: DirListing | null;
  selectedEntries: readonly FileEntry[];
  onReload: (path: string) => Promise<void>;
  onError: (message: string) => void;
  onItemsRemoved?: (paths: string[]) => void;
  onItemsMoved?: (sources: string[], destDir: string) => void;
  onItemRenamed?: (oldPath: string, newName: string) => void;
  onItemCreated?: (targetDir: string) => void;
  setCutPaths: (paths: string[]) => void;
  clearCutPaths: () => void;
}

export function useExplorerActions({
  api,
  isLiveBackend,
  currentPath,
  listing,
  selectedEntries,
  onReload,
  onError,
  onItemsRemoved,
  onItemsMoved,
  onItemRenamed,
  onItemCreated,
  setCutPaths,
  clearCutPaths,
}: UseExplorerActionsParams) {
  const [pendingPaste, setPendingPaste] = useState<PendingPaste | null>(null);
  const [pendingPermDelete, setPendingPermDelete] = useState<string[] | null>(null);
  const [createRequest, setCreateRequest] = useState<CreateItemRequest | null>(null);

  const copyOrCut = useCallback(
    async (effect: ClipboardFileEffect) => {
      if (!isLiveBackend || selectedEntries.length === 0) return;
      const paths = selectedEntries.map((e) => e.path);
      try {
        await api.explorerClipboardSet(paths, effect);
        if (effect === 'cut') {
          setCutPaths(paths);
        } else {
          clearCutPaths();
        }
      } catch (e) {
        onError(String(e));
      }
    },
    [api, clearCutPaths, isLiveBackend, onError, selectedEntries, setCutPaths],
  );

  const executePaste = useCallback(
    async (sources: string[], effect: ClipboardFileEffect, policy: ConflictPolicy) => {
      try {
        if (effect === 'cut') {
          await api.explorerMoveItems(sources, currentPath, policy);
          clearCutPaths();
          onItemsMoved?.(sources, currentPath);
          onItemsRemoved?.(sources);
        } else {
          await api.explorerCopyItems(sources, currentPath, policy);
        }
        await onReload(currentPath);
      } catch (e) {
        onError(String(e));
      }
    },
    [api, clearCutPaths, currentPath, onError, onItemsMoved, onItemsRemoved, onReload],
  );

  const requestPaste = useCallback(async () => {
    if (!isLiveBackend) return;
    try {
      const clip = await api.explorerClipboardGet();
      if (!clip || clip.paths.length === 0) return;

      const existingNames = new Set(
        (listing?.entries ?? []).map((e) => e.name.toLowerCase()),
      );
      const conflictCount = clip.paths.filter((p) => {
        const base = p.split(/[\\/]/).pop()?.toLowerCase() ?? '';
        return existingNames.has(base);
      }).length;

      if (conflictCount > 0) {
        setPendingPaste({ sources: clip.paths, effect: clip.effect, conflictCount });
      } else {
        await executePaste(clip.paths, clip.effect, 'rename');
      }
    } catch (e) {
      onError(String(e));
    }
  }, [api, executePaste, isLiveBackend, listing, onError]);

  const requestDelete = useCallback(
    async (permanent: boolean) => {
      if (!isLiveBackend || selectedEntries.length === 0) return;
      const targets = selectedEntries.map((e) => e.path);
      if (permanent) {
        setPendingPermDelete(targets);
        return;
      }
      try {
        const res = await api.explorerDeleteItems(targets, false);
        onItemsRemoved?.(res.succeeded);
        await onReload(currentPath);
      } catch (e) {
        onError(String(e));
      }
    },
    [api, currentPath, isLiveBackend, onError, onItemsRemoved, onReload, selectedEntries],
  );

  const confirmPermanentDelete = useCallback(async () => {
    if (!pendingPermDelete) return;
    const targets = pendingPermDelete;
    setPendingPermDelete(null);
    try {
      const res = await api.explorerDeleteItems(targets, true);
      onItemsRemoved?.(res.succeeded);
      await onReload(currentPath);
    } catch (e) {
      onError(String(e));
    }
  }, [api, currentPath, onError, onItemsRemoved, onReload, pendingPermDelete]);

  const submitCreateItem = useCallback(
    async (name: string) => {
      if (!createRequest) return;
      const { kind, targetDir } = createRequest;
      setCreateRequest(null);
      if (!isLiveBackend) return;
      try {
        if (kind === 'folder') {
          await api.explorerCreateDir(targetDir, name);
        } else {
          await api.explorerCreateFile(targetDir, name);
        }
        onItemCreated?.(targetDir);
        await onReload(currentPath);
      } catch (e) {
        onError(String(e));
      }
    },
    [api, createRequest, currentPath, isLiveBackend, onError, onItemCreated, onReload],
  );

  const commitRename = useCallback(
    async (entry: FileEntry, newName: string) => {
      if (!isLiveBackend || newName === entry.name) return;
      try {
        await api.explorerRenameItem(entry.path, newName);
        onItemRenamed?.(entry.path, newName);
        await onReload(currentPath);
      } catch (e) {
        onError(String(e));
      }
    },
    [api, currentPath, isLiveBackend, onError, onItemRenamed, onReload],
  );

  return {
    pendingPaste,
    setPendingPaste,
    pendingPermDelete,
    setPendingPermDelete,
    createRequest,
    setCreateRequest,
    copyOrCut,
    executePaste,
    requestPaste,
    requestDelete,
    confirmPermanentDelete,
    submitCreateItem,
    commitRename,
  };
}
