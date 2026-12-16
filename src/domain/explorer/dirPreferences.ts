import type {
  DirSortPreference,
  DirViewModePreference,
  ExplorerViewMode,
  SortField as ProtocolSortField,
  SortOrder as ProtocolSortOrder,
} from '@/contracts/generated';
import type { SortField, SortOrder } from './types';

export const DIR_PREFERENCES_MAX_ENTRIES = 500;

export type SortByDirMap = Record<string, DirSortPreference | undefined>;
export type ViewModeByDirMap = Record<string, DirViewModePreference | undefined>;

export interface ResolvedDirSort {
  field: SortField;
  order: SortOrder;
}

/**
 * Canonical Windows directory key: `/` -> `\`, preserve drive root `c:\`,
 * strip trailing `\` otherwise, and lowercase.
 */
export function normalizeDirPreferenceKey(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/\//g, '\\');
  if (!trimmed) {
    return '';
  }
  if (/^[a-zA-Z]:\\*$/.test(trimmed)) {
    return `${trimmed.slice(0, 2).toLowerCase()}\\`;
  }
  return trimmed.replace(/\\+$/, '').toLowerCase();
}

export function toDomainSortField(field: ProtocolSortField | SortField): SortField {
  if (field === 'type' || field === 'extension') {
    return 'extension';
  }
  return field;
}

export function toProtocolSortField(field: SortField | ProtocolSortField): ProtocolSortField {
  if (field === 'extension' || field === 'type') {
    return 'type';
  }
  return field;
}

export function toDomainSortOrder(order: ProtocolSortOrder | SortOrder): SortOrder {
  return order === 'desc' ? 'desc' : 'asc';
}

export function resolveSortForDir(params: {
  dirPath: string;
  sortByDir: Readonly<SortByDirMap>;
  knownDownloadsPath: string | null;
  defaultSortField: ProtocolSortField;
  defaultSortOrder: ProtocolSortOrder;
}): ResolvedDirSort {
  const key = normalizeDirPreferenceKey(params.dirPath);
  if (key) {
    const saved = params.sortByDir[key];
    if (saved) {
      return {
        field: toDomainSortField(saved.field),
        order: toDomainSortOrder(saved.order),
      };
    }

    if (params.knownDownloadsPath) {
      const downloadsKey = normalizeDirPreferenceKey(params.knownDownloadsPath);
      if (downloadsKey && key === downloadsKey) {
        return { field: 'modified', order: 'desc' };
      }
    }
  }

  return {
    field: toDomainSortField(params.defaultSortField),
    order: toDomainSortOrder(params.defaultSortOrder),
  };
}

export function resolveViewModeForDir(params: {
  dirPath: string;
  viewModeByDir: Readonly<ViewModeByDirMap>;
  defaultViewMode: ExplorerViewMode;
}): ExplorerViewMode {
  const key = normalizeDirPreferenceKey(params.dirPath);
  if (key) {
    const saved = params.viewModeByDir[key];
    if (saved) {
      return saved.mode;
    }
  }
  return params.defaultViewMode;
}

export function upsertDirPreferenceLru<T extends { updatedAtMs: number }>(
  map: Readonly<Record<string, T | undefined>>,
  dirPath: string,
  entry: T,
  maxEntries = DIR_PREFERENCES_MAX_ENTRIES,
): Record<string, T | undefined> {
  const key = normalizeDirPreferenceKey(dirPath);
  if (!key) {
    return { ...map };
  }
  const next: Record<string, T | undefined> = { ...map, [key]: entry };
  const keys = Object.keys(next);
  if (keys.length <= maxEntries) {
    return next;
  }

  keys.sort((a, b) => (next[a]?.updatedAtMs ?? 0) - (next[b]?.updatedAtMs ?? 0));
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i += 1) {
    const oldestKey = keys[i];
    if (oldestKey && oldestKey !== key) {
      delete next[oldestKey];
    }
  }
  return next;
}

function isSameOrDescendantKey(candidateKey: string, targetKey: string): boolean {
  if (!candidateKey || !targetKey) {
    return false;
  }
  if (candidateKey === targetKey) {
    return true;
  }
  const prefix = targetKey.endsWith('\\') ? targetKey : `${targetKey}\\`;
  return candidateKey.startsWith(prefix);
}

function replaceKeyPrefix(candidateKey: string, oldKey: string, newKey: string): string {
  if (candidateKey === oldKey) {
    return newKey;
  }
  const oldPrefix = oldKey.endsWith('\\') ? oldKey : `${oldKey}\\`;
  const suffix = candidateKey.slice(oldPrefix.length);
  const newPrefix = newKey.endsWith('\\') ? newKey : `${newKey}\\`;
  return `${newPrefix}${suffix}`;
}

export function remapDirPreferencesOnRename<T>(
  map: Readonly<Record<string, T | undefined>>,
  oldFullPath: string,
  newName: string,
): Record<string, T | undefined> {
  const oldKey = normalizeDirPreferenceKey(oldFullPath);
  if (!oldKey) {
    return map as Record<string, T | undefined>;
  }
  const lastSep = oldKey.lastIndexOf('\\');
  if (lastSep < 0) {
    return map as Record<string, T | undefined>;
  }
  const parent = oldKey.slice(0, lastSep);
  const newKey = normalizeDirPreferenceKey(`${parent}\\${newName}`);
  if (!newKey || newKey === oldKey) {
    return map as Record<string, T | undefined>;
  }

  let changed = false;
  const next: Record<string, T | undefined> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined) continue;
    if (isSameOrDescendantKey(k, oldKey)) {
      next[replaceKeyPrefix(k, oldKey, newKey)] = v;
      changed = true;
    } else {
      next[k] = v;
    }
  }
  return changed ? next : (map as Record<string, T | undefined>);
}

export function remapDirPreferencesOnMove<T>(
  map: Readonly<Record<string, T | undefined>>,
  sourcePaths: readonly string[],
  destDir: string,
): Record<string, T | undefined> {
  const destKey = normalizeDirPreferenceKey(destDir);
  if (!destKey || sourcePaths.length === 0) {
    return map as Record<string, T | undefined>;
  }

  const moves: Array<{ oldKey: string; newKey: string }> = [];
  for (const src of sourcePaths) {
    const oldKey = normalizeDirPreferenceKey(src);
    if (!oldKey) continue;
    const trimmed = oldKey.replace(/\\+$/, '');
    const lastSep = trimmed.lastIndexOf('\\');
    const baseName = lastSep >= 0 ? trimmed.slice(lastSep + 1) : trimmed;
    if (!baseName) continue;
    const newKey = normalizeDirPreferenceKey(
      destKey.endsWith('\\') ? `${destKey}${baseName}` : `${destKey}\\${baseName}`,
    );
    if (newKey && newKey !== oldKey) {
      moves.push({ oldKey, newKey });
    }
  }
  if (moves.length === 0) {
    return map as Record<string, T | undefined>;
  }

  let changed = false;
  const next: Record<string, T | undefined> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined) continue;
    const matched = moves.find((m) => isSameOrDescendantKey(k, m.oldKey));
    if (matched) {
      next[replaceKeyPrefix(k, matched.oldKey, matched.newKey)] = v;
      changed = true;
    } else {
      next[k] = v;
    }
  }
  return changed ? next : (map as Record<string, T | undefined>);
}

export function pruneDirPreferencesOnDelete<T>(
  map: Readonly<Record<string, T | undefined>>,
  deletedPaths: readonly string[],
): Record<string, T | undefined> {
  const targets = deletedPaths.map(normalizeDirPreferenceKey).filter(Boolean);
  if (targets.length === 0) {
    return map as Record<string, T | undefined>;
  }
  let changed = false;
  const next: Record<string, T | undefined> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined) continue;
    if (targets.some((t) => isSameOrDescendantKey(k, t))) {
      changed = true;
    } else {
      next[k] = v;
    }
  }
  return changed ? next : (map as Record<string, T | undefined>);
}
