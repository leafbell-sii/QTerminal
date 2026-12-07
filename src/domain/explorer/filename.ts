import type { EntryKind, FileEntry } from '@/contracts/generated';
import type { BreadcrumbSegment, RenameSelectionRange } from './types';

const FORBIDDEN_FILENAME_RE = /[\\/:*?"<>|]/;
const RESERVED_DEVICE_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

function hasControlChar(name: string): boolean {
  for (let i = 0; i < name.length; i += 1) {
    if (name.charCodeAt(i) < 0x20) return true;
  }
  return false;
}

export function validateWindowsFilename(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    return 'explorer.errorEmptyName';
  }
  if (FORBIDDEN_FILENAME_RE.test(name) || hasControlChar(name)) {
    return 'explorer.errorForbiddenChars';
  }
  if (name.endsWith('.') || name.endsWith(' ')) {
    return 'explorer.errorTrailingChar';
  }
  const base = (name.split('.')[0] ?? name).toUpperCase();
  if (RESERVED_DEVICE_NAMES.has(base)) {
    return 'explorer.errorReservedName';
  }
  return null;
}

/**
 * Smart F2 selection: selects filename stem (excluding extension) for files,
 * and selects the entire name for directories and dotfiles (e.g. `.gitignore`).
 */
export function getRenameSelectionRange(name: string, kind: EntryKind): RenameSelectionRange {
  if (kind === 'directory') {
    return { start: 0, end: name.length };
  }
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0) {
    return { start: 0, end: name.length };
  }
  return { start: 0, end: dotIdx };
}

/**
 * Splits a Windows path (`C:\Users\foo` or `\\server\share\dir`) into clickable breadcrumbs.
 */
export function parseBreadcrumbs(rawPath: string): BreadcrumbSegment[] {
  const normalized = rawPath.replace(/\//g, '\\').trim();
  if (!normalized) return [];

  if (normalized.startsWith('\\\\')) {
    const parts = normalized.slice(2).split('\\').filter(Boolean);
    if (parts.length < 2) {
      return [{ label: normalized, path: normalized }];
    }
    const uncRoot = `\\\\${parts[0]}\\${parts[1]}`;
    const segments: BreadcrumbSegment[] = [{ label: uncRoot, path: uncRoot }];
    let acc = uncRoot;
    for (let i = 2; i < parts.length; i += 1) {
      const part = parts[i] ?? '';
      acc = `${acc}\\${part}`;
      segments.push({ label: part, path: acc });
    }
    return segments;
  }

  const parts = normalized.split('\\').filter(Boolean);
  if (parts.length === 0) return [];

  const first = parts[0] ?? '';
  const rootPath = first.endsWith(':') ? `${first}\\` : first;
  const segments: BreadcrumbSegment[] = [{ label: rootPath, path: rootPath }];

  let acc = rootPath;
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    acc = acc.endsWith('\\') ? `${acc}${part}` : `${acc}\\${part}`;
    segments.push({ label: part, path: acc });
  }
  return segments;
}

export function filterEntries(entries: readonly FileEntry[], query: string): FileEntry[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...entries];
  return entries.filter((entry) => entry.name.toLowerCase().includes(trimmed));
}

export function formatFileSize(bytes: number, kind: EntryKind): string {
  if (kind === 'directory') return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const formatted = value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${formatted} ${units[unitIdx] ?? 'TB'}`;
}

export function formatModifiedTime(epochMs: number): string {
  if (!epochMs) return '';
  const d = new Date(epochMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}
