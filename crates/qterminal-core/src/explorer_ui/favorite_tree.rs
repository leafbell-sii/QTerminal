use qterminal_protocol::FavoriteNode;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderOption {
    pub id: String,
    pub name: String,
    pub depth: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundBookmark {
    pub id: String,
    pub label: String,
    pub path: String,
    pub parent_folder_id: Option<String>,
}

pub fn normalize_favorite_path(raw_path: &str) -> String {
    let trimmed = raw_path.trim().replace('/', "\\");
    if trimmed.is_empty() {
        return String::new();
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && trimmed[2..].chars().all(|c| c == '\\')
    {
        return format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
    }
    trimmed.trim_end_matches('\\').to_string()
}

pub fn favorite_path_key(raw_path: &str) -> String {
    normalize_favorite_path(raw_path).to_lowercase()
}

pub fn derive_favorite_label(raw_path: &str) -> String {
    let normalized = normalize_favorite_path(raw_path);
    if normalized.is_empty() {
        return "Folder".to_string();
    }
    let bytes = normalized.as_bytes();
    if bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
        return normalized[..2].to_string();
    }
    normalized
        .rsplit('\\')
        .find(|part| !part.is_empty())
        .unwrap_or(&normalized)
        .to_string()
}

pub fn find_bookmark_by_path(
    nodes: &[FavoriteNode],
    target_path: &str,
    parent_folder_id: Option<&str>,
) -> Option<FoundBookmark> {
    let target_key = favorite_path_key(target_path);
    if target_key.is_empty() {
        return None;
    }
    for node in nodes {
        match node {
            FavoriteNode::Bookmark { id, label, path } => {
                if favorite_path_key(path) == target_key {
                    return Some(FoundBookmark {
                        id: id.clone(),
                        label: label.clone(),
                        path: path.clone(),
                        parent_folder_id: parent_folder_id.map(str::to_string),
                    });
                }
            }
            FavoriteNode::Folder { id, children, .. } => {
                if let Some(found) = find_bookmark_by_path(children, target_path, Some(id)) {
                    return Some(found);
                }
            }
        }
    }
    None
}

pub fn is_path_favorited(nodes: &[FavoriteNode], target_path: &str) -> bool {
    find_bookmark_by_path(nodes, target_path, None).is_some()
}

pub fn contains_node_id(nodes: &[FavoriteNode], node_id: &str) -> bool {
    for node in nodes {
        match node {
            FavoriteNode::Bookmark { id, .. } => {
                if id == node_id {
                    return true;
                }
            }
            FavoriteNode::Folder { id, children, .. } => {
                if id == node_id || contains_node_id(children, node_id) {
                    return true;
                }
            }
        }
    }
    false
}

pub fn is_descendant_folder(
    nodes: &[FavoriteNode],
    ancestor_folder_id: &str,
    candidate_id: &str,
) -> bool {
    if ancestor_folder_id == candidate_id {
        return true;
    }
    for node in nodes {
        if let FavoriteNode::Folder { id, children, .. } = node {
            if id == ancestor_folder_id {
                return contains_node_id(children, candidate_id);
            }
            if is_descendant_folder(children, ancestor_folder_id, candidate_id) {
                return true;
            }
        }
    }
    false
}

pub fn collect_folder_options(nodes: &[FavoriteNode], depth: usize) -> Vec<FolderOption> {
    let mut out = Vec::new();
    for node in nodes {
        if let FavoriteNode::Folder { id, name, children } = node {
            out.push(FolderOption {
                id: id.clone(),
                name: name.clone(),
                depth,
            });
            out.extend(collect_folder_options(children, depth + 1));
        }
    }
    out
}

pub fn filter_favorite_tree(nodes: &[FavoriteNode], raw_query: &str) -> Vec<FavoriteNode> {
    let query = raw_query.trim().to_lowercase();
    if query.is_empty() {
        return nodes.to_vec();
    }
    let mut filtered = Vec::new();
    for node in nodes {
        match node {
            FavoriteNode::Bookmark { label, path, .. } => {
                if label.to_lowercase().contains(&query) || path.to_lowercase().contains(&query) {
                    filtered.push(node.clone());
                }
            }
            FavoriteNode::Folder { id, name, children } => {
                let folder_matches = name.to_lowercase().contains(&query);
                let matching_children = if folder_matches {
                    children.clone()
                } else {
                    filter_favorite_tree(children, &query)
                };
                if folder_matches || !matching_children.is_empty() {
                    filtered.push(FavoriteNode::Folder {
                        id: id.clone(),
                        name: name.clone(),
                        children: matching_children,
                    });
                }
            }
        }
    }
    filtered
}

pub fn insert_favorite_node(
    nodes: &[FavoriteNode],
    parent_folder_id: Option<&str>,
    node_to_insert: FavoriteNode,
) -> Vec<FavoriteNode> {
    match parent_folder_id {
        None => {
            let mut next = nodes.to_vec();
            next.push(node_to_insert);
            next
        }
        Some(target_parent) => nodes
            .iter()
            .map(|node| match node {
                FavoriteNode::Folder { id, name, children } if id == target_parent => {
                    let mut next_children = children.clone();
                    next_children.push(node_to_insert.clone());
                    FavoriteNode::Folder {
                        id: id.clone(),
                        name: name.clone(),
                        children: next_children,
                    }
                }
                FavoriteNode::Folder { id, name, children } => FavoriteNode::Folder {
                    id: id.clone(),
                    name: name.clone(),
                    children: insert_favorite_node(children, Some(target_parent), node_to_insert.clone()),
                },
                other => other.clone(),
            })
            .collect(),
    }
}

pub fn remove_favorite_node(
    nodes: &[FavoriteNode],
    node_id: &str,
) -> (Vec<FavoriteNode>, Option<FavoriteNode>) {
    let mut removed = None;
    let mut next = Vec::with_capacity(nodes.len());
    for node in nodes {
        let id = match node {
            FavoriteNode::Folder { id, .. } | FavoriteNode::Bookmark { id, .. } => id.as_str(),
        };
        if id == node_id {
            removed = Some(node.clone());
            continue;
        }
        if let FavoriteNode::Folder { id, name, children } = node {
            let (next_children, child_removed) = remove_favorite_node(children, node_id);
            if child_removed.is_some() {
                removed = child_removed;
            }
            next.push(FavoriteNode::Folder {
                id: id.clone(),
                name: name.clone(),
                children: next_children,
            });
        } else {
            next.push(node.clone());
        }
    }
    (next, removed)
}

pub fn move_favorite_node(
    nodes: &[FavoriteNode],
    node_id: &str,
    target_parent_folder_id: Option<&str>,
) -> Vec<FavoriteNode> {
    if let Some(target_id) = target_parent_folder_id {
        if is_descendant_folder(nodes, node_id, target_id) {
            return nodes.to_vec();
        }
    }
    let (without, Some(extracted)) = remove_favorite_node(nodes, node_id) else {
        return nodes.to_vec();
    };
    insert_favorite_node(&without, target_parent_folder_id, extracted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn favorite_tree_crud_filter_and_cycle_guard() {
        let tree = vec![FavoriteNode::Folder {
            id: "fld-1".to_string(),
            name: "Work".to_string(),
            children: vec![FavoriteNode::Bookmark {
                id: "fav-1".to_string(),
                label: "QTerminal".to_string(),
                path: r"C:\Work\QTerminal\".to_string(),
            }],
        }];
        assert!(is_path_favorited(&tree, r"c:/work/qterminal"));
        assert_eq!(filter_favorite_tree(&tree, "qterm").len(), 1);
        assert_eq!(filter_favorite_tree(&tree, "zzz").len(), 0);

        // Moving folder into itself is a no-op
        let guarded = move_favorite_node(&tree, "fld-1", Some("fld-1"));
        assert_eq!(guarded, tree);

        // Moving bookmark to root works
        let moved = move_favorite_node(&tree, "fav-1", None);
        assert_eq!(moved.len(), 2);
    }
}
