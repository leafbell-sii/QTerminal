import { useCallback, useEffect, useRef, useState } from 'react';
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

  const expandedRef = useRef(expandedPaths);
  expandedRef.current = expandedPaths;

  // Reset inline tree state whenever workspace root directory changes.
  useEffect(() => {
    setExpandedPaths(new Set());
    setLoadingPaths(new Set());
    setChildrenByPath(new Map());
  }, [rootPath]);

  const loadFolderChildren = useCallback(
    async (folderPath: string) => {
      if (!isLiveBackend) return;
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.add(folderPath);
        return next;
      });
      try {
        const res = await api.explorerListDir(folderPath, showHiddenFiles);
        setChildrenByPath((prev) => {
          const next = new Map(prev);
          next.set(folderPath, res.entries);
          return next;
        });
      } catch (err) {
        setExpandedPaths((prev) => {
          const next = new Set(prev);
          next.delete(folderPath);
          return next;
        });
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
        setExpandedPaths((prev) => {
          const next = new Set(prev);
          next.delete(folderPath);
          return next;
        });
        return;
      }
      setExpandedPaths((prev) => {
        const next = new Set(prev);
        next.add(folderPath);
        return next;
      });
      void loadFolderChildren(folderPath);
    },
    [loadFolderChildren],
  );

  const expandFolder = useCallback(
    (folderPath: string) => {
      if (expandedRef.current.has(folderPath)) return;
      setExpandedPaths((prev) => {
        const next = new Set(prev);
        next.add(folderPath);
        return next;
      });
      void loadFolderChildren(folderPath);
    },
    [loadFolderChildren],
  );

  const collapseFolder = useCallback((folderPath: string) => {
    if (!expandedRef.current.has(folderPath)) return;
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      next.delete(folderPath);
      return next;
    });
  }, []);

  const refreshExpandedFolders = useCallback(async () => {
    if (!isLiveBackend) return;
    const targets = Array.from(expandedRef.current);
    if (targets.length === 0) return;

    const results = await Promise.allSettled(
      targets.map(async (dirPath) => ({
        dirPath,
        res: await api.explorerListDir(dirPath, showHiddenFiles),
      })),
    );

    const aliveExpanded = new Set<string>();
    const nextMap = new Map<string, FileEntry[]>();
    for (const outcome of results) {
      if (outcome.status === 'fulfilled') {
        aliveExpanded.add(outcome.value.dirPath);
        nextMap.set(outcome.value.dirPath, outcome.value.res.entries);
      }
    }
    setExpandedPaths(aliveExpanded);
    setChildrenByPath(nextMap);
  }, [api, isLiveBackend, showHiddenFiles]);

  // Re-fetch currently expanded folders when showHiddenFiles toggles.
  useEffect(() => {
    if (expandedRef.current.size > 0) {
      void refreshExpandedFolders();
    }
  }, [showHiddenFiles, refreshExpandedFolders]);

  return {
    expandedPaths,
    loadingPaths,
    childrenByPath,
    toggleExpand,
    expandFolder,
    collapseFolder,
    refreshExpandedFolders,
  };
}
