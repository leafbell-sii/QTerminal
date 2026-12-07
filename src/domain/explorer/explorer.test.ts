import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/contracts/generated';
import {
  extractDriveLetter,
  filterEntries,
  formatFileSize,
  getRenameSelectionRange,
  isValidExplorerDropTarget,
  matchFileColor,
  naturalCompare,
  parseBreadcrumbs,
  resolveExplorerDropOperation,
  sortFileEntries,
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

  it('matches file color rules and formats sizes', () => {
    expect(matchFileColor(makeEntry({ kind: 'directory', extension: '' }))?.ruleId).toBe('dir');
    expect(matchFileColor(makeEntry({ extension: 'TSX' }))?.ruleId).toBe('code');
    expect(matchFileColor(makeEntry({ extension: 'unknown' }))).toBeNull();
    expect(formatFileSize(0, 'directory')).toBe('');
    expect(formatFileSize(2048, 'file')).toBe('2.0 KB');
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
  });
});
