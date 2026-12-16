use std::collections::BTreeMap;

use crate::explorer::normalize_win_path_key;

pub fn normalize_pinned_dir_key(dir_path: &str) -> String {
    normalize_win_path_key(dir_path)
}

pub fn normalize_pinned_item_name(name: &str) -> String {
    name.trim().to_lowercase()
}

pub fn is_item_pinned(
    pinned_by_dir: &BTreeMap<String, Vec<String>>,
    dir_path: &str,
    item_name: &str,
) -> bool {
    let dir_key = normalize_pinned_dir_key(dir_path);
    let name_key = normalize_pinned_item_name(item_name);
    pinned_by_dir
        .get(&dir_key)
        .is_some_and(|list| list.iter().any(|n| n == &name_key))
}

pub fn toggle_pinned_item(
    pinned_by_dir: &BTreeMap<String, Vec<String>>,
    dir_path: &str,
    item_name: &str,
) -> BTreeMap<String, Vec<String>> {
    let dir_key = normalize_pinned_dir_key(dir_path);
    let name_key = normalize_pinned_item_name(item_name);
    if dir_key.is_empty() || name_key.is_empty() {
        return pinned_by_dir.clone();
    }
    let mut next = pinned_by_dir.clone();
    let entry = next.entry(dir_key.clone()).or_default();
    if let Some(pos) = entry.iter().position(|n| n == &name_key) {
        entry.remove(pos);
        if entry.is_empty() {
            next.remove(&dir_key);
        }
    } else {
        entry.push(name_key);
    }
    next
}

pub fn rename_pinned_item(
    pinned_by_dir: &BTreeMap<String, Vec<String>>,
    dir_path: &str,
    old_name: &str,
    new_name: &str,
) -> BTreeMap<String, Vec<String>> {
    let dir_key = normalize_pinned_dir_key(dir_path);
    let old_key = normalize_pinned_item_name(old_name);
    let new_key = normalize_pinned_item_name(new_name);
    let mut next = pinned_by_dir.clone();
    if let Some(list) = next.get_mut(&dir_key) {
        if let Some(pos) = list.iter().position(|n| n == &old_key) {
            list[pos] = new_key;
        }
    }
    next
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toggle_and_rename_pinned_item() {
        let map = BTreeMap::new();
        let map = toggle_pinned_item(&map, r"C:\Work\", "README.md");
        assert!(is_item_pinned(&map, r"c:/work", "readme.md"));

        let map = rename_pinned_item(&map, r"C:\Work", "README.md", "GUIDE.md");
        assert!(is_item_pinned(&map, r"C:\Work", "guide.md"));
        assert!(!is_item_pinned(&map, r"C:\Work", "readme.md"));

        let map = toggle_pinned_item(&map, r"C:\Work", "GUIDE.md");
        assert!(map.is_empty());
    }
}
