import type { FileEntry } from '@/contracts/generated';
import { sortFileEntries } from './naturalSort';
import { getPinnedNameSetForDir, type PinnedItemsByDir } from './pinnedItems';
import type { SortField, SortOrder } from './types';

export interface TreeRow {
  entry: FileEntry;
  depth: number;
  parentPath: string;
  isExpanded: boolean;
  isLoading: boolean;
  isPinned: boolean;
}

export interface BuildTreeRowsParams {
  rootPath: string;
  rootEntries: readonly FileEntry[];
  childrenByPath: ReadonlyMap<string, readonly FileEntry[]>;
  expandedPaths: ReadonlySet<string>;
  loadingPaths: ReadonlySet<string>;
  sortField: SortField;
  sortOrder: SortOrder;
  foldersFirst: boolean;
  filterQuery: string;
  pinnedItemsByDir?: PinnedItemsByDir;
  prioritizePinned?: boolean;
}

export function normalizeWinPathKey(path: string): string {
  return path.replace(/[\\/]+$/, '').toLowerCase();
}

export function buildFlattenedTreeRows(params: BuildTreeRowsParams): TreeRow[] {
  const {
    rootPath,
    rootEntries,
    childrenByPath,
    expandedPaths,
    loadingPaths,
    sortField,
    sortOrder,
    foldersFirst,
    filterQuery,
    pinnedItemsByDir,
    prioritizePinned = true,
  } = params;

  const q = filterQuery.trim().toLowerCase();
  const rows: TreeRow[] = [];
  const visited = new Set<string>([normalizeWinPathKey(rootPath)]);

  const visit = (
    entries: readonly FileEntry[],
    parentPath: string,
    depth: number,
  ): boolean => {
    const pinnedNames = getPinnedNameSetForDir(pinnedItemsByDir, parentPath);
    const sorted = sortFileEntries(entries, sortField, sortOrder, foldersFirst, {
      pinnedNames,
      prioritizePinned,
    });
    let anyMatchInSubtree = false;

    for (const entry of sorted) {
      const isDir = entry.kind === 'directory';
      const isExpanded = isDir && expandedPaths.has(entry.path);
      const isLoading = isDir && loadingPaths.has(entry.path);
      const isPinned = pinnedNames.has(entry.name.toLowerCase());
      const selfMatches = !q || entry.name.toLowerCase().includes(q);

      const insertIndex = rows.length;
      rows.push({
        entry,
        depth,
        parentPath,
        isExpanded,
        isLoading,
        isPinned,
      });

      let childMatched = false;
      if (isExpanded) {
        const key = normalizeWinPathKey(entry.path);
        if (!visited.has(key)) {
          visited.add(key);
          const children = childrenByPath.get(entry.path);
          if (children && children.length > 0) {
            childMatched = visit(children, entry.path, depth + 1);
          }
          visited.delete(key);
        }
      }

      if (selfMatches || childMatched) {
        anyMatchInSubtree = true;
      } else {
        rows.splice(insertIndex, 1);
      }
    }

    return anyMatchInSubtree;
  };

  visit(rootEntries, rootPath, 0);
  return rows;
}

/**
 * Removes redundant descendant paths when an ancestor folder is already included.
 * Prevents batch delete/copy/move failures when both a parent directory and its
 * expanded child entries are checked simultaneously.
 */
export function deduplicateAncestorPaths(paths: readonly string[]): string[] {
  if (paths.length <= 1) {
    return [...paths];
  }
  const normalized = paths.map((raw) => ({
    raw,
    key: normalizeWinPathKey(raw),
  }));
  normalized.sort((a, b) => a.key.length - b.key.length);

  const kept: Array<{ raw: string; key: string }> = [];
  for (const item of normalized) {
    const isCovered = kept.some(
      (ancestor) =>
        item.key === ancestor.key ||
        item.key.startsWith(`${ancestor.key}\\`) ||
        item.key.startsWith(`${ancestor.key}/`),
    );
    if (!isCovered) {
      kept.push(item);
    }
  }
  return kept.map((item) => item.raw);
}
