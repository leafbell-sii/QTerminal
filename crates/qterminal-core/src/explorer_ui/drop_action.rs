use qterminal_protocol::PaneViewModeDto;

use crate::explorer::normalize_win_path_key;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DropOperation {
    Copy,
    Move,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DragTargetOutcome {
    Move,
    Copy,
    InsertPath,
    Invalid,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DropModifiers {
    pub ctrl_key: bool,
    pub shift_key: bool,
}

pub fn get_parent_dir_path(win_path: &str) -> String {
    let normalized = win_path.trim().replace('/', "\\");
    let trimmed = normalized.trim_end_matches('\\');
    if trimmed.is_empty() {
        return String::new();
    }
    let bytes = trimmed.as_bytes();
    let idx = trimmed.rfind('\\');
    if let Some(pos) = idx {
        if pos <= 2 && bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return format!("{}\\", &trimmed[..2]);
        }
        return trimmed[..pos].to_string();
    }
    trimmed.to_string()
}

pub fn extract_drive_letter(win_path: &str) -> Option<char> {
    let bytes = win_path.trim().as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        Some((bytes[0] as char).to_ascii_uppercase())
    } else {
        None
    }
}

pub fn resolve_explorer_drop_operation(
    source_paths: &[String],
    dest_dir: &str,
    modifiers: DropModifiers,
) -> DropOperation {
    if modifiers.ctrl_key {
        return DropOperation::Copy;
    }
    if modifiers.shift_key {
        return DropOperation::Move;
    }
    let Some(dest_drive) = extract_drive_letter(dest_dir) else {
        return DropOperation::Copy;
    };
    if source_paths.is_empty() {
        return DropOperation::Copy;
    }
    if source_paths
        .iter()
        .all(|src| extract_drive_letter(src) == Some(dest_drive))
    {
        DropOperation::Move
    } else {
        DropOperation::Copy
    }
}

pub fn is_valid_explorer_drop_target(
    source_paths: &[String],
    dest_dir: &str,
    operation: DropOperation,
) -> bool {
    if source_paths.is_empty() {
        return false;
    }
    let dest_key = normalize_win_path_key(dest_dir);
    if dest_key.is_empty() {
        return false;
    }
    for src in source_paths {
        let src_key = normalize_win_path_key(src);
        if src_key.is_empty() {
            continue;
        }
        if src_key == dest_key {
            return false;
        }
        let prefix = if src_key.ends_with('\\') {
            src_key.clone()
        } else {
            format!("{src_key}\\")
        };
        if dest_key.starts_with(&prefix) {
            return false;
        }
        if operation == DropOperation::Move
            && normalize_win_path_key(&get_parent_dir_path(src)) == dest_key
        {
            return false;
        }
    }
    true
}

pub fn resolve_drag_target_outcome(
    source_paths: &[String],
    target_view: Option<PaneViewModeDto>,
    dest_dir: Option<&str>,
    modifiers: DropModifiers,
) -> DragTargetOutcome {
    if source_paths.is_empty() {
        return DragTargetOutcome::Invalid;
    }
    match target_view {
        None => DragTargetOutcome::Invalid,
        Some(PaneViewModeDto::Terminal) => DragTargetOutcome::InsertPath,
        Some(PaneViewModeDto::Explorer) => {
            let Some(dest) = dest_dir else {
                return DragTargetOutcome::Invalid;
            };
            let op = resolve_explorer_drop_operation(source_paths, dest, modifiers);
            if !is_valid_explorer_drop_target(source_paths, dest, op) {
                return DragTargetOutcome::Invalid;
            }
            match op {
                DropOperation::Move => DragTargetOutcome::Move,
                DropOperation::Copy => DragTargetOutcome::Copy,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_drive_moves_cross_drive_copies_and_guards_descendant() {
        let src = vec![r"C:\A\file.txt".to_string()];
        assert_eq!(
            resolve_drag_target_outcome(
                &src,
                Some(PaneViewModeDto::Explorer),
                Some(r"C:\B"),
                DropModifiers::default()
            ),
            DragTargetOutcome::Move
        );
        assert_eq!(
            resolve_drag_target_outcome(
                &src,
                Some(PaneViewModeDto::Explorer),
                Some(r"D:\B"),
                DropModifiers::default()
            ),
            DragTargetOutcome::Copy
        );
        assert_eq!(
            resolve_drag_target_outcome(
                &[r"C:\A".to_string()],
                Some(PaneViewModeDto::Explorer),
                Some(r"C:\A\Sub"),
                DropModifiers::default()
            ),
            DragTargetOutcome::Invalid
        );
        assert_eq!(
            resolve_drag_target_outcome(
                &src,
                Some(PaneViewModeDto::Terminal),
                None,
                DropModifiers::default()
            ),
            DragTargetOutcome::InsertPath
        );
    }
}
