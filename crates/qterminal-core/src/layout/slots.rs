use qterminal_protocol::{LayoutNodeDto, SplitDirectionDto};

use super::tree::clamp_default_ratio;
use super::types::{LayoutNode, NormalizedRect, PaneId, DEFAULT_SPLITTER_THICKNESS_PX};

#[derive(Debug, Clone, PartialEq)]
pub struct PaneSlotRect {
    pub pane_id: PaneId,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub visible: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SplitterSlotRect {
    pub split_id: String,
    pub direction: SplitDirectionDto,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub container_start: f32,
    pub container_size: f32,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ComputedLayoutSlots {
    pub panes: Vec<PaneSlotRect>,
    pub splitters: Vec<SplitterSlotRect>,
}

/// Flattens the binary `LayoutNode` tree into absolute pixel slots for Slint's non-recursive UI.
/// When `zoomed_pane_id` matches a leaf, that pane receives the full viewport while other panes
/// are marked `visible = false` (preserving their underlying terminal/explorer state).
pub fn compute_layout_slots(
    node: &LayoutNode,
    zoomed_pane_id: Option<&str>,
    viewport_width: f64,
    viewport_height: f64,
    splitter_thickness: f64,
) -> ComputedLayoutSlots {
    let w = viewport_width.max(0.0);
    let h = viewport_height.max(0.0);
    let gap = if splitter_thickness.is_finite() && splitter_thickness >= 0.0 {
        splitter_thickness
    } else {
        DEFAULT_SPLITTER_THICKNESS_PX
    };

    let mut result = ComputedLayoutSlots::default();
    if let Some(zoom_id) = zoomed_pane_id {
        let mut found = false;
        collect_zoomed_slots(node, zoom_id, w, h, &mut result.panes, &mut found);
        if found {
            return result;
        }
        result.panes.clear();
    }

    compute_slots_recursive(
        node,
        NormalizedRect {
            x: 0.0,
            y: 0.0,
            width: w,
            height: h,
        },
        gap,
        &mut result,
    );
    result
}

fn collect_zoomed_slots(
    node: &LayoutNode,
    zoom_id: &str,
    w: f64,
    h: f64,
    panes: &mut Vec<PaneSlotRect>,
    found: &mut bool,
) {
    match node {
        LayoutNodeDto::Leaf { pane_id } => {
            let is_zoomed = pane_id == zoom_id;
            if is_zoomed {
                *found = true;
            }
            panes.push(PaneSlotRect {
                pane_id: pane_id.clone(),
                x: 0.0,
                y: 0.0,
                width: if is_zoomed { w as f32 } else { 0.0 },
                height: if is_zoomed { h as f32 } else { 0.0 },
                visible: is_zoomed,
            });
        }
        LayoutNodeDto::Split { first, second, .. } => {
            collect_zoomed_slots(first, zoom_id, w, h, panes, found);
            collect_zoomed_slots(second, zoom_id, w, h, panes, found);
        }
    }
}

fn compute_slots_recursive(
    node: &LayoutNode,
    bounds: NormalizedRect,
    gap: f64,
    out: &mut ComputedLayoutSlots,
) {
    match node {
        LayoutNodeDto::Leaf { pane_id } => {
            out.panes.push(PaneSlotRect {
                pane_id: pane_id.clone(),
                x: bounds.x as f32,
                y: bounds.y as f32,
                width: bounds.width.max(0.0) as f32,
                height: bounds.height.max(0.0) as f32,
                visible: true,
            });
        }
        LayoutNodeDto::Split {
            id,
            direction,
            ratio,
            first,
            second,
        } => {
            let r = clamp_default_ratio(*ratio);
            match direction {
                SplitDirectionDto::Horizontal => {
                    let effective_gap = gap.min(bounds.width);
                    let avail = (bounds.width - effective_gap).max(0.0);
                    let first_w = avail * r;
                    let second_w = (avail - first_w).max(0.0);
                    out.splitters.push(SplitterSlotRect {
                        split_id: id.clone(),
                        direction: *direction,
                        x: (bounds.x + first_w) as f32,
                        y: bounds.y as f32,
                        width: effective_gap as f32,
                        height: bounds.height.max(0.0) as f32,
                        container_start: bounds.x as f32,
                        container_size: avail as f32,
                    });
                    compute_slots_recursive(
                        first,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y,
                            width: first_w,
                            height: bounds.height,
                        },
                        gap,
                        out,
                    );
                    compute_slots_recursive(
                        second,
                        NormalizedRect {
                            x: bounds.x + first_w + effective_gap,
                            y: bounds.y,
                            width: second_w,
                            height: bounds.height,
                        },
                        gap,
                        out,
                    );
                }
                SplitDirectionDto::Vertical => {
                    let effective_gap = gap.min(bounds.height);
                    let avail = (bounds.height - effective_gap).max(0.0);
                    let first_h = avail * r;
                    let second_h = (avail - first_h).max(0.0);
                    out.splitters.push(SplitterSlotRect {
                        split_id: id.clone(),
                        direction: *direction,
                        x: bounds.x as f32,
                        y: (bounds.y + first_h) as f32,
                        width: bounds.width.max(0.0) as f32,
                        height: effective_gap as f32,
                        container_start: bounds.y as f32,
                        container_size: avail as f32,
                    });
                    compute_slots_recursive(
                        first,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y,
                            width: bounds.width,
                            height: first_h,
                        },
                        gap,
                        out,
                    );
                    compute_slots_recursive(
                        second,
                        NormalizedRect {
                            x: bounds.x,
                            y: bounds.y + first_h + effective_gap,
                            width: bounds.width,
                            height: second_h,
                        },
                        gap,
                        out,
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{create_layout_from_template, LayoutTemplateId};

    #[test]
    fn compute_layout_slots_handles_quad_and_zoom() {
        let tree = create_layout_from_template(LayoutTemplateId::Quad2x2);
        let slots = compute_layout_slots(&tree, None, 1004.0, 804.0, 4.0);
        assert_eq!(slots.panes.len(), 4);
        assert_eq!(slots.splitters.len(), 3);
        assert!(slots.panes.iter().all(|p| p.visible));
        assert!((slots.panes[0].width - 500.0).abs() < 0.01);
        assert!((slots.panes[0].height - 400.0).abs() < 0.01);

        let zoomed = compute_layout_slots(&tree, Some("pane-3"), 1004.0, 804.0, 4.0);
        assert_eq!(zoomed.panes.len(), 4);
        assert!(zoomed.splitters.is_empty());
        assert_eq!(zoomed.panes.iter().filter(|p| p.visible).count(), 1);
        let p3 = zoomed.panes.iter().find(|p| p.pane_id == "pane-3").unwrap();
        assert_eq!(p3.width, 1004.0);
        assert_eq!(p3.height, 804.0);
    }
}
