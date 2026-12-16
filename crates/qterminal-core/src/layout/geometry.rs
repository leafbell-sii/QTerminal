use std::collections::BTreeMap;

use qterminal_protocol::{LayoutNodeDto, SplitDirectionDto};

use super::tree::clamp_default_ratio;
use super::types::{FocusDirection, LayoutNode, NormalizedRect, PaneId};

const EPSILON: f64 = 1e-6;

pub fn compute_pane_rects(node: &LayoutNode) -> BTreeMap<PaneId, NormalizedRect> {
    let mut out = BTreeMap::new();
    compute_pane_rects_inner(
        node,
        NormalizedRect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        },
        &mut out,
    );
    out
}

fn compute_pane_rects_inner(
    node: &LayoutNode,
    bounds: NormalizedRect,
    out: &mut BTreeMap<PaneId, NormalizedRect>,
) {
    match node {
        LayoutNodeDto::Leaf { pane_id } => {
            out.insert(pane_id.clone(), bounds);
        }
        LayoutNodeDto::Split {
            direction,
            ratio,
            first,
            second,
            ..
        } => {
            let r = clamp_default_ratio(*ratio);
            match direction {
                SplitDirectionDto::Horizontal => {
                    let first_w = bounds.width * r;
                    let second_w = bounds.width - first_w;
                    compute_pane_rects_inner(
                        first,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y,
                            width: first_w,
                            height: bounds.height,
                        },
                        out,
                    );
                    compute_pane_rects_inner(
                        second,
                        NormalizedRect {
                            x: bounds.x + first_w,
                            y: bounds.y,
                            width: second_w,
                            height: bounds.height,
                        },
                        out,
                    );
                }
                SplitDirectionDto::Vertical => {
                    let first_h = bounds.height * r;
                    let second_h = bounds.height - first_h;
                    compute_pane_rects_inner(
                        first,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y,
                            width: bounds.width,
                            height: first_h,
                        },
                        out,
                    );
                    compute_pane_rects_inner(
                        second,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y + first_h,
                            width: bounds.width,
                            height: second_h,
                        },
                        out,
                    );
                }
            }
        }
    }
}

fn interval_overlap(a_start: f64, a_end: f64, b_start: f64, b_end: f64) -> f64 {
    (a_end.min(b_end) - a_start.max(b_start)).max(0.0)
}

pub fn find_neighbor_in_direction(
    node: &LayoutNode,
    current_pane_id: &str,
    direction: FocusDirection,
) -> Option<PaneId> {
    let rects = compute_pane_rects(node);
    let current = rects.get(current_pane_id)?;
    let cur_cx = current.x + current.width / 2.0;
    let cur_cy = current.y + current.height / 2.0;

    let mut best_id: Option<PaneId> = None;
    let mut best_score = f64::INFINITY;

    for (candidate_id, candidate) in &rects {
        if candidate_id == current_pane_id {
            continue;
        }
        let (primary_gap, perp_overlap) = match direction {
            FocusDirection::Right => (
                candidate.x - (current.x + current.width),
                interval_overlap(
                    current.y,
                    current.y + current.height,
                    candidate.y,
                    candidate.y + candidate.height,
                ),
            ),
            FocusDirection::Left => (
                current.x - (candidate.x + candidate.width),
                interval_overlap(
                    current.y,
                    current.y + current.height,
                    candidate.y,
                    candidate.y + candidate.height,
                ),
            ),
            FocusDirection::Down => (
                candidate.y - (current.y + current.height),
                interval_overlap(
                    current.x,
                    current.x + current.width,
                    candidate.x,
                    candidate.x + candidate.width,
                ),
            ),
            FocusDirection::Up => (
                current.y - (candidate.y + candidate.height),
                interval_overlap(
                    current.x,
                    current.x + current.width,
                    candidate.x,
                    candidate.x + candidate.width,
                ),
            ),
        };

        if primary_gap < -EPSILON {
            continue;
        }
        let cand_cx = candidate.x + candidate.width / 2.0;
        let cand_cy = candidate.y + candidate.height / 2.0;
        let center_dist = (cand_cx - cur_cx).hypot(cand_cy - cur_cy);
        let overlap_penalty = if perp_overlap > EPSILON { 0.0 } else { 10.0 };
        let score = overlap_penalty + primary_gap.max(0.0) * 4.0 + center_dist;
        if score < best_score - EPSILON {
            best_score = score;
            best_id = Some(candidate_id.clone());
        }
    }

    best_id
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId};

    #[test]
    fn quad_2x2_neighbor_navigation_works_in_all_directions() {
        let tree = create_layout_from_template(LayoutTemplateId::Quad2x2);
        assert_eq!(
            find_neighbor_in_direction(&tree, "pane-1", FocusDirection::Right),
            Some("pane-2".to_string())
        );
        assert_eq!(
            find_neighbor_in_direction(&tree, "pane-1", FocusDirection::Down),
            Some("pane-3".to_string())
        );
        assert_eq!(
            find_neighbor_in_direction(&tree, "pane-4", FocusDirection::Left),
            Some("pane-3".to_string())
        );
        assert_eq!(
            find_neighbor_in_direction(&tree, "pane-4", FocusDirection::Up),
            Some("pane-2".to_string())
        );
        assert_eq!(
            find_neighbor_in_direction(&tree, "pane-1", FocusDirection::Left),
            None
        );
    }
}
