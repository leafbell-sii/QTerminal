import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/contracts/generated';
import {
  buildFlattenedTreeRows,
  isItemPinned,
  sortFileEntries,
  syncPinnedOnDelete,
  syncPinnedOnMove,
  syncPinnedOnRename,
  togglePinnedItem,
  togglePinnedItemsBatch,
  type PinnedItemsByDir,
} from './index';

function makeEntry(
  name: string,
  kind: 'directory' | 'file',
  parent = 'C:\\Work',
  sizeBytes = 100,
): FileEntry {
  const ext = kind === 'directory' ? '' : (name.split('.').pop() ?? '');
  return {
    name,
    path: `${parent}\\${name}`,
    extension: ext,
    kind,
    sizeBytes,
    modifiedMs: 1_700_000_000_000,
    isHidden: false,
    isReadOnly: false,
    isSystem: false,
    iconKey: kind === 'directory' ? 'dir' : `ext:${ext}`,
  };
}

describe('domain/explorer pinnedItems & absolute-top priority sorting', () => {
  it('toggles single and batch items case-insensitively and cleans empty dir keys', () => {
    let map: PinnedItemsByDir = {};
    map = togglePinnedItem(map, 'C:\\Work\\', 'README.md');
    expect(isItemPinned(map, 'c:\\work', 'readme.md')).toBe(true);

    map = togglePinnedItem(map, 'C:\\Work', 'readme.md');
    expect(isItemPinned(map, 'C:\\Work', 'README.md')).toBe(false);
    expect(Object.keys(map)).toHaveLength(0);

    // Batch toggle: mixed pinned/unpinned -> pins all unpinned
    map = togglePinnedItem(map, 'C:\\Work', 'src');
    map = togglePinnedItemsBatch(map, [
      { parentPath: 'C:\\Work', name: 'src' },
      { parentPath: 'C:\\Work', name: 'notes.txt' },
    ]);
    expect(isItemPinned(map, 'C:\\Work', 'src')).toBe(true);
    expect(isItemPinned(map, 'C:\\Work', 'notes.txt')).toBe(true);

    // Batch toggle: all pinned -> unpins all
    map = togglePinnedItemsBatch(map, [
      { parentPath: 'C:\\Work', name: 'src' },
      { parentPath: 'C:\\Work', name: 'notes.txt' },
    ]);
    expect(Object.keys(map)).toHaveLength(0);
  });

  it('places pinned folders and files at absolute top regardless of foldersFirst or sort order', () => {
    const entries: FileEntry[] = [
      makeEntry('alpha', 'directory'),
      makeEntry('zeta', 'directory'),
      makeEntry('a.txt', 'file'),
      makeEntry('z.txt', 'file'),
    ];
    const pinnedNames = new Set(['zeta', 'z.txt']);

    // Priority ON + asc -> pinned folders, pinned files, normal folders, normal files
    const asc = sortFileEntries(entries, 'name', 'asc', true, {
      pinnedNames,
      prioritizePinned: true,
    });
    expect(asc.map((e) => e.name)).toEqual(['zeta', 'z.txt', 'alpha', 'a.txt']);

    // Priority ON + desc -> pinned STILL stay at top!
    const desc = sortFileEntries(entries, 'name', 'desc', true, {
      pinnedNames,
      prioritizePinned: true,
    });
    expect(desc.map((e) => e.name)).toEqual(['zeta', 'z.txt', 'alpha', 'a.txt']);

    // Priority OFF -> standard foldersFirst + name asc
    const off = sortFileEntries(entries, 'name', 'asc', true, {
      pinnedNames,
      prioritizePinned: false,
    });
    expect(off.map((e) => e.name)).toEqual(['alpha', 'zeta', 'a.txt', 'z.txt']);
  });

  it('applies per-directory pins independently for root and expanded subfolders in tree rows', () => {
    const rootEntries = [
      makeEntry('alpha', 'directory'),
      makeEntry('src', 'directory'),
      makeEntry('b.txt', 'file'),
      makeEntry('readme.md', 'file'),
    ];
    const srcChildren = [
      makeEntry('a.ts', 'file', 'C:\\Work\\src'),
      makeEntry('main.ts', 'file', 'C:\\Work\\src'),
    ];

    const pinnedItemsByDir: PinnedItemsByDir = {
      'c:\\work': ['readme.md'],
      'c:\\work\\src': ['main.ts'],
    };

    const rows = buildFlattenedTreeRows({
      rootPath: 'C:\\Work',
      rootEntries,
      childrenByPath: new Map([['C:\\Work\\src', srcChildren]]),
      expandedPaths: new Set(['C:\\Work\\src']),
      loadingPaths: new Set(),
      sortField: 'name',
      sortOrder: 'asc',
      foldersFirst: true,
      filterQuery: '',
      pinnedItemsByDir,
      prioritizePinned: true,
    });

    expect(rows.map((r) => `${r.depth}:${r.entry.name}:${r.isPinned}`)).toEqual([
      '0:readme.md:true',
      '0:alpha:false',
      '0:src:false',
      '1:main.ts:true',
      '1:a.ts:false',
      '0:b.txt:false',
    ]);
  });

  it('syncs pins cleanly across rename, move, and delete (including nested folders)', () => {
    let map: PinnedItemsByDir = {
      'c:\\work': ['oldDir', 'keep.txt'],
      'c:\\work\\olddir': ['inner.ts'],
    };

    // Rename folder -> updates both parent pin name and nested dir key
    map = syncPinnedOnRename(map, 'C:\\Work\\oldDir', 'newDir');
    expect(isItemPinned(map, 'C:\\Work', 'newDir')).toBe(true);
    expect(isItemPinned(map, 'C:\\Work', 'oldDir')).toBe(false);
    expect(isItemPinned(map, 'C:\\Work\\newDir', 'inner.ts')).toBe(true);

    // Move folder to C:\Archive -> transfers pin and remaps nested dir key
    map = syncPinnedOnMove(map, ['C:\\Work\\newDir'], 'C:\\Archive');
    expect(isItemPinned(map, 'C:\\Work', 'newDir')).toBe(false);
    expect(isItemPinned(map, 'C:\\Archive', 'newDir')).toBe(true);
    expect(isItemPinned(map, 'C:\\Archive\\newDir', 'inner.ts')).toBe(true);

    // Delete moved folder -> removes both folder pin and nested dir key
    map = syncPinnedOnDelete(map, ['C:\\Archive\\newDir']);
    expect(isItemPinned(map, 'C:\\Archive', 'newDir')).toBe(false);
    expect(isItemPinned(map, 'C:\\Archive\\newDir', 'inner.ts')).toBe(false);
    expect(isItemPinned(map, 'C:\\Work', 'keep.txt')).toBe(true);
  });
});
