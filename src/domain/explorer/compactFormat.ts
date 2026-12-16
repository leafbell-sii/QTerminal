export type FileTableDensity = 'wide' | 'compact' | 'stacked';

export const FILE_TABLE_WIDE_MIN_PX = 440;
export const FILE_TABLE_COMPACT_MIN_PX = 310;

/**
 * Resolves the responsive layout mode for FileTable based on container width:
 * - `wide` (>= 440px): full 5-column single-line table
 * - `compact` (310..439px): tightened 5-column single-line table with short date format
 * - `stacked` (< 310px): multi-line stacked rows so filename + metadata never clip
 */
export function resolveFileTableDensity(widthPx: number): FileTableDensity {
  if (!Number.isFinite(widthPx) || widthPx <= 0) {
    return 'wide';
  }
  if (widthPx >= FILE_TABLE_WIDE_MIN_PX) {
    return 'wide';
  }
  if (widthPx >= FILE_TABLE_COMPACT_MIN_PX) {
    return 'compact';
  }
  return 'stacked';
}

/**
 * Formats a file modified timestamp compactly for narrow panes:
 * - Same calendar year as `nowMs`: `MM-DD HH:mm`
 * - Earlier/other year: `YY-MM-DD`
 */
export function formatCompactModifiedTime(epochMs: number, nowMs: number = Date.now()): string {
  if (!epochMs) return '';
  const d = new Date(epochMs);
  const now = new Date(nowMs);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
  }
  const yy = String(d.getFullYear()).slice(-2);
  return `${yy}-${mm}-${dd}`;
}
