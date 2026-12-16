import { describe, expect, it } from 'vitest';
import {
  FILE_TABLE_COMPACT_MIN_PX,
  FILE_TABLE_WIDE_MIN_PX,
  formatCompactModifiedTime,
  resolveFileTableDensity,
} from './compactFormat';

describe('domain/explorer/compactFormat', () => {
  it('resolves wide, compact, and stacked densities cleanly across breakpoints', () => {
    expect(resolveFileTableDensity(0)).toBe('wide');
    expect(resolveFileTableDensity(Number.NaN)).toBe('wide');
    expect(resolveFileTableDensity(FILE_TABLE_WIDE_MIN_PX)).toBe('wide');
    expect(resolveFileTableDensity(FILE_TABLE_WIDE_MIN_PX - 1)).toBe('compact');
    expect(resolveFileTableDensity(FILE_TABLE_COMPACT_MIN_PX)).toBe('compact');
    expect(resolveFileTableDensity(FILE_TABLE_COMPACT_MIN_PX - 1)).toBe('stacked');
    expect(resolveFileTableDensity(180)).toBe('stacked');
  });

  it('formats same-year dates as MM-DD HH:mm and other-year dates as YY-MM-DD', () => {
    const now = new Date(2026, 11, 16, 12, 0).getTime();
    const sameYear = new Date(2026, 3, 5, 9, 7).getTime();
    const prevYear = new Date(2025, 0, 22, 18, 45).getTime();

    expect(formatCompactModifiedTime(0, now)).toBe('');
    expect(formatCompactModifiedTime(sameYear, now)).toBe('04-05 09:07');
    expect(formatCompactModifiedTime(prevYear, now)).toBe('25-01-22');
  });
});
