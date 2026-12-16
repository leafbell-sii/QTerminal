use qterminal_protocol::{LayoutNodeDto, SplitDirectionDto};

use super::types::{LayoutNode, LayoutTemplateGroup, LayoutTemplateId};

pub const PRIMARY_LAYOUT_TEMPLATES: &[LayoutTemplateId] = &[
    LayoutTemplateId::Quad2x2,
    LayoutTemplateId::DualHorizontal,
    LayoutTemplateId::TripleColumns,
];

pub const LAYOUT_TEMPLATE_GROUPS: &[LayoutTemplateGroup] = &[
    LayoutTemplateGroup {
        pane_count: 1,
        templates: &[LayoutTemplateId::Single],
    },
    LayoutTemplateGroup {
        pane_count: 2,
        templates: &[
            LayoutTemplateId::DualHorizontal,
            LayoutTemplateId::DualVertical,
        ],
    },
    LayoutTemplateGroup {
        pane_count: 3,
        templates: &[
            LayoutTemplateId::TripleColumns,
            LayoutTemplateId::TripleRows,
            LayoutTemplateId::TripleLeft2Right1,
            LayoutTemplateId::TripleLeft1Right2,
            LayoutTemplateId::TripleTop2Bottom1,
            LayoutTemplateId::TripleTop1Bottom2,
        ],
    },
    LayoutTemplateGroup {
        pane_count: 4,
        templates: &[
            LayoutTemplateId::Quad2x2,
            LayoutTemplateId::QuadColumns,
            LayoutTemplateId::QuadRows,
            LayoutTemplateId::QuadLeft1Right3Rows,
            LayoutTemplateId::QuadLeft3RowsRight1,
            LayoutTemplateId::QuadTop1Bottom3Cols,
            LayoutTemplateId::QuadTop3ColsBottom1,
            LayoutTemplateId::QuadCols3LeftSplit,
            LayoutTemplateId::QuadCols3MidSplit,
            LayoutTemplateId::QuadCols3RightSplit,
            LayoutTemplateId::QuadRows3TopSplit,
            LayoutTemplateId::QuadRows3MidSplit,
            LayoutTemplateId::QuadRows3BottomSplit,
        ],
    },
];

fn leaf(pane_id: &str) -> LayoutNode {
    LayoutNodeDto::Leaf {
        pane_id: pane_id.to_string(),
    }
}

fn h_split(id: &str, ratio: f64, first: LayoutNode, second: LayoutNode) -> LayoutNode {
    LayoutNodeDto::Split {
        id: id.to_string(),
        direction: SplitDirectionDto::Horizontal,
        ratio,
        first: Box::new(first),
        second: Box::new(second),
    }
}

fn v_split(id: &str, ratio: f64, first: LayoutNode, second: LayoutNode) -> LayoutNode {
    LayoutNodeDto::Split {
        id: id.to_string(),
        direction: SplitDirectionDto::Vertical,
        ratio,
        first: Box::new(first),
        second: Box::new(second),
    }
}

pub fn all_layout_template_ids() -> Vec<LayoutTemplateId> {
    LAYOUT_TEMPLATE_GROUPS
        .iter()
        .flat_map(|g| g.templates.iter().copied())
        .collect()
}

pub fn create_layout_from_template(template: LayoutTemplateId) -> LayoutNode {
    match template {
        LayoutTemplateId::Single => leaf("pane-1"),
        LayoutTemplateId::DualHorizontal => {
            h_split("split-root", 0.5, leaf("pane-1"), leaf("pane-2"))
        }
        LayoutTemplateId::DualVertical => {
            v_split("split-root", 0.5, leaf("pane-1"), leaf("pane-2"))
        }
        LayoutTemplateId::TripleColumns => h_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            h_split("split-right", 0.5, leaf("pane-2"), leaf("pane-3")),
        ),
        LayoutTemplateId::TripleRows => v_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            v_split("split-bottom", 0.5, leaf("pane-2"), leaf("pane-3")),
        ),
        LayoutTemplateId::TripleLeft2Right1 => h_split(
            "split-root",
            0.5,
            v_split("split-left", 0.5, leaf("pane-1"), leaf("pane-3")),
            leaf("pane-2"),
        ),
        LayoutTemplateId::TripleLeft1Right2 => h_split(
            "split-root",
            0.5,
            leaf("pane-1"),
            v_split("split-right", 0.5, leaf("pane-2"), leaf("pane-3")),
        ),
        LayoutTemplateId::TripleTop2Bottom1 => v_split(
            "split-root",
            0.6,
            h_split("split-top", 0.5, leaf("pane-1"), leaf("pane-2")),
            leaf("pane-3"),
        ),
        LayoutTemplateId::TripleTop1Bottom2 => v_split(
            "split-root",
            0.4,
            leaf("pane-1"),
            h_split("split-bottom", 0.5, leaf("pane-2"), leaf("pane-3")),
        ),
        LayoutTemplateId::Quad2x2 => v_split(
            "split-root",
            0.5,
            h_split("split-top", 0.5, leaf("pane-1"), leaf("pane-2")),
            h_split("split-bottom", 0.5, leaf("pane-3"), leaf("pane-4")),
        ),
        LayoutTemplateId::QuadColumns => h_split(
            "split-root",
            0.5,
            h_split("split-left", 0.5, leaf("pane-1"), leaf("pane-2")),
            h_split("split-right", 0.5, leaf("pane-3"), leaf("pane-4")),
        ),
        LayoutTemplateId::QuadRows => v_split(
            "split-root",
            0.5,
            v_split("split-top", 0.5, leaf("pane-1"), leaf("pane-2")),
            v_split("split-bottom", 0.5, leaf("pane-3"), leaf("pane-4")),
        ),
        LayoutTemplateId::QuadLeft1Right3Rows => h_split(
            "split-root",
            0.5,
            leaf("pane-1"),
            v_split(
                "split-right",
                0.3333,
                leaf("pane-2"),
                v_split("split-right-bottom", 0.5, leaf("pane-3"), leaf("pane-4")),
            ),
        ),
        LayoutTemplateId::QuadLeft3RowsRight1 => h_split(
            "split-root",
            0.5,
            v_split(
                "split-left",
                0.3333,
                leaf("pane-1"),
                v_split("split-left-bottom", 0.5, leaf("pane-2"), leaf("pane-3")),
            ),
            leaf("pane-4"),
        ),
        LayoutTemplateId::QuadTop1Bottom3Cols => v_split(
            "split-root",
            0.5,
            leaf("pane-1"),
            h_split(
                "split-bottom",
                0.3333,
                leaf("pane-2"),
                h_split("split-bottom-right", 0.5, leaf("pane-3"), leaf("pane-4")),
            ),
        ),
        LayoutTemplateId::QuadTop3ColsBottom1 => v_split(
            "split-root",
            0.5,
            h_split(
                "split-top",
                0.3333,
                leaf("pane-1"),
                h_split("split-top-right", 0.5, leaf("pane-2"), leaf("pane-3")),
            ),
            leaf("pane-4"),
        ),
        LayoutTemplateId::QuadCols3LeftSplit => h_split(
            "split-root",
            0.3333,
            v_split("split-left", 0.5, leaf("pane-1"), leaf("pane-4")),
            h_split("split-right", 0.5, leaf("pane-2"), leaf("pane-3")),
        ),
        LayoutTemplateId::QuadCols3MidSplit => h_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            h_split(
                "split-right",
                0.5,
                v_split("split-mid", 0.5, leaf("pane-2"), leaf("pane-4")),
                leaf("pane-3"),
            ),
        ),
        LayoutTemplateId::QuadCols3RightSplit => h_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            h_split(
                "split-right",
                0.5,
                leaf("pane-2"),
                v_split("split-far-right", 0.5, leaf("pane-3"), leaf("pane-4")),
            ),
        ),
        LayoutTemplateId::QuadRows3TopSplit => v_split(
            "split-root",
            0.3333,
            h_split("split-top", 0.5, leaf("pane-1"), leaf("pane-2")),
            v_split("split-bottom", 0.5, leaf("pane-3"), leaf("pane-4")),
        ),
        LayoutTemplateId::QuadRows3MidSplit => v_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            v_split(
                "split-bottom",
                0.5,
                h_split("split-mid", 0.5, leaf("pane-2"), leaf("pane-3")),
                leaf("pane-4"),
            ),
        ),
        LayoutTemplateId::QuadRows3BottomSplit => v_split(
            "split-root",
            0.3333,
            leaf("pane-1"),
            v_split(
                "split-bottom",
                0.5,
                leaf("pane-2"),
                h_split("split-far-bottom", 0.5, leaf("pane-3"), leaf("pane-4")),
            ),
        ),
    }
}

pub fn topology_signature(node: &LayoutNode) -> String {
    match node {
        LayoutNodeDto::Leaf { .. } => "L".to_string(),
        LayoutNodeDto::Split {
            direction,
            first,
            second,
            ..
        } => {
            let d = match direction {
                SplitDirectionDto::Horizontal => 'H',
                SplitDirectionDto::Vertical => 'V',
            };
            format!(
                "{d}({},{})",
                topology_signature(first),
                topology_signature(second)
            )
        }
    }
}

pub fn infer_template_from_layout(root: &LayoutNode) -> LayoutTemplateId {
    let sig = topology_signature(root);
    for id in all_layout_template_ids() {
        if topology_signature(&create_layout_from_template(id)) == sig {
            return id;
        }
    }
    match sig.as_str() {
        "H(H(L,L),L)" => return LayoutTemplateId::TripleColumns,
        "V(V(L,L),L)" => return LayoutTemplateId::TripleRows,
        "H(V(L,L),V(L,L))" => return LayoutTemplateId::Quad2x2,
        "H(L,H(L,H(L,L)))" | "H(H(H(L,L),L),L)" => return LayoutTemplateId::QuadColumns,
        "V(L,V(L,V(L,L)))" | "V(V(V(L,L),L),L)" => return LayoutTemplateId::QuadRows,
        _ => {}
    }
    match root.leaf_count() {
        0 | 1 => LayoutTemplateId::Single,
        2 => LayoutTemplateId::DualHorizontal,
        3 => LayoutTemplateId::TripleColumns,
        _ => LayoutTemplateId::Quad2x2,
    }
}

pub fn match_primary_template(root: &LayoutNode) -> Option<LayoutTemplateId> {
    let inferred = infer_template_from_layout(root);
    PRIMARY_LAYOUT_TEMPLATES
        .iter()
        .copied()
        .find(|&id| id == inferred)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_22_templates_roundtrip_via_topology_inference() {
        let ids = all_layout_template_ids();
        assert_eq!(ids.len(), 22);
        for id in ids {
            let tree = create_layout_from_template(id);
            assert_eq!(infer_template_from_layout(&tree), id);
        }
    }

    #[test]
    fn equivalent_quad_2x2_association_infers_quad_2x2() {
        let alt = h_split(
            "r",
            0.5,
            v_split("l", 0.5, leaf("pane-1"), leaf("pane-3")),
            v_split("ri", 0.5, leaf("pane-2"), leaf("pane-4")),
        );
        assert_eq!(infer_template_from_layout(&alt), LayoutTemplateId::Quad2x2);
        assert_eq!(match_primary_template(&alt), Some(LayoutTemplateId::Quad2x2));
    }
}
