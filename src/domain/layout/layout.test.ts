import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPLIT_RATIO,
  LAYOUT_TEMPLATE_GROUPS,
  LAYOUT_TEMPLATE_IDS,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  PRIMARY_LAYOUT_TEMPLATES,
  clampRatio,
  clampRatioWithMinPixels,
  collectPaneIds,
  computePaneRects,
  createLayoutFromTemplate,
  findFallbackFocusPaneId,
  findNeighborInDirection,
  getPaneAtIndex,
  hasPane,
  inferTemplateFromLayout,
  nextUniquePaneId,
  nextUniqueSplitId,
  removePane,
  resetSplitRatio,
  resolveToolbarTemplate,
  splitPane,
  updateSplitRatio,
  type FocusDirection,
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

  it('provides 1-based pre-order pane indexing for all 22 templates', () => {
    expect(LAYOUT_TEMPLATE_IDS).toHaveLength(22);
    expect(LAYOUT_TEMPLATE_GROUPS.map((g) => g.templates.length)).toEqual([1, 2, 6, 13]);

    for (const group of LAYOUT_TEMPLATE_GROUPS) {
      for (const templateId of group.templates) {
        const tree = createLayoutFromTemplate(templateId);
        const ids = collectPaneIds(tree);
        expect(ids).toHaveLength(group.paneCount);
        expect(new Set(ids).size).toBe(group.paneCount);
        for (let i = 1; i <= group.paneCount; i += 1) {
          expect(ids).toContain(`pane-${i}`);
        }
        expect(inferTemplateFromLayout(tree)).toBe(templateId);
      }
    }

    const quad = createLayoutFromTemplate('quad_2x2');
    expect(getPaneAtIndex(quad, 1)).toBe('pane-1');
    expect(getPaneAtIndex(quad, 4)).toBe('pane-4');
    expect(getPaneAtIndex(quad, 5)).toBeNull();
    expect(getPaneAtIndex(quad, 0)).toBeNull();
  });

  it('tiles [0..1, 0..1] cleanly with no overlaps and full directional reachability for all 22 templates', () => {
    const directions: FocusDirection[] = ['up', 'down', 'left', 'right'];

    for (const templateId of LAYOUT_TEMPLATE_IDS) {
      const tree = createLayoutFromTemplate(templateId);
      const rects = computePaneRects(tree);
      const entries = Object.entries(rects);

      // Total area must equal 1.0 and every pane must have positive size
      const totalArea = entries.reduce((sum, [, r]) => sum + r.width * r.height, 0);
      expect(totalArea).toBeCloseTo(1, 5);
      for (const [, r] of entries) {
        expect(r.width).toBeGreaterThan(0.1);
        expect(r.height).toBeGreaterThan(0.1);
      }

      // BFS from pane-1 via Alt+Arrow directional focus must reach every pane
      const visited = new Set<string>(['pane-1']);
      const queue = ['pane-1'];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const dir of directions) {
          const neighbor = findNeighborInDirection(tree, current, dir);
          if (neighbor && !visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        }
      }
      expect(visited.size).toBe(entries.length);
    }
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

  it('generates unique pane/split IDs, resolves fallback focus, and classifies primary vs custom templates', () => {
    expect(PRIMARY_LAYOUT_TEMPLATES).toEqual(['quad_2x2', 'dual_horizontal', 'triple_columns']);
    expect(resolveToolbarTemplate(createLayoutFromTemplate('quad_2x2'))).toBe('quad_2x2');
    expect(resolveToolbarTemplate(createLayoutFromTemplate('dual_horizontal'))).toBe('dual_horizontal');
    expect(resolveToolbarTemplate(createLayoutFromTemplate('triple_columns'))).toBe('triple_columns');
    expect(resolveToolbarTemplate(createLayoutFromTemplate('dual_vertical'))).toBe('custom');
    expect(resolveToolbarTemplate(createLayoutFromTemplate('single'))).toBe('custom');

    const base = createLayoutFromTemplate('dual_horizontal');
    expect(nextUniquePaneId(collectPaneIds(base))).toBe('pane-3');
    expect(nextUniqueSplitId(base)).toBe('split-1');

    const split = splitPane(base, 'pane-2', 'pane-3', 'vertical', 'split-1');
    expect(resolveToolbarTemplate(split)).toBe('custom');
    expect(findFallbackFocusPaneId(split, 'pane-3')).toBe('pane-2');
    expect(findFallbackFocusPaneId(split, 'pane-1')).toBe('pane-2');
  });
});
