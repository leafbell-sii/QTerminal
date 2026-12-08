import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { FileEntry } from '@/contracts/generated';

interface UseExplorerTreeParams {
  api: BackendApi;
  isLiveBackend: boolean;
  rootPath: string;
  showHiddenFiles: boolean;
  onError: (msg: string) => void;
}

export function useExplorerTree({
  api,
  isLiveBackend,
  rootPath,
  showHiddenFiles,
  onError,
}: UseExplorerTreeParams) {
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set());
  const [childrenByPath, setChildrenByPath] = useState<Map<string, FileEntry[]>>(() => new Map());

  const expandedRef = useRef<Set<string>>(expandedPaths);
  const rootVersionRef = useRef(0);

  // Reset inline tree state whenever workspace root directory changes.
  useEffect(() => {
    rootVersionRef.current += 1;
    const empty = new Set<string>();
    expandedRef.current = empty;
    setExpandedPaths(empty);
    setLoadingPaths(new Set());
    setChildrenByPath(new Map());
  }, [rootPath]);

  const loadFolderChildren = useCallback(
    async (folderPath: string) => {
      if (!isLiveBackend) return;
      const version = rootVersionRef.current;
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.add(folderPath);
        return next;
      });
      try {
        const res = await api.explorerListDir(folderPath, showHiddenFiles);
        if (rootVersionRef.current !== version) return;
        // Only cache children if the folder is still expanded (ignore if collapsed while loading).
        if (expandedRef.current.has(folderPath)) {
          setChildrenByPath((prev) => {
            const next = new Map(prev);
            next.set(folderPath, res.entries);
            return next;
          });
        }
      } catch (err) {
        if (rootVersionRef.current !== version) return;
        const nextExpanded = new Set(expandedRef.current);
        nextExpanded.delete(folderPath);
        expandedRef.current = nextExpanded;
        setExpandedPaths(nextExpanded);
        onError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingPaths((prev) => {
          if (!prev.has(folderPath)) return prev;
          const next = new Set(prev);
          next.delete(folderPath);
          return next;
        });
      }
    },
    [api, isLiveBackend, onError, showHiddenFiles],
  );

  const toggleExpand = useCallback(
    (folderPath: string) => {
      if (expandedRef.current.has(folderPath)) {
        const next = new Set(expandedRef.current);
        next.delete(folderPath);
        expandedRef.current = next;
        setExpandedPaths(next);
        return;
      }
      const next = new Set(expandedRef.current);
      next.add(folderPath);
      expandedRef.current = next;
      setExpandedPaths(next);
      void loadFolderChildren(folderPath);
    },
    [loadFolderChildren],
  );

  const expandFolder = useCallback(
    (folderPath: string) => {
      if (expandedRef.current.has(folderPath)) return;
      const next = new Set(expandedRef.current);
      next.add(folderPath);
      expandedRef.current = next;
      setExpandedPaths(next);
      void loadFolderChildren(folderPath);
    },
    [loadFolderChildren],
  );

  const collapseFolder = useCallback((folderPath: string) => {
    if (!expandedRef.current.has(folderPath)) return;
    const next = new Set(expandedRef.current);
    next.delete(folderPath);
    expandedRef.current = next;
    setExpandedPaths(next);
  }, []);

  const refreshExpandedFolders = useCallback(async () => {
    if (!isLiveBackend) return;
    const targets = Array.from(expandedRef.current);
    if (targets.length === 0) return;

    const version = rootVersionRef.current;
    const results = await Promise.allSettled(
      targets.map(async (dirPath) => ({
        dirPath,
        res: await api.explorerListDir(dirPath, showHiddenFiles),
      })),
    );
    if (rootVersionRef.current !== version) return;

    const failedPaths = new Set<string>();
    const refreshedEntries = new Map<string, FileEntry[]>();

    results.forEach((outcome, index) => {
      const targetPath = targets[index];
      if (!targetPath) return;
      if (outcome.status === 'fulfilled') {
        refreshedEntries.set(outcome.value.dirPath, outcome.value.res.entries);
      } else {
        failedPaths.add(targetPath);
      }
    });

    // Never overwrite expandedPaths with the pre-await snapshot!
    // Only prune folders that failed (e.g., deleted/renamed) while preserving any user collapse.
    if (failedPaths.size > 0) {
      let pruned = false;
      const nextExpanded = new Set(expandedRef.current);
      for (const failed of failedPaths) {
        if (nextExpanded.delete(failed)) {
          pruned = true;
        }
      }
      if (pruned) {
        expandedRef.current = nextExpanded;
        setExpandedPaths(nextExpanded);
      }
    }

    setChildrenByPath((prev) => {
      const next = new Map(prev);
      for (const failed of failedPaths) {
        next.delete(failed);
      }
      for (const [dirPath, entries] of refreshedEntries) {
        if (expandedRef.current.has(dirPath)) {
          next.set(dirPath, entries);
        }
      }
      return next;
    });
  }, [api, isLiveBackend, showHiddenFiles]);

  // Re-fetch currently expanded folders when showHiddenFiles toggles.
  useEffect(() => {
    if (expandedRef.current.size > 0) {
      void refreshExpandedFolders();
    }
  }, [showHiddenFiles, refreshExpandedFolders]);

  return useMemo(
    () => ({
      expandedPaths,
      loadingPaths,
      childrenByPath,
      toggleExpand,
      expandFolder,
      collapseFolder,
      refreshExpandedFolders,
    }),
    [
      expandedPaths,
      loadingPaths,
      childrenByPath,
      toggleExpand,
      expandFolder,
      collapseFolder,
      refreshExpandedFolders,
    ],
  );
}
