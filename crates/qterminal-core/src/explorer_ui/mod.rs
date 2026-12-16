pub mod compact_format;
pub mod dir_preferences;
pub mod drop_action;
pub mod favorite_tree;
pub mod grid_navigation;
pub mod markdown;
pub mod pinned_items;
pub mod text_search;

pub use compact_format::{
    resolve_file_table_density, FileTableDensity, FILE_TABLE_COMPACT_MIN_PX,
    FILE_TABLE_WIDE_MIN_PX,
};
pub use dir_preferences::{
    prune_dir_preferences_on_delete, remap_dir_preferences_on_rename, set_dir_preference,
    HasUpdatedAtMs, MAX_DIR_PREFERENCES,
};
pub use drop_action::{
    extract_drive_letter, get_parent_dir_path, is_valid_explorer_drop_target,
    resolve_drag_target_outcome, resolve_explorer_drop_operation, DragTargetOutcome, DropModifiers,
    DropOperation,
};
pub use favorite_tree::{
    collect_folder_options, contains_node_id, derive_favorite_label, favorite_path_key,
    filter_favorite_tree, find_bookmark_by_path, insert_favorite_node, is_descendant_folder,
    is_path_favorited, move_favorite_node, normalize_favorite_path, remove_favorite_node,
    FolderOption, FoundBookmark,
};
pub use grid_navigation::{compute_grid_columns, move_grid_index, GridNavKey};
pub use markdown::{parse_markdown_blocks, MarkdownBlock};
pub use pinned_items::{
    is_item_pinned, normalize_pinned_dir_key, normalize_pinned_item_name, rename_pinned_item,
    toggle_pinned_item,
};
pub use text_search::{
    find_text_matches, step_match_index, TextMatch, TextSearchResult, MAX_SEARCH_MATCHES,
};
