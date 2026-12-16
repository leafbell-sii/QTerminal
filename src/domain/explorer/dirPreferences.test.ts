import type { DirSortPreference, DirViewModePreference } from '@/contracts/generated';
import { describe, expect, it } from 'vitest';
import {
  normalizeDirPreferenceKey,
  pruneDirPreferencesOnDelete,
  remapDirPreferencesOnMove,
  remapDirPreferencesOnRename,
  resolveSortForDir,
  resolveViewModeForDir,
  upsertDirPreferenceLru,
} from './dirPreferences';

describe('dirPreferences', () => {
  it('normalizes Windows paths consistently including drive roots', () => {
    expect(normalizeDirPreferenceKey('C:/Users/Me/Downloads/')).toBe('c:\\users\\me\\downloads');
    expect(normalizeDirPreferenceKey('C:\\')).toBe('c:\\');
    expect(normalizeDirPreferenceKey('D:')).toBe('d:\\');
  });

  it('defaults Windows Downloads folder to modified desc unless overridden', () => {
    const downloads = 'D:\\MyDownloads';
    expect(
      resolveSortForDir({
        dirPath: 'd:/MyDownloads/',
        sortByDir: {},
        knownDownloadsPath: downloads,
        defaultSortField: 'name',
        defaultSortOrder: 'asc',
      }),
    ).toEqual({ field: 'modified', order: 'desc' });

    const overridden = upsertDirPreferenceLru<DirSortPreference>(
      {},
      downloads,
      { field: 'name', order: 'asc', updatedAtMs: 100 },
      500,
    );
    expect(
      resolveSortForDir({
        dirPath: downloads,
        sortByDir: overridden,
        knownDownloadsPath: downloads,
        defaultSortField: 'name',
        defaultSortOrder: 'asc',
      }),
    ).toEqual({ field: 'name', order: 'asc' });
  });

  it('maps protocol type sort field to domain extension sort field', () => {
    expect(
      resolveSortForDir({
        dirPath: 'C:\\Projects',
        sortByDir: {},
        knownDownloadsPath: 'C:\\Users\\me\\Downloads',
        defaultSortField: 'type',
        defaultSortOrder: 'desc',
      }),
    ).toEqual({ field: 'extension', order: 'desc' });
  });

  it('evicts oldest entries beyond LRU limit', () => {
    let map: Record<string, DirViewModePreference | undefined> = {};
    map = upsertDirPreferenceLru<DirViewModePreference>(
      map,
      'C:\\a',
      { mode: 'largeIcons', updatedAtMs: 10 },
      2,
    );
    map = upsertDirPreferenceLru<DirViewModePreference>(
      map,
      'C:\\b',
      { mode: 'largeIcons', updatedAtMs: 20 },
      2,
    );
    map = upsertDirPreferenceLru<DirViewModePreference>(
      map,
      'C:\\c',
      { mode: 'details', updatedAtMs: 30 },
      2,
    );
    expect(Object.keys(map).sort()).toEqual(['c:\\b', 'c:\\c']);
  });

  it('resolves view mode per directory with fallback', () => {
    const map = upsertDirPreferenceLru<DirViewModePreference>(
      {},
      'C:\\Photos',
      { mode: 'largeIcons', updatedAtMs: 1 },
      500,
    );
    expect(
      resolveViewModeForDir({
        dirPath: 'C:\\Photos\\',
        viewModeByDir: map,
        defaultViewMode: 'details',
      }),
    ).toBe('largeIcons');
    expect(
      resolveViewModeForDir({
        dirPath: 'C:\\Code',
        viewModeByDir: map,
        defaultViewMode: 'details',
      }),
    ).toBe('details');
  });

  it('remaps and prunes preferences on rename, move, and delete', () => {
    const initial = {
      'c:\\work\\old': { field: 'size' as const, order: 'desc' as const, updatedAtMs: 1 },
      'c:\\work\\old\\sub': { field: 'modified' as const, order: 'asc' as const, updatedAtMs: 2 },
      'c:\\other': { field: 'name' as const, order: 'asc' as const, updatedAtMs: 3 },
    };

    const renamed = remapDirPreferencesOnRename(initial, 'C:\\Work\\Old', 'New');
    expect(renamed['c:\\work\\new']?.field).toBe('size');
    expect(renamed['c:\\work\\new\\sub']?.field).toBe('modified');
    expect(renamed['c:\\work\\old']).toBeUndefined();

    const moved = remapDirPreferencesOnMove(renamed, ['C:\\Work\\New'], 'D:\\Archive');
    expect(moved['d:\\archive\\new']?.field).toBe('size');
    expect(moved['d:\\archive\\new\\sub']?.field).toBe('modified');

    const pruned = pruneDirPreferencesOnDelete(moved, ['D:\\Archive\\New']);
    expect(Object.keys(pruned)).toEqual(['c:\\other']);
  });
});
