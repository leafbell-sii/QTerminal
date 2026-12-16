import {
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  type LayoutNode,
  type PaneId,
  type SplitDirection,
} from './types';

export function clampRatio(ratio: number, min = MIN_SPLIT_RATIO, max = MAX_SPLIT_RATIO): number {
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_RATIO;
  }
  const safeMin = Math.max(MIN_SPLIT_RATIO, Math.min(min, MAX_SPLIT_RATIO));
  const safeMax = Math.min(MAX_SPLIT_RATIO, Math.max(max, safeMin));
  return Math.min(safeMax, Math.max(safeMin, ratio));
}

/**
 * Computes a clamped split ratio that respects both [0.15, 0.85] and a minimum pixel size
 * for both children along the split axis.
 */
export function clampRatioWithMinPixels(
  ratio: number,
  containerSizePx: number,
  minPaneSizePx: number,
): number {
  if (!Number.isFinite(containerSizePx) || containerSizePx <= 0) {
    return clampRatio(ratio);
  }
  const minByPixels = minPaneSizePx / containerSizePx;
  if (minByPixels >= 0.5) {
    return DEFAULT_SPLIT_RATIO;
  }
  return clampRatio(
    ratio,
    Math.max(MIN_SPLIT_RATIO, minByPixels),
    Math.min(MAX_SPLIT_RATIO, 1 - minByPixels),
  );
}

/**
 * Collects pane IDs in pre-order traversal (top-left -> top-right -> bottom-left -> bottom-right).
 */
export function collectPaneIds(node: LayoutNode): PaneId[] {
  if (node.type === 'leaf') {
    return [node.paneId];
  }
  return [...collectPaneIds(node.first), ...collectPaneIds(node.second)];
}

export function hasPane(node: LayoutNode, paneId: PaneId): boolean {
  if (node.type === 'leaf') {
    return node.paneId === paneId;
  }
  return hasPane(node.first, paneId) || hasPane(node.second, paneId);
}

/**
 * Returns the pane ID at a 1-based pre-order index (1..N), or null if out of bounds.
 */
export function getPaneAtIndex(node: LayoutNode, oneBasedIndex: number): PaneId | null {
  if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1) {
    return null;
  }
  const ids = collectPaneIds(node);
  return ids[oneBasedIndex - 1] ?? null;
}

export function updateSplitRatio(node: LayoutNode, splitId: string, ratio: number): LayoutNode {
  if (node.type === 'leaf') {
    return node;
  }
  if (node.id === splitId) {
    const nextRatio = clampRatio(ratio);
    if (nextRatio === node.ratio) {
      return node;
    }
    return {
      ...node,
      ratio: nextRatio,
    };
  }
  const nextFirst = updateSplitRatio(node.first, splitId, ratio);
  const nextSecond = updateSplitRatio(node.second, splitId, ratio);
  if (nextFirst === node.first && nextSecond === node.second) {
    return node;
  }
  return {
    ...node,
    first: nextFirst,
    second: nextSecond,
  };
}

export function resetSplitRatio(node: LayoutNode, splitId: string): LayoutNode {
  return updateSplitRatio(node, splitId, DEFAULT_SPLIT_RATIO);
}

export function splitPane(
  node: LayoutNode,
  targetPaneId: PaneId,
  newPaneId: PaneId,
  direction: SplitDirection,
  splitId: string,
  ratio = DEFAULT_SPLIT_RATIO,
): LayoutNode {
  if (node.type === 'leaf') {
    if (node.paneId !== targetPaneId) {
      return node;
    }
    return {
      type: 'split',
      id: splitId,
      direction,
      ratio: clampRatio(ratio),
      first: node,
      second: { type: 'leaf', paneId: newPaneId },
    };
  }
  const nextFirst = splitPane(node.first, targetPaneId, newPaneId, direction, splitId, ratio);
  const nextSecond = splitPane(node.second, targetPaneId, newPaneId, direction, splitId, ratio);
  if (nextFirst === node.first && nextSecond === node.second) {
    return node;
  }
  return {
    ...node,
    first: nextFirst,
    second: nextSecond,
  };
}

export function removePane(node: LayoutNode, targetPaneId: PaneId): LayoutNode | null {
  if (node.type === 'leaf') {
    return node.paneId === targetPaneId ? null : node;
  }
  if (node.first.type === 'leaf' && node.first.paneId === targetPaneId) {
    return node.second;
  }
  if (node.second.type === 'leaf' && node.second.paneId === targetPaneId) {
    return node.first;
  }
  const nextFirst = removePane(node.first, targetPaneId);
  if (nextFirst === null) {
    return node.second;
  }
  const nextSecond = removePane(node.second, targetPaneId);
  if (nextSecond === null) {
    return nextFirst;
  }
  if (nextFirst === node.first && nextSecond === node.second) {
    return node;
  }
  return {
    ...node,
    first: nextFirst,
    second: nextSecond,
  };
}

/**
 * Generates a unique pane ID (`pane-N`) not present in the provided set of IDs.
 */
export function nextUniquePaneId(existingIds: Iterable<PaneId>): PaneId {
  const used = new Set(existingIds);
  let idx = 1;
  while (used.has(`pane-${idx}`)) {
    idx += 1;
  }
  return `pane-${idx}`;
}

function collectSplitIds(node: LayoutNode, out: Set<string>): void {
  if (node.type === 'leaf') return;
  out.add(node.id);
  collectSplitIds(node.first, out);
  collectSplitIds(node.second, out);
}

/**
 * Generates a unique split node ID (`split-N`) not present in the layout tree.
 */
export function nextUniqueSplitId(root: LayoutNode): string {
  const used = new Set<string>();
  collectSplitIds(root, used);
  let idx = 1;
  while (used.has(`split-${idx}`)) {
    idx += 1;
  }
  return `split-${idx}`;
}

function findSiblingFirstPane(node: LayoutNode, targetPaneId: PaneId): PaneId | null {
  if (node.type === 'leaf') {
    return null;
  }
  if (node.first.type === 'leaf' && node.first.paneId === targetPaneId) {
    return collectPaneIds(node.second)[0] ?? null;
  }
  if (node.second.type === 'leaf' && node.second.paneId === targetPaneId) {
    return collectPaneIds(node.first)[0] ?? null;
  }
  return (
    findSiblingFirstPane(node.first, targetPaneId) ??
    findSiblingFirstPane(node.second, targetPaneId)
  );
}

/**
 * Picks the most natural fallback pane to focus after `removingPaneId` is closed:
 * prefers the immediate sibling subtree's first pane, falling back to the first remaining pane.
 */
export function findFallbackFocusPaneId(
  root: LayoutNode,
  removingPaneId: PaneId,
): PaneId | null {
  const sibling = findSiblingFirstPane(root, removingPaneId);
  if (sibling) {
    return sibling;
  }
  const remaining = collectPaneIds(root).filter((id) => id !== removingPaneId);
  return remaining[0] ?? null;
}
