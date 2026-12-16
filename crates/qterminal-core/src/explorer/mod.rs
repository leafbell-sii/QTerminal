pub mod file_color;
pub mod git_status;
pub mod natural_sort;
pub mod validation;

pub use file_color::{default_file_color_config, FileColorMatcher, MatchedFileColor};
pub use git_status::parse_git_status_porcelain_v1_z;
pub use natural_sort::{natural_cmp, sort_entries, SortField, SortOrder};
pub use validation::{
    generate_conflict_free_name, normalize_win_path_key, path_is_same_or_descendant,
    validate_windows_filename,
};
