import type { FocusDirection, LayoutNode, NormalizedRect, PaneId } from './types';

const EPSILON = 1e-6;

export function computePaneRects(
  node: LayoutNode,
  bounds: NormalizedRect = { x: 0, y: 0, width: 1, height: 1 },
): Record<PaneId, NormalizedRect> {
  if (node.type === 'leaf') {
    return { [node.paneId]: bounds };
  }

  if (node.direction === 'horizontal') {
    const firstWidth = bounds.width * node.ratio;
    const secondWidth = bounds.width - firstWidth;
    return {
      ...computePaneRects(node.first, {
        x: bounds.x,
        y: bounds.y,
        width: firstWidth,
        height: bounds.height,
      }),
      ...computePaneRects(node.second, {
        x: bounds.x + firstWidth,
        y: bounds.y,
        width: secondWidth,
        height: bounds.height,
      }),
    };
  }

  const firstHeight = bounds.height * node.ratio;
  const secondHeight = bounds.height - firstHeight;
  return {
    ...computePaneRects(node.first, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: firstHeight,
    }),
    ...computePaneRects(node.second, {
      x: bounds.x,
      y: bounds.y + firstHeight,
      width: bounds.width,
      height: secondHeight,
    }),
  };
}

function centerOf(rect: NormalizedRect): { cx: number; cy: number } {
  return {
    cx: rect.x + rect.width / 2,
    cy: rect.y + rect.height / 2,
  };
}

function intervalOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Finds the best neighboring pane in the requested direction using normalized [0..1, 0..1] geometry.
 * Prefers panes sharing an edge (positive perpendicular overlap and minimal gap), then nearest center.
 */
export function findNeighborInDirection(
  node: LayoutNode,
  currentPaneId: PaneId,
  direction: FocusDirection,
): PaneId | null {
  const rects = computePaneRects(node);
  const current = rects[currentPaneId];
  if (!current) {
    return null;
  }

  const currentCenter = centerOf(current);
  let bestPaneId: PaneId | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const [candidateId, candidate] of Object.entries(rects)) {
    if (candidateId === currentPaneId) {
      continue;
    }

    let primaryGap: number;
    let perpOverlap: number;

    switch (direction) {
      case 'right': {
        primaryGap = candidate.x - (current.x + current.width);
        perpOverlap = intervalOverlap(
          current.y,
          current.y + current.height,
          candidate.y,
          candidate.y + candidate.height,
        );
        break;
      }
      case 'left': {
        primaryGap = current.x - (candidate.x + candidate.width);
        perpOverlap = intervalOverlap(
          current.y,
          current.y + current.height,
          candidate.y,
          candidate.y + candidate.height,
        );
        break;
      }
      case 'down': {
        primaryGap = candidate.y - (current.y + current.height);
        perpOverlap = intervalOverlap(
          current.x,
          current.x + current.width,
          candidate.x,
          candidate.x + candidate.width,
        );
        break;
      }
      case 'up': {
        primaryGap = current.y - (candidate.y + candidate.height);
        perpOverlap = intervalOverlap(
          current.x,
          current.x + current.width,
          candidate.x,
          candidate.x + candidate.width,
        );
        break;
      }
    }

    // Must lie strictly in the requested direction (touching edges have gap ~ 0).
    if (primaryGap < -EPSILON) {
      continue;
    }

    const candidateCenter = centerOf(candidate);
    const dx = candidateCenter.cx - currentCenter.cx;
    const dy = candidateCenter.cy - currentCenter.cy;
    const centerDist = Math.hypot(dx, dy);

    // Strongly prefer candidates that overlap along the perpendicular axis (direct neighbors).
    const overlapPenalty = perpOverlap > EPSILON ? 0 : 10;
    const score = overlapPenalty + Math.max(0, primaryGap) * 4 + centerDist;

    if (score < bestScore - EPSILON) {
      bestScore = score;
      bestPaneId = candidateId;
    }
  }

  return bestPaneId;
}
