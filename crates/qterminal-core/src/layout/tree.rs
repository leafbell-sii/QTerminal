use std::collections::HashSet;

use qterminal_protocol::{LayoutNodeDto, SplitDirectionDto};

use super::types::{
    LayoutNode, PaneId, DEFAULT_SPLIT_RATIO, MAX_SPLIT_RATIO, MIN_SPLIT_RATIO,
};

pub fn clamp_ratio(ratio: f64, min: f64, max: f64) -> f64 {
    if !ratio.is_finite() {
        return DEFAULT_SPLIT_RATIO;
    }
    let safe_min = min.clamp(MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
    let safe_max = max.clamp(safe_min, MAX_SPLIT_RATIO);
    ratio.clamp(safe_min, safe_max)
}

pub fn clamp_default_ratio(ratio: f64) -> f64 {
    clamp_ratio(ratio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO)
}

pub fn collect_pane_ids(node: &LayoutNode) -> Vec<PaneId> {
    let mut out = Vec::new();
    collect_pane_ids_inner(node, &mut out);
    out
}

fn collect_pane_ids_inner(node: &LayoutNode, out: &mut Vec<PaneId>) {
    match node {
        LayoutNodeDto::Leaf { pane_id } => out.push(pane_id.clone()),
        LayoutNodeDto::Split { first, second, .. } => {
            collect_pane_ids_inner(first, out);
            collect_pane_ids_inner(second, out);
        }
    }
}

pub fn has_pane(node: &LayoutNode, pane_id: &str) -> bool {
    match node {
        LayoutNodeDto::Leaf { pane_id: id } => id == pane_id,
        LayoutNodeDto::Split { first, second, .. } => {
            has_pane(first, pane_id) || has_pane(second, pane_id)
        }
    }
}

/// Returns the pane ID at a 1-based pre-order index (`1..=N`), or `None` if out of bounds.
pub fn get_pane_at_index(node: &LayoutNode, one_based_index: usize) -> Option<PaneId> {
    if one_based_index == 0 {
        return None;
    }
    let ids = collect_pane_ids(node);
    ids.get(one_based_index - 1).cloned()
}

pub fn update_split_ratio(node: &LayoutNode, split_id: &str, ratio: f64) -> LayoutNode {
    match node {
        LayoutNodeDto::Leaf { .. } => node.clone(),
        LayoutNodeDto::Split {
            id,
            direction,
            ratio: current,
            first,
            second,
        } => {
            if id == split_id {
                return LayoutNodeDto::Split {
                    id: id.clone(),
                    direction: *direction,
                    ratio: clamp_default_ratio(ratio),
                    first: first.clone(),
                    second: second.clone(),
                };
            }
            LayoutNodeDto::Split {
                id: id.clone(),
                direction: *direction,
                ratio: *current,
                first: Box::new(update_split_ratio(first, split_id, ratio)),
                second: Box::new(update_split_ratio(second, split_id, ratio)),
            }
        }
    }
}

pub fn reset_split_ratio(node: &LayoutNode, split_id: &str) -> LayoutNode {
    update_split_ratio(node, split_id, DEFAULT_SPLIT_RATIO)
}

pub fn split_pane(
    node: &LayoutNode,
    target_pane_id: &str,
    new_pane_id: &str,
    direction: SplitDirectionDto,
    split_id: &str,
    ratio: f64,
) -> LayoutNode {
    match node {
        LayoutNodeDto::Leaf { pane_id } => {
            if pane_id != target_pane_id {
                return node.clone();
            }
            LayoutNodeDto::Split {
                id: split_id.to_string(),
                direction,
                ratio: clamp_default_ratio(ratio),
                first: Box::new(node.clone()),
                second: Box::new(LayoutNodeDto::Leaf {
                    pane_id: new_pane_id.to_string(),
                }),
            }
        }
        LayoutNodeDto::Split {
            id,
            direction: dir,
            ratio: r,
            first,
            second,
        } => LayoutNodeDto::Split {
            id: id.clone(),
            direction: *dir,
            ratio: *r,
            first: Box::new(split_pane(
                first,
                target_pane_id,
                new_pane_id,
                direction,
                split_id,
                ratio,
            )),
            second: Box::new(split_pane(
                second,
                target_pane_id,
                new_pane_id,
                direction,
                split_id,
                ratio,
            )),
        },
    }
}

pub fn remove_pane(node: &LayoutNode, target_pane_id: &str) -> Option<LayoutNode> {
    match node {
        LayoutNodeDto::Leaf { pane_id } => {
            if pane_id == target_pane_id {
                None
            } else {
                Some(node.clone())
            }
        }
        LayoutNodeDto::Split {
            id,
            direction,
            ratio,
            first,
            second,
        } => {
            if matches!(first.as_ref(), LayoutNodeDto::Leaf { pane_id } if pane_id == target_pane_id)
            {
                return Some(second.as_ref().clone());
            }
            if matches!(second.as_ref(), LayoutNodeDto::Leaf { pane_id } if pane_id == target_pane_id)
            {
                return Some(first.as_ref().clone());
            }
            let next_first = match remove_pane(first, target_pane_id) {
                Some(n) => n,
                None => return Some(second.as_ref().clone()),
            };
            let next_second = match remove_pane(second, target_pane_id) {
                Some(n) => n,
                None => return Some(next_first),
            };
            Some(LayoutNodeDto::Split {
                id: id.clone(),
                direction: *direction,
                ratio: *ratio,
                first: Box::new(next_first),
                second: Box::new(next_second),
            })
        }
    }
}

pub fn next_unique_pane_id<'a>(existing_ids: impl IntoIterator<Item = &'a str>) -> PaneId {
    let used: HashSet<&str> = existing_ids.into_iter().collect();
    let mut idx = 1usize;
    loop {
        let candidate = format!("pane-{idx}");
        if !used.contains(candidate.as_str()) {
            return candidate;
        }
        idx += 1;
    }
}

fn collect_split_ids(node: &LayoutNode, out: &mut HashSet<String>) {
    if let LayoutNodeDto::Split {
        id, first, second, ..
    } = node
    {
        out.insert(id.clone());
        collect_split_ids(first, out);
        collect_split_ids(second, out);
    }
}

pub fn next_unique_split_id(root: &LayoutNode) -> String {
    let mut used = HashSet::new();
    collect_split_ids(root, &mut used);
    let mut idx = 1usize;
    loop {
        let candidate = format!("split-{idx}");
        if !used.contains(&candidate) {
            return candidate;
        }
        idx += 1;
    }
}

fn find_sibling_first_pane(node: &LayoutNode, target_pane_id: &str) -> Option<PaneId> {
    match node {
        LayoutNodeDto::Leaf { .. } => None,
        LayoutNodeDto::Split { first, second, .. } => {
            if matches!(first.as_ref(), LayoutNodeDto::Leaf { pane_id } if pane_id == target_pane_id)
            {
                return collect_pane_ids(second).into_iter().next();
            }
            if matches!(second.as_ref(), LayoutNodeDto::Leaf { pane_id } if pane_id == target_pane_id)
            {
                return collect_pane_ids(first).into_iter().next();
            }
            find_sibling_first_pane(first, target_pane_id)
                .or_else(|| find_sibling_first_pane(second, target_pane_id))
        }
    }
}

pub fn find_fallback_focus_pane_id(root: &LayoutNode, removing_pane_id: &str) -> Option<PaneId> {
    if let Some(sibling) = find_sibling_first_pane(root, removing_pane_id) {
        return Some(sibling);
    }
    collect_pane_ids(root)
        .into_iter()
        .find(|id| id != removing_pane_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_and_remove_pane_preserve_sibling_and_ids() {
        let root = LayoutNodeDto::Leaf {
            pane_id: "pane-1".to_string(),
        };
        let split = split_pane(
            &root,
            "pane-1",
            "pane-2",
            SplitDirectionDto::Horizontal,
            "split-1",
            0.6,
        );
        assert_eq!(collect_pane_ids(&split), vec!["pane-1", "pane-2"]);
        assert_eq!(get_pane_at_index(&split, 2), Some("pane-2".to_string()));
        assert_eq!(get_pane_at_index(&split, 0), None);
        assert_eq!(next_unique_split_id(&split), "split-2");

        let fallback = find_fallback_focus_pane_id(&split, "pane-1");
        assert_eq!(fallback, Some("pane-2".to_string()));

        let remaining = remove_pane(&split, "pane-1").unwrap();
        assert_eq!(collect_pane_ids(&remaining), vec!["pane-2"]);
    }

    #[test]
    fn clamp_ratio_handles_non_finite_and_bounds() {
        assert_eq!(clamp_default_ratio(f64::NAN), DEFAULT_SPLIT_RATIO);
        assert_eq!(clamp_default_ratio(0.01), MIN_SPLIT_RATIO);
        assert_eq!(clamp_default_ratio(0.99), MAX_SPLIT_RATIO);
    }
}
