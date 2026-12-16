import type { FileEntry } from '@/contracts/generated';
import type { SortField, SortOrder } from './types';

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * Zero-allocation fast-path case-insensitive natural sort comparator (`file2.txt` < `file10.txt`).
 */
export function naturalCompare(a: string, b: string): number {
  const lenA = a.length;
  const lenB = b.length;
  let ia = 0;
  let ib = 0;

  while (ia < lenA && ib < lenB) {
    const ca = a.charCodeAt(ia);
    const cb = b.charCodeAt(ib);

    if (isDigit(ca) && isDigit(cb)) {
      let endA = ia;
      while (endA < lenA && isDigit(a.charCodeAt(endA))) endA += 1;
      let endB = ib;
      while (endB < lenB && isDigit(b.charCodeAt(endB))) endB += 1;

      let nzA = ia;
      while (nzA < endA && a.charCodeAt(nzA) === 48) nzA += 1;
      let nzB = ib;
      while (nzB < endB && b.charCodeAt(nzB) === 48) nzB += 1;

      const sigLenA = endA - nzA;
      const sigLenB = endB - nzB;
      if (sigLenA !== sigLenB) {
        return sigLenA - sigLenB;
      }

      for (let k = 0; k < sigLenA; k += 1) {
        const diff = a.charCodeAt(nzA + k) - b.charCodeAt(nzB + k);
        if (diff !== 0) {
          return diff;
        }
      }

      const rawLenA = endA - ia;
      const rawLenB = endB - ib;
      if (rawLenA !== rawLenB) {
        return rawLenA - rawLenB;
      }

      ia = endA;
      ib = endB;
      continue;
    }

    if (ca < 128 && cb < 128) {
      const la = ca >= 65 && ca <= 90 ? ca + 32 : ca;
      const lb = cb >= 65 && cb <= 90 ? cb + 32 : cb;
      if (la !== lb) {
        return la - lb;
      }
    } else {
      const la = a.charAt(ia).toLowerCase();
      const lb = b.charAt(ib).toLowerCase();
      if (la !== lb) {
        return la < lb ? -1 : 1;
      }
    }
    ia += 1;
    ib += 1;
  }

  return lenA - lenB;
}

export interface SortPinOptions {
  pinnedNames?: ReadonlySet<string>;
  prioritizePinned?: boolean;
}

export function sortFileEntries(
  entries: readonly FileEntry[],
  field: SortField,
  order: SortOrder,
  foldersFirst = true,
  pinOptions?: SortPinOptions,
): FileEntry[] {
  const dir = order === 'asc' ? 1 : -1;
  const usePinnedPriority = Boolean(
    pinOptions?.prioritizePinned && pinOptions.pinnedNames && pinOptions.pinnedNames.size > 0,
  );
  const pinnedNames = pinOptions?.pinnedNames;

  return [...entries].sort((a, b) => {
    if (usePinnedPriority && pinnedNames) {
      const aPinned = pinnedNames.has(a.name.toLowerCase());
      const bPinned = pinnedNames.has(b.name.toLowerCase());
      if (aPinned !== bPinned) {
        return aPinned ? -1 : 1;
      }
    }

    if (foldersFirst) {
      const aDir = a.kind === 'directory';
      const bDir = b.kind === 'directory';
      if (aDir !== bDir) {
        return aDir ? -1 : 1;
      }
    }

    let cmp = 0;
    switch (field) {
      case 'name':
        cmp = naturalCompare(a.name, b.name);
        break;
      case 'size':
        cmp = a.sizeBytes - b.sizeBytes || naturalCompare(a.name, b.name);
        break;
      case 'extension':
        cmp = naturalCompare(a.extension, b.extension) || naturalCompare(a.name, b.name);
        break;
      case 'modified':
        cmp = a.modifiedMs - b.modifiedMs || naturalCompare(a.name, b.name);
        break;
    }
    return cmp * dir;
  });
}
