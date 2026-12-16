import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/contracts/generated';
import {
  adjustColorForTheme,
  buildFlattenedTreeRows,
  deduplicateAncestorPaths,
  deriveFavoriteLabel,
  extractDriveLetter,
  filterEntries,
  formatFileSize,
  getParentDirPath,
  getRenameSelectionRange,
  isPathFavorited,
  isValidExplorerDropTarget,
  matchFileColor,
  moveFavoriteNode,
  naturalCompare,
  normalizeFavoritePath,
  parseBreadcrumbs,
  removeFavoriteNode,
  resolveCreateTargetDir,
  resolveDragTargetOutcome,
  resolveExplorerDropOperation,
  sortFileEntries,
  updateFavoriteNode,
  upsertBookmark,
  validateWindowsFilename,
} from './index';

function makeEntry(overrides: Partial<FileEntry> = {}): FileEntry {
  return {
    name: 'file.txt',
    path: 'C:\\test\\file.txt',
    extension: 'txt',
    kind: 'file',
    sizeBytes: 100,
    modifiedMs: 1_700_000_000_000,
    isHidden: false,
    isReadOnly: false,
    isSystem: false,
    iconKey: 'ext:txt',
    ...overrides,
  };
}

describe('explorer domain', () => {
  it('performs case-insensitive natural sort with folders first', () => {
    expect(naturalCompare('file2.txt', 'file10.txt')).toBeLessThan(0);
    expect(naturalCompare('File2.txt', 'file10.txt')).toBeLessThan(0);

    const items = [
      makeEntry({ name: 'file10.txt' }),
      makeEntry({ name: 'beta', kind: 'directory', extension: '' }),
      makeEntry({ name: 'file2.txt' }),
      makeEntry({ name: 'alpha', kind: 'directory', extension: '' }),
    ];
    const sorted = sortFileEntries(items, 'name', 'asc', true);
    expect(sorted.map((e) => e.name)).toEqual(['alpha', 'beta', 'file2.txt', 'file10.txt']);
  });

  it('selects stem for regular files and full name for folders and dotfiles', () => {
    expect(getRenameSelectionRange('report.final.pdf', 'file')).toEqual({ start: 0, end: 12 });
    expect(getRenameSelectionRange('.gitignore', 'file')).toEqual({ start: 0, end: 10 });
    expect(getRenameSelectionRange('my.folder', 'directory')).toEqual({ start: 0, end: 9 });
  });

  it('validates Windows forbidden characters and reserved names', () => {
    expect(validateWindowsFilename('valid_file.rs')).toBeNull();
    expect(validateWindowsFilename('.env')).toBeNull();
    expect(validateWindowsFilename('bad:name.txt')).toBe('explorer.errorForbiddenChars');
    expect(validateWindowsFilename('CON.txt')).toBe('explorer.errorReservedName');
    expect(validateWindowsFilename('trailing.')).toBe('explorer.errorTrailingChar');
    expect(validateWindowsFilename('   ')).toBe('explorer.errorEmptyName');
  });

  it('parses local and UNC paths into clickable breadcrumbs', () => {
    expect(parseBreadcrumbs('C:\\Users\\dev\\proj')).toEqual([
      { label: 'C:\\', path: 'C:\\' },
      { label: 'Users', path: 'C:\\Users' },
      { label: 'dev', path: 'C:\\Users\\dev' },
      { label: 'proj', path: 'C:\\Users\\dev\\proj' },
    ]);

    expect(parseBreadcrumbs('\\\\wsl.localhost\\Ubuntu\\home\\me')).toEqual([
      { label: '\\\\wsl.localhost\\Ubuntu', path: '\\\\wsl.localhost\\Ubuntu' },
      { label: 'home', path: '\\\\wsl.localhost\\Ubuntu\\home' },
      { label: 'me', path: '\\\\wsl.localhost\\Ubuntu\\home\\me' },
    ]);
  });

  it('matches refined per-type file color rules and adapts colors for light theme', () => {
    expect(matchFileColor(makeEntry({ kind: 'directory', extension: '' }))?.ruleId).toBe('dir');
    expect(matchFileColor(makeEntry({ extension: 'TSX' }))?.ruleId).toBe('ts_js');
    expect(matchFileColor(makeEntry({ extension: 'c' }))?.ruleId).toBe('c_cpp');
    expect(matchFileColor(makeEntry({ extension: 'rs' }))?.ruleId).toBe('rust');
    expect(matchFileColor(makeEntry({ extension: 'txt' }))?.ruleId).toBe('text');
    expect(matchFileColor(makeEntry({ extension: 'md' }))?.ruleId).toBe('markdown');
    expect(matchFileColor(makeEntry({ extension: 'unknown' }))).toBeNull();
    expect(adjustColorForTheme('#FACC15', 'dark')).toBe('#FACC15');
    expect(adjustColorForTheme('#FACC15', 'light')).not.toBe('#FACC15');
    expect(formatFileSize(0, 'directory')).toBe('');
    expect(formatFileSize(2048, 'file')).toBe('2.0 KB');
  });

  it('flattens expanded VS Code folder tree with filter ancestor retention and deduplicates ancestors', () => {
    const srcDir = makeEntry({ name: 'src', path: 'C:\\proj\\src', kind: 'directory', extension: '' });
    const readme = makeEntry({ name: 'README.md', path: 'C:\\proj\\README.md', extension: 'md' });
    const mainC = makeEntry({ name: 'main.c', path: 'C:\\proj\\src\\main.c', extension: 'c' });
    const subDir = makeEntry({ name: 'sub', path: 'C:\\proj\\src\\sub', kind: 'directory', extension: '' });
    const leafTxt = makeEntry({ name: 'notes.txt', path: 'C:\\proj\\src\\sub\\notes.txt', extension: 'txt' });

    const childrenByPath = new Map<string, FileEntry[]>([
      ['C:\\proj\\src', [mainC, subDir]],
      ['C:\\proj\\src\\sub', [leafTxt]],
    ]);

    const rows = buildFlattenedTreeRows({
      rootPath: 'C:\\proj',
      rootEntries: [readme, srcDir],
      childrenByPath,
      expandedPaths: new Set(['C:\\proj\\src', 'C:\\proj\\src\\sub']),
      loadingPaths: new Set(),
      sortField: 'name',
      sortOrder: 'asc',
      foldersFirst: true,
      filterQuery: '',
    });
    expect(rows.map((r) => `${r.depth}:${r.entry.name}`)).toEqual([
      '0:src',
      '1:sub',
      '2:notes.txt',
      '1:main.c',
      '0:README.md',
    ]);

    const filtered = buildFlattenedTreeRows({
      rootPath: 'C:\\proj',
      rootEntries: [readme, srcDir],
      childrenByPath,
      expandedPaths: new Set(['C:\\proj\\src', 'C:\\proj\\src\\sub']),
      loadingPaths: new Set(),
      sortField: 'name',
      sortOrder: 'asc',
      foldersFirst: true,
      filterQuery: 'notes',
    });
    expect(filtered.map((r) => `${r.depth}:${r.entry.name}`)).toEqual([
      '0:src',
      '1:sub',
      '2:notes.txt',
    ]);

    expect(
      deduplicateAncestorPaths([
        'C:\\proj\\src\\sub\\notes.txt',
        'C:\\proj\\src',
        'C:\\proj\\README.md',
        'C:\\proj\\src\\main.c',
      ]),
    ).toEqual(['C:\\proj\\src', 'C:\\proj\\README.md']);
  });

  it('sorts and filters 10,000 entries well within the 100ms budget', () => {
    const entries: FileEntry[] = Array.from({ length: 10_000 }, (_, i) =>
      makeEntry({
        name: `item_${10_000 - i}.ts`,
        path: `C:\\big\\item_${10_000 - i}.ts`,
        extension: 'ts',
        sizeBytes: i * 16,
      }),
    );

    const start = performance.now();
    const sorted = sortFileEntries(entries, 'name', 'asc', true);
    const filtered = filterEntries(sorted, 'item_999');
    const elapsedMs = performance.now() - start;

    expect(sorted[0]?.name).toBe('item_1.ts');
    expect(filtered.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('resolves explorer drag-and-drop copy/move rules and rejects invalid drop targets', () => {
    expect(extractDriveLetter('c:\\Users\\dev')).toBe('C');
    expect(extractDriveLetter('\\\\wsl.localhost\\Ubuntu\\home')).toBeNull();

    expect(
      resolveExplorerDropOperation(['C:\\a\\file.txt'], 'C:\\b', {
        ctrlKey: false,
        shiftKey: false,
      }),
    ).toBe('move');
    expect(
      resolveExplorerDropOperation(['C:\\a\\file.txt'], 'D:\\b', {
        ctrlKey: false,
        shiftKey: false,
      }),
    ).toBe('copy');
    expect(
      resolveExplorerDropOperation(['C:\\a\\file.txt'], 'C:\\b', {
        ctrlKey: true,
        shiftKey: false,
      }),
    ).toBe('copy');
    expect(
      resolveExplorerDropOperation(['C:\\a\\file.txt'], 'D:\\b', {
        ctrlKey: false,
        shiftKey: true,
      }),
    ).toBe('move');

    expect(isValidExplorerDropTarget(['C:\\a'], 'C:\\a', 'move')).toBe(false);
    expect(isValidExplorerDropTarget(['C:\\a'], 'C:\\a\\sub', 'copy')).toBe(false);
    expect(isValidExplorerDropTarget(['C:\\a\\file.txt'], 'C:\\a', 'move')).toBe(false);
    expect(isValidExplorerDropTarget(['C:\\a\\file.txt'], 'C:\\a', 'copy')).toBe(true);
    expect(isValidExplorerDropTarget(['C:\\a\\file.txt'], 'C:\\b', 'move')).toBe(true);

    expect(getParentDirPath('C:\\a\\b\\file.txt')).toBe('C:\\a\\b');
    expect(getParentDirPath('C:\\file.txt')).toBe('C:\\');
    expect(
      resolveDragTargetOutcome(['C:\\a\\file.txt'], 'terminal', null, {
        ctrlKey: false,
        shiftKey: false,
      }),
    ).toBe('insert_path');
    expect(
      resolveDragTargetOutcome(['C:\\a\\file.txt'], 'explorer', 'C:\\a', {
        ctrlKey: false,
        shiftKey: false,
      }),
    ).toBe('invalid');
  });

  it('manages favorites CRUD, deduplication, and ordering cleanly', () => {
    expect(normalizeFavoritePath(' c:/work/sub\\ ')).toBe('c:\\work\\sub');
    expect(normalizeFavoritePath('d:')).toBe('D:\\');
    expect(deriveFavoriteLabel('C:\\Users\\dev\\Projects\\')).toBe('Projects');
    expect(deriveFavoriteLabel('D:\\')).toBe('D:');

    let list = upsertBookmark([], null, { id: 'f1', label: 'Projects', path: 'C:\\Projects\\' });
    expect(list).toEqual([
      { type: 'bookmark', id: 'f1', label: 'Projects', path: 'C:\\Projects' },
    ]);
    expect(isPathFavorited(list, 'c:/projects')).toBe(true);

    // Adding same path updates existing label instead of duplicating.
    list = upsertBookmark(list, null, { label: 'My Projects', path: 'c:\\projects' });
    expect(list).toHaveLength(1);
    expect(list[0]?.type === 'bookmark' && list[0].label).toBe('My Projects');

    list = upsertBookmark(list, null, { id: 'f2', label: '', path: 'D:\\Docs' });
    expect(list[1]).toEqual({ type: 'bookmark', id: 'f2', label: 'Docs', path: 'D:\\Docs' });

    list = moveFavoriteNode(list, 'f2', null, 0);
    expect(list.map((f) => (f.type === 'bookmark' ? f.label : f.name))).toEqual([
      'Docs',
      'My Projects',
    ]);

    list = updateFavoriteNode(list, 'f2', { label: 'Documents', path: 'D:\\Documents' });
    expect(list[0]).toEqual({
      type: 'bookmark',
      id: 'f2',
      label: 'Documents',
      path: 'D:\\Documents',
    });

    list = removeFavoriteNode(list, 'f2');
    expect(list).toHaveLength(1);
    expect(list[0]?.type === 'bookmark' && list[0].label).toBe('My Projects');
  });

  it('resolves right-click create target directory for folders, nested files, root files, and empty space', () => {
    expect(resolveCreateTargetDir(null, 'C:\\work')).toBe('C:\\work');
    expect(
      resolveCreateTargetDir(
        makeEntry({ name: 'subA', path: 'C:\\work\\subA', kind: 'directory', extension: '' }),
        'C:\\work',
      ),
    ).toBe('C:\\work\\subA');
    expect(
      resolveCreateTargetDir(
        makeEntry({ name: 'deep', path: 'C:\\work\\subA\\deep', kind: 'directory', extension: '' }),
        'C:\\work',
      ),
    ).toBe('C:\\work\\subA\\deep');
    expect(
      resolveCreateTargetDir(
        makeEntry({ name: 'inner.txt', path: 'C:\\work\\subA\\inner.txt', kind: 'file' }),
        'C:\\work',
      ),
    ).toBe('C:\\work\\subA');
    expect(
      resolveCreateTargetDir(
        makeEntry({ name: 'root.txt', path: 'C:\\work\\root.txt', kind: 'file' }),
        'C:\\work',
      ),
    ).toBe('C:\\work');
    expect(
      resolveCreateTargetDir(
        makeEntry({ name: 'boot.ini', path: 'C:\\boot.ini', kind: 'file' }),
        'C:\\',
      ),
    ).toBe('C:\\');
  });
});
