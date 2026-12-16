export type GridNavKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown';

export function computeGridColumns(
  viewportWidth: number,
  tileMinWidth: number,
  gapPx = 8,
  horizontalPaddingPx = 16,
): number {
  const usable = Math.max(0, viewportWidth - horizontalPaddingPx);
  if (usable <= 0 || tileMinWidth <= 0) {
    return 1;
  }
  return Math.max(1, Math.floor((usable + gapPx) / (tileMinWidth + gapPx)));
}

export function moveGridIndex(
  currentIndex: number,
  key: GridNavKey,
  totalItems: number,
  columns: number,
  pageRows = 4,
): number {
  if (totalItems <= 0) {
    return -1;
  }
  const cols = Math.max(1, columns);
  const last = totalItems - 1;
  const cur = currentIndex < 0 ? 0 : Math.min(currentIndex, last);

  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'ArrowRight':
      return currentIndex < 0 ? 0 : Math.min(last, cur + 1);
    case 'ArrowLeft':
      return currentIndex < 0 ? 0 : Math.max(0, cur - 1);
    case 'ArrowDown':
      return currentIndex < 0 ? 0 : Math.min(last, cur + cols);
    case 'ArrowUp':
      return currentIndex < 0 ? 0 : Math.max(0, cur - cols);
    case 'PageDown':
      return Math.min(last, cur + cols * Math.max(1, pageRows));
    case 'PageUp':
      return Math.max(0, cur - cols * Math.max(1, pageRows));
  }
}
