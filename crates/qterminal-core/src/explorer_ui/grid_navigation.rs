#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GridNavKey {
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowDown,
    Home,
    End,
    PageUp,
    PageDown,
}

pub fn compute_grid_columns(
    viewport_width: f64,
    tile_min_width: f64,
    gap_px: f64,
    horizontal_padding_px: f64,
) -> usize {
    let usable = (viewport_width - horizontal_padding_px).max(0.0);
    if usable <= 0.0 || tile_min_width <= 0.0 {
        return 1;
    }
    (((usable + gap_px) / (tile_min_width + gap_px)).floor() as usize).max(1)
}

pub fn move_grid_index(
    current_index: Option<usize>,
    key: GridNavKey,
    total_items: usize,
    columns: usize,
    page_rows: usize,
) -> Option<usize> {
    if total_items == 0 {
        return None;
    }
    let cols = columns.max(1);
    let last = total_items - 1;
    let cur = current_index.map_or(0, |i| i.min(last));

    let next = match key {
        GridNavKey::Home => 0,
        GridNavKey::End => last,
        GridNavKey::ArrowRight => {
            if current_index.is_none() {
                0
            } else {
                (cur + 1).min(last)
            }
        }
        GridNavKey::ArrowLeft => {
            if current_index.is_none() {
                0
            } else {
                cur.saturating_sub(1)
            }
        }
        GridNavKey::ArrowDown => {
            if current_index.is_none() {
                0
            } else {
                (cur + cols).min(last)
            }
        }
        GridNavKey::ArrowUp => {
            if current_index.is_none() {
                0
            } else {
                cur.saturating_sub(cols)
            }
        }
        GridNavKey::PageDown => (cur + cols * page_rows.max(1)).min(last),
        GridNavKey::PageUp => cur.saturating_sub(cols * page_rows.max(1)),
    };
    Some(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grid_columns_and_navigation() {
        assert_eq!(compute_grid_columns(400.0, 96.0, 8.0, 16.0), 3);
        assert_eq!(move_grid_index(Some(1), GridNavKey::ArrowDown, 10, 3, 4), Some(4));
        assert_eq!(move_grid_index(Some(4), GridNavKey::ArrowUp, 10, 3, 4), Some(1));
        assert_eq!(move_grid_index(None, GridNavKey::ArrowRight, 5, 3, 4), Some(0));
        assert_eq!(move_grid_index(Some(0), GridNavKey::End, 0, 3, 4), None);
    }
}
