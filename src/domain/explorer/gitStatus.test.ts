import { describe, expect, it } from 'vitest';
import type { GitDirStatusDto } from '@/contracts/generated';
import { buildGitStatusLookup, resolveEntryGitStatus } from './gitStatus';

describe('explorer gitStatus domain', () => {
  const sampleDto: GitDirStatusDto = {
    isRepo: true,
    repoRoot: 'C:\\repo',
    branch: 'main',
    entries: [
      { path: 'C:\\repo\\src\\a.ts', status: 'untracked', staged: false, unstaged: true },
      { path: 'C:\\repo\\src\\nested\\b.ts', status: 'modified', staged: false, unstaged: true },
      { path: 'C:\\repo\\src\\conflict.ts', status: 'conflicted', staged: true, unstaged: true },
      { path: 'C:\\repo\\node_modules', status: 'ignored', staged: false, unstaged: false },
    ],
  };

  it('resolves direct file statuses case-insensitively', () => {
    const lookup = buildGitStatusLookup(sampleDto);
    const mod = resolveEntryGitStatus(lookup, 'c:\\repo\\src\\nested\\b.ts', 'file');
    expect(mod?.status).toBe('modified');
    expect(mod?.badgeCode).toBe('M');
    expect(mod?.isFolderAggregate).toBe(false);

    const untracked = resolveEntryGitStatus(lookup, 'C:\\repo\\src\\a.ts', 'file');
    expect(untracked?.status).toBe('untracked');
    expect(untracked?.badgeCode).toBe('U');
  });

  it('bubbles highest-priority descendant status to ancestor directories while excluding ignored', () => {
    const lookup = buildGitStatusLookup(sampleDto);

    const srcDir = resolveEntryGitStatus(lookup, 'C:\\repo\\src', 'directory');
    expect(srcDir?.status).toBe('conflicted');
    expect(srcDir?.badgeCode).toBe('!');
    expect(srcDir?.isFolderAggregate).toBe(true);

    const nestedDir = resolveEntryGitStatus(lookup, 'C:\\repo\\src\\nested', 'directory');
    expect(nestedDir?.status).toBe('modified');
    expect(nestedDir?.isFolderAggregate).toBe(true);
  });

  it('marks ignored folders and descendants inside ignored folders as ignored', () => {
    const lookup = buildGitStatusLookup(sampleDto);

    const nm = resolveEntryGitStatus(lookup, 'C:\\repo\\node_modules', 'directory');
    expect(nm?.isIgnored).toBe(true);
    expect(nm?.badgeCode).toBeNull();

    const child = resolveEntryGitStatus(lookup, 'C:\\repo\\node_modules\\pkg\\index.js', 'file');
    expect(child?.isIgnored).toBe(true);
    expect(child?.status).toBe('ignored');
  });

  it('returns null when directory is not a git repo', () => {
    const lookup = buildGitStatusLookup({ isRepo: false, entries: [] });
    expect(lookup).toBeNull();
    expect(resolveEntryGitStatus(lookup, 'C:\\plain\\a.txt', 'file')).toBeNull();
  });
});
