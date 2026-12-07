import type { FileEntry } from '@/contracts/generated';
import type { SortField, SortOrder } from './types';

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * Case-insensitive natural sort comparator (`file2.txt` < `file10.txt`).
 */
export function naturalCompare(a: string, b: string): number {
  let ia = 0;
  let ib = 0;

  while (ia < a.length && ib < b.length) {
    const ca = a.charCodeAt(ia);
    const cb = b.charCodeAt(ib);

    if (isDigit(ca) && isDigit(cb)) {
      let endA = ia;
      while (endA < a.length && isDigit(a.charCodeAt(endA))) endA += 1;
      let endB = ib;
      while (endB < b.length && isDigit(b.charCodeAt(endB))) endB += 1;

      const rawA = a.slice(ia, endA);
      const rawB = b.slice(ib, endB);
      const trimA = rawA.replace(/^0+/, '');
      const trimB = rawB.replace(/^0+/, '');

      if (trimA.length !== trimB.length) {
        return trimA.length - trimB.length;
      }
      if (trimA !== trimB) {
        return trimA < trimB ? -1 : 1;
      }
      if (rawA.length !== rawB.length) {
        return rawA.length - rawB.length;
      }
      ia = endA;
      ib = endB;
      continue;
    }

    const la = a[ia]?.toLowerCase() ?? '';
    const lb = b[ib]?.toLowerCase() ?? '';
    if (la !== lb) {
      return la < lb ? -1 : 1;
    }
    ia += 1;
    ib += 1;
  }

  return a.length - b.length;
}

export function sortFileEntries(
  entries: readonly FileEntry[],
  field: SortField,
  order: SortOrder,
  foldersFirst = true,
): FileEntry[] {
  const dir = order === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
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
