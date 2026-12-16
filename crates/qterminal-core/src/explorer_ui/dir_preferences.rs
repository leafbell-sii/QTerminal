use std::collections::BTreeMap;

use crate::explorer::{normalize_win_path_key, path_is_same_or_descendant};

pub const MAX_DIR_PREFERENCES: usize = 500;

pub trait HasUpdatedAtMs {
    fn updated_at_ms(&self) -> u64;
}

impl HasUpdatedAtMs for qterminal_protocol::DirSortPreference {
    fn updated_at_ms(&self) -> u64 {
        self.updated_at_ms
    }
}

impl HasUpdatedAtMs for qterminal_protocol::DirViewModePreference {
    fn updated_at_ms(&self) -> u64 {
        self.updated_at_ms
    }
}

pub fn set_dir_preference<T: Clone + HasUpdatedAtMs>(
    map: &BTreeMap<String, T>,
    dir_path: &str,
    value: T,
    max_entries: usize,
) -> BTreeMap<String, T> {
    let key = normalize_win_path_key(dir_path);
    if key.is_empty() {
        return map.clone();
    }
    let mut next = map.clone();
    next.insert(key, value);
    if next.len() > max_entries {
        let mut pairs: Vec<(String, u64)> = next
            .iter()
            .map(|(k, v)| (k.clone(), v.updated_at_ms()))
            .collect();
        pairs.sort_by_key(|(_, ts)| *ts);
        let to_remove = next.len() - max_entries;
        for (k, _) in pairs.into_iter().take(to_remove) {
            next.remove(&k);
        }
    }
    next
}

pub fn prune_dir_preferences_on_delete<T: Clone>(
    map: &BTreeMap<String, T>,
    deleted_paths: &[String],
) -> BTreeMap<String, T> {
    let targets: Vec<String> = deleted_paths
        .iter()
        .map(|p| normalize_win_path_key(p))
        .filter(|p| !p.is_empty())
        .collect();
    if targets.is_empty() {
        return map.clone();
    }
    map.iter()
        .filter(|(k, _)| !targets.iter().any(|t| path_is_same_or_descendant(k, t)))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

pub fn remap_dir_preferences_on_rename<T: Clone>(
    map: &BTreeMap<String, T>,
    old_path: &str,
    new_path: &str,
) -> BTreeMap<String, T> {
    let old_key = normalize_win_path_key(old_path);
    let new_key = normalize_win_path_key(new_path);
    if old_key.is_empty() || new_key.is_empty() || old_key == new_key {
        return map.clone();
    }
    let mut next = BTreeMap::new();
    for (k, v) in map {
        if path_is_same_or_descendant(k, &old_key) {
            let suffix = &k[old_key.len()..];
            next.insert(format!("{new_key}{suffix}"), v.clone());
        } else {
            next.insert(k.clone(), v.clone());
        }
    }
    next
}

#[cfg(test)]
mod tests {
    use qterminal_protocol::{DirViewModePreference, ExplorerViewMode};

    use super::*;

    #[test]
    fn lru_eviction_and_delete_pruning() {
        let mut map = BTreeMap::new();
        map = set_dir_preference(
            &map,
            r"C:\A",
            DirViewModePreference {
                mode: ExplorerViewMode::LargeIcons,
                updated_at_ms: 10,
            },
            2,
        );
        map = set_dir_preference(
            &map,
            r"C:\B",
            DirViewModePreference {
                mode: ExplorerViewMode::MediumIcons,
                updated_at_ms: 20,
            },
            2,
        );
        map = set_dir_preference(
            &map,
            r"C:\C",
            DirViewModePreference {
                mode: ExplorerViewMode::Details,
                updated_at_ms: 30,
            },
            2,
        );
        assert_eq!(map.len(), 2);
        assert!(!map.contains_key("c:\\a"));

        let renamed = remap_dir_preferences_on_rename(&map, r"C:\B", r"C:\B_Renamed");
        assert!(renamed.contains_key("c:\\b_renamed"));

        let pruned = prune_dir_preferences_on_delete(&renamed, &[r"C:\B_Renamed".to_string()]);
        assert_eq!(pruned.len(), 1);
    }
}
