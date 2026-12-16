pub mod geometry;
pub mod slots;
pub mod tab_label;
pub mod templates;
pub mod tree;
pub mod types;

pub use geometry::{compute_pane_rects, find_neighbor_in_direction};
pub use slots::{compute_layout_slots, ComputedLayoutSlots, PaneSlotRect, SplitterSlotRect};
pub use tab_label::{
    extract_leaf_folder_label, resolve_pane_tab_label, resolve_pane_tab_tooltip,
    DEFAULT_TERMINAL_TAB_LABEL,
};
pub use templates::{
    all_layout_template_ids, create_layout_from_template, infer_template_from_layout,
    match_primary_template, topology_signature, LAYOUT_TEMPLATE_GROUPS, PRIMARY_LAYOUT_TEMPLATES,
};
pub use tree::{
    clamp_default_ratio, clamp_ratio, collect_pane_ids, find_fallback_focus_pane_id,
    get_pane_at_index, has_pane, next_unique_pane_id, next_unique_split_id, remove_pane,
    reset_split_ratio, split_pane, update_split_ratio,
};
pub use types::{
    FocusDirection, LayoutNode, LayoutTemplateGroup, LayoutTemplateId, NormalizedRect, PaneId,
    PaneState, PaneTab, TabId, DEFAULT_SPLITTER_THICKNESS_PX, DEFAULT_SPLIT_RATIO,
    MAX_SPLIT_RATIO, MIN_PANE_HEIGHT_PX, MIN_PANE_WIDTH_PX, MIN_SPLIT_RATIO,
};
