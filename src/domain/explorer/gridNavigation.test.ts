import { describe, expect, it } from 'vitest';
import { computeGridColumns, moveGridIndex } from './gridNavigation';

describe('gridNavigation', () => {
  it('computes responsive column count with minimum of 1', () => {
    expect(computeGridColumns(120, 112, 8, 16)).toBe(1);
    expect(computeGridColumns(500, 112, 8, 16)).toBe(4);
    expect(computeGridColumns(500, 176, 8, 16)).toBe(2);
  });

  it('moves selection in 2D grid and clamps cleanly on partial last row', () => {
    // 10 items, 4 columns: row 0 = 0..3, row 1 = 4..7, row 2 = 8..9
    expect(moveGridIndex(-1, 'ArrowDown', 10, 4)).toBe(0);
    expect(moveGridIndex(0, 'ArrowRight', 10, 4)).toBe(1);
    expect(moveGridIndex(1, 'ArrowDown', 10, 4)).toBe(5);
    expect(moveGridIndex(6, 'ArrowDown', 10, 4)).toBe(9);
    expect(moveGridIndex(5, 'ArrowUp', 10, 4)).toBe(1);
    expect(moveGridIndex(0, 'ArrowLeft', 10, 4)).toBe(0);
    expect(moveGridIndex(2, 'End', 10, 4)).toBe(9);
    expect(moveGridIndex(9, 'Home', 10, 4)).toBe(0);
    expect(moveGridIndex(0, 'PageDown', 10, 4, 2)).toBe(8);
  });
});
