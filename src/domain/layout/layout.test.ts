import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPLIT_RATIO,
  LAYOUT_TEMPLATE_IDS,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  clampRatio,
  clampRatioWithMinPixels,
  collectPaneIds,
  computePaneRects,
  createLayoutFromTemplate,
  findNeighborInDirection,
  getPaneAtIndex,
  hasPane,
  removePane,
  resetSplitRatio,
  splitPane,
  updateSplitRatio,
} from './index';

describe('domain/layout tree operations', () => {
  it('clamps split ratios strictly within [0.15, 0.85]', () => {
    expect(clampRatio(0.01)).toBe(MIN_SPLIT_RATIO);
    expect(clampRatio(0.99)).toBe(MAX_SPLIT_RATIO);
    expect(clampRatio(0.42)).toBe(0.42);
    expect(clampRatio(Number.NaN)).toBe(DEFAULT_SPLIT_RATIO);
  });

  it('clamps split ratio respecting minimum pixel dimensions', () => {
    // 1000px container, 180px min => min ratio = 0.18, max = 0.82
    expect(clampRatioWithMinPixels(0.1, 1000, 180)).toBeCloseTo(0.18, 5);
    expect(clampRatioWithMinPixels(0.9, 1000, 180)).toBeCloseTo(0.82, 5);
    // 300px container, 180px min => cannot satisfy both, falls back to 0.5
    expect(clampRatioWithMinPixels(0.2, 300, 180)).toBe(0.5);
  });

  it('updates and resets split ratios immutably', () => {
    const quad = createLayoutFromTemplate('quad_2x2');
    const updated = updateSplitRatio(quad, 'split-top', 0.72);

    expect(updated).not.toBe(quad);
    expect(updated.type === 'split' && updated.first.type === 'split' && updated.first.ratio).toBe(
      0.72,
    );
    // Out-of-range ratios get clamped
    const clamped = updateSplitRatio(quad, 'split-root', 0.99);
    expect(clamped.type === 'split' && clamped.ratio).toBe(MAX_SPLIT_RATIO);

    const reset = resetSplitRatio(clamped, 'split-root');
    expect(reset.type === 'split' && reset.ratio).toBe(DEFAULT_SPLIT_RATIO);
  });

  it('splits and removes panes cleanly', () => {
    const leaf = { type: 'leaf' as const, paneId: 'pane-1' };
    const split = splitPane(leaf, 'pane-1', 'pane-2', 'horizontal', 'split-1', 0.6);
    expect(collectPaneIds(split)).toEqual(['pane-1', 'pane-2']);
    expect(hasPane(split, 'pane-2')).toBe(true);

    const afterRemove = removePane(split, 'pane-1');
    expect(afterRemove).toEqual({ type: 'leaf', paneId: 'pane-2' });
  });

  it('provides 1-based pre-order pane indexing for all 9 templates', () => {
    expect(LAYOUT_TEMPLATE_IDS).toHaveLength(9);

    const single = createLayoutFromTemplate('single');
    expect(collectPaneIds(single)).toEqual(['pane-1']);

    const quad = createLayoutFromTemplate('quad_2x2');
    expect(collectPaneIds(quad)).toEqual(['pane-1', 'pane-2', 'pane-3', 'pane-4']);
    expect(getPaneAtIndex(quad, 1)).toBe('pane-1');
    expect(getPaneAtIndex(quad, 4)).toBe('pane-4');
    expect(getPaneAtIndex(quad, 5)).toBeNull();
    expect(getPaneAtIndex(quad, 0)).toBeNull();

    const tripleTop = createLayoutFromTemplate('triple_top2_bottom1');
    expect(collectPaneIds(tripleTop)).toEqual(['pane-1', 'pane-2', 'pane-3']);

    const tripleBottom = createLayoutFromTemplate('triple_top1_bottom2');
    expect(collectPaneIds(tripleBottom)).toEqual(['pane-1', 'pane-2', 'pane-3']);

    const tripleLeft = createLayoutFromTemplate('triple_left1_right2');
    expect(collectPaneIds(tripleLeft)).toEqual(['pane-1', 'pane-2', 'pane-3']);

    const tripleLeft2 = createLayoutFromTemplate('triple_left2_right1');
    expect(collectPaneIds(tripleLeft2)).toEqual(['pane-1', 'pane-3', 'pane-2']);

    const tripleCols = createLayoutFromTemplate('triple_columns');
    expect(collectPaneIds(tripleCols)).toEqual(['pane-1', 'pane-2', 'pane-3']);

    const dualH = createLayoutFromTemplate('dual_horizontal');
    expect(collectPaneIds(dualH)).toEqual(['pane-1', 'pane-2']);

    const dualV = createLayoutFromTemplate('dual_vertical');
    expect(collectPaneIds(dualV)).toEqual(['pane-1', 'pane-2']);
  });
});

describe('domain/layout geometry & directional focus', () => {
  it('computes exact normalized rects for quad_2x2', () => {
    const quad = createLayoutFromTemplate('quad_2x2');
    const rects = computePaneRects(quad);

    expect(rects['pane-1']).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 });
    expect(rects['pane-2']).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
    expect(rects['pane-3']).toEqual({ x: 0, y: 0.5, width: 0.5, height: 0.5 });
    expect(rects['pane-4']).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  });

  it('navigates all 4 directions in quad_2x2', () => {
    const quad = createLayoutFromTemplate('quad_2x2');
    expect(findNeighborInDirection(quad, 'pane-1', 'right')).toBe('pane-2');
    expect(findNeighborInDirection(quad, 'pane-1', 'down')).toBe('pane-3');
    expect(findNeighborInDirection(quad, 'pane-1', 'left')).toBeNull();
    expect(findNeighborInDirection(quad, 'pane-1', 'up')).toBeNull();

    expect(findNeighborInDirection(quad, 'pane-4', 'left')).toBe('pane-3');
    expect(findNeighborInDirection(quad, 'pane-4', 'up')).toBe('pane-2');
    expect(findNeighborInDirection(quad, 'pane-4', 'right')).toBeNull();
    expect(findNeighborInDirection(quad, 'pane-4', 'down')).toBeNull();
  });

  it('navigates asymmetric triple_top2_bottom1 correctly', () => {
    const triple = createLayoutFromTemplate('triple_top2_bottom1');
    expect(findNeighborInDirection(triple, 'pane-1', 'right')).toBe('pane-2');
    expect(findNeighborInDirection(triple, 'pane-1', 'down')).toBe('pane-3');
    expect(findNeighborInDirection(triple, 'pane-2', 'down')).toBe('pane-3');
    // From wide bottom pane-3 going up, both pane-1 and pane-2 are adjacent above
    const upFromBottom = findNeighborInDirection(triple, 'pane-3', 'up');
    expect(['pane-1', 'pane-2']).toContain(upFromBottom);
    expect(findNeighborInDirection(triple, 'pane-3', 'left')).toBeNull();
  });

  it('navigates asymmetric triple_left1_right2 correctly', () => {
    const triple = createLayoutFromTemplate('triple_left1_right2');
    expect(findNeighborInDirection(triple, 'pane-2', 'left')).toBe('pane-1');
    expect(findNeighborInDirection(triple, 'pane-3', 'left')).toBe('pane-1');
    expect(findNeighborInDirection(triple, 'pane-2', 'down')).toBe('pane-3');
    expect(findNeighborInDirection(triple, 'pane-3', 'up')).toBe('pane-2');
    const rightFromLeft = findNeighborInDirection(triple, 'pane-1', 'right');
    expect(['pane-2', 'pane-3']).toContain(rightFromLeft);
  });

  it('navigates asymmetric triple_left2_right1 correctly', () => {
    const triple = createLayoutFromTemplate('triple_left2_right1');
    expect(findNeighborInDirection(triple, 'pane-1', 'right')).toBe('pane-2');
    expect(findNeighborInDirection(triple, 'pane-3', 'right')).toBe('pane-2');
    expect(findNeighborInDirection(triple, 'pane-1', 'down')).toBe('pane-3');
    expect(findNeighborInDirection(triple, 'pane-3', 'up')).toBe('pane-1');
    const leftFromRight = findNeighborInDirection(triple, 'pane-2', 'left');
    expect(['pane-1', 'pane-3']).toContain(leftFromRight);
  });
});
