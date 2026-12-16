import type { EntryKind, GitDirStatusDto, GitFileStatus } from '@/contracts/generated';
import { getParentDirPath } from './dropAction';
import { normalizeWinPathKey } from './treeModel';

export interface GitStatusEntryInfo {
  status: GitFileStatus;
  staged: boolean;
  unstaged: boolean;
}

export interface GitStatusLookup {
  isRepo: boolean;
  repoRoot: string | null;
  branch: string | null;
  byPath: Map<string, GitStatusEntryInfo>;
  byDir: Map<string, GitFileStatus>;
  ignoredRoots: string[];
}

export interface ResolvedGitStatus {
  status: GitFileStatus;
  badgeCode: string | null;
  isFolderAggregate: boolean;
  isIgnored: boolean;
  staged: boolean;
  unstaged: boolean;
}

const BUBBLE_PRIORITY: Record<GitFileStatus, number> = {
  conflicted: 6,
  modified: 5,
  deleted: 4,
  renamed: 3,
  added: 2,
  untracked: 1,
  ignored: 0,
};

const BADGE_CODES: Record<GitFileStatus, string | null> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: '!',
  ignored: null,
};

export function gitStatusBadgeCode(status: GitFileStatus): string | null {
  return BADGE_CODES[status];
}

export function buildGitStatusLookup(dto: GitDirStatusDto | null | undefined): GitStatusLookup | null {
  if (!dto || !dto.isRepo) {
    return null;
  }

  const byPath = new Map<string, GitStatusEntryInfo>();
  const byDir = new Map<string, GitFileStatus>();
  const ignoredRoots: string[] = [];
  const normalizedRepoRoot = dto.repoRoot ? normalizeWinPathKey(dto.repoRoot) : null;

  for (const entry of dto.entries) {
    const normPath = normalizeWinPathKey(entry.path);
    if (!normPath) continue;

    byPath.set(normPath, {
      status: entry.status,
      staged: entry.staged,
      unstaged: entry.unstaged,
    });

    if (entry.status === 'ignored') {
      ignoredRoots.push(normPath);
      continue;
    }

    // Bubble non-ignored status up to ancestor directories up to repoRoot.
    let current = getParentDirPath(entry.path);
    const priority = BUBBLE_PRIORITY[entry.status];
    let guard = 0;
    while (current && guard < 64) {
      guard += 1;
      const dirKey = normalizeWinPathKey(current);
      if (!dirKey) break;
      const existing = byDir.get(dirKey);
      if (!existing || priority > BUBBLE_PRIORITY[existing]) {
        byDir.set(dirKey, entry.status);
      }
      if (normalizedRepoRoot && dirKey === normalizedRepoRoot) {
        break;
      }
      const parent = getParentDirPath(current);
      if (!parent || normalizeWinPathKey(parent) === dirKey) {
        break;
      }
      current = parent;
    }
  }

  return {
    isRepo: true,
    repoRoot: dto.repoRoot ?? null,
    branch: dto.branch ?? null,
    byPath,
    byDir,
    ignoredRoots,
  };
}

export function resolveEntryGitStatus(
  lookup: GitStatusLookup | null | undefined,
  entryPath: string,
  entryKind: EntryKind,
): ResolvedGitStatus | null {
  if (!lookup || !lookup.isRepo) {
    return null;
  }

  const key = normalizeWinPathKey(entryPath);
  if (!key) return null;

  const direct = lookup.byPath.get(key);
  if (direct) {
    return {
      status: direct.status,
      badgeCode: gitStatusBadgeCode(direct.status),
      isFolderAggregate: false,
      isIgnored: direct.status === 'ignored',
      staged: direct.staged,
      unstaged: direct.unstaged,
    };
  }

  if (isUnderIgnoredRoot(key, lookup.ignoredRoots)) {
    return {
      status: 'ignored',
      badgeCode: null,
      isFolderAggregate: false,
      isIgnored: true,
      staged: false,
      unstaged: false,
    };
  }

  if (entryKind === 'directory') {
    const agg = lookup.byDir.get(key);
    if (agg) {
      return {
        status: agg,
        badgeCode: gitStatusBadgeCode(agg),
        isFolderAggregate: true,
        isIgnored: false,
        staged: false,
        unstaged: false,
      };
    }
  }

  return null;
}

function isUnderIgnoredRoot(normalizedKey: string, ignoredRoots: readonly string[]): boolean {
  for (const root of ignoredRoots) {
    if (normalizedKey === root) return true;
    const prefix = root.endsWith('\\') ? root : `${root}\\`;
    if (normalizedKey.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}
