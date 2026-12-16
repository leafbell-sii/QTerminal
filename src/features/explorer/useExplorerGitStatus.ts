import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { GitDirStatusDto } from '@/contracts/generated';
import { buildGitStatusLookup, type GitStatusLookup } from '@/domain/explorer';
import { useExplorerStore } from '@/stores/explorerStore';

interface UseExplorerGitStatusParams {
  api: BackendApi;
  isLiveBackend: boolean;
  isActiveWorkspace: boolean;
  dirPath: string;
  listingRefreshToken: number;
}

export interface UseExplorerGitStatusResult {
  gitLookup: GitStatusLookup | null;
  gitBranch: string | null;
}

const GIT_REFRESH_DEBOUNCE_MS = 250;

export function useExplorerGitStatus({
  api,
  isLiveBackend,
  isActiveWorkspace,
  dirPath,
  listingRefreshToken,
}: UseExplorerGitStatusParams): UseExplorerGitStatusResult {
  const gitRefreshSeq = useExplorerStore((s) => s.gitRefreshSeq);
  const [dto, setDto] = useState<GitDirStatusDto | null>(null);
  const reqSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  const fetchGitStatus = useCallback(
    (targetPath: string) => {
      if (!isLiveBackend || !api.explorerGetGitStatus || !targetPath.trim()) {
        setDto(null);
        return;
      }
      const seq = ++reqSeqRef.current;
      void api
        .explorerGetGitStatus(targetPath)
        .then((res) => {
          if (reqSeqRef.current === seq) {
            setDto(res.isRepo ? res : null);
          }
        })
        .catch(() => {
          if (reqSeqRef.current === seq) {
            setDto(null);
          }
        });
    },
    [api, isLiveBackend],
  );

  const scheduleFetch = useCallback(
    (targetPath: string, immediate: boolean) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (immediate) {
        fetchGitStatus(targetPath);
        return;
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        fetchGitStatus(targetPath);
      }, GIT_REFRESH_DEBOUNCE_MS);
    },
    [fetchGitStatus],
  );

  // Immediate fetch when path changes or workspace becomes active.
  useEffect(() => {
    if (!isActiveWorkspace) return;
    scheduleFetch(dirPath, true);
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [dirPath, isActiveWorkspace, scheduleFetch]);

  // Debounced refresh when directory reloads or a terminal command finishes.
  useEffect(() => {
    if (!isActiveWorkspace || (listingRefreshToken === 0 && gitRefreshSeq === 0)) return;
    scheduleFetch(dirPath, false);
  }, [dirPath, gitRefreshSeq, isActiveWorkspace, listingRefreshToken, scheduleFetch]);

  // Refresh when app window regains focus (e.g. after external git GUI / editor commits).
  useEffect(() => {
    if (!isLiveBackend || !isActiveWorkspace) return;
    const onFocus = () => scheduleFetch(dirPath, false);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [dirPath, isActiveWorkspace, isLiveBackend, scheduleFetch]);

  const gitLookup = useMemo(() => buildGitStatusLookup(dto), [dto]);

  return {
    gitLookup,
    gitBranch: gitLookup?.branch ?? null,
  };
}
