use qterminal_protocol::WindowStateFile;

/// Physical pixel work area of an attached display monitor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MonitorWorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    /// DPI scale factor multiplied by 1000 (e.g. 1000 = 100%, 1250 = 125%).
    pub scale_factor_x1000: u32,
}

/// Final physical pixel placement to apply to the main window before showing it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResolvedWindowPlacement {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
    pub scale_factor_x1000: u32,
}

const MINIMIZED_COORD_THRESHOLD: i32 = -30_000;
const DWM_FRAME_OVERHANG_PX: i32 = 8;
const TITLEBAR_GRAB_HEIGHT_PX: i32 = 40;
const MIN_VISIBLE_TITLEBAR_WIDTH_PX: i32 = 120;
const MIN_VISIBLE_TITLEBAR_HEIGHT_PX: i32 = 24;

/// Rejects zero-sized or Windows iconic/minimized (`-32000, -32000`) coordinates.
pub fn is_valid_normal_bounds(x: i32, y: i32, width: u32, height: u32) -> bool {
    width > 0
        && height > 0
        && x > MINIMIZED_COORD_THRESHOLD
        && y > MINIMIZED_COORD_THRESHOLD
}

fn scale_logical(logical: u32, scale_factor_x1000: u32) -> u32 {
    let scale = scale_factor_x1000.max(500);
    ((u64::from(logical) * u64::from(scale) + 500) / 1000) as u32
}

fn rect_overlap_1d(a_start: i64, a_end: i64, b_start: i64, b_end: i64) -> i64 {
    (a_end.min(b_end) - a_start.max(b_start)).max(0)
}

fn titlebar_visible_on_monitor(
    x: i32,
    y: i32,
    width: u32,
    monitor: &MonitorWorkArea,
) -> Option<i64> {
    let mon_x = i64::from(monitor.x);
    let mon_y = i64::from(monitor.y);
    let mon_right = mon_x + i64::from(monitor.width);
    let mon_bottom = mon_y + i64::from(monitor.height);

    // Top of the window must not be stuck above the monitor's top edge beyond DWM overhang.
    if i64::from(y) < mon_y - i64::from(DWM_FRAME_OVERHANG_PX) {
        return None;
    }

    let win_x = i64::from(x);
    let win_right = win_x + i64::from(width);
    let win_y = i64::from(y).max(mon_y);
    let title_bottom = win_y + i64::from(TITLEBAR_GRAB_HEIGHT_PX);

    let overlap_w = rect_overlap_1d(win_x, win_right, mon_x, mon_right);
    let overlap_h = rect_overlap_1d(win_y, title_bottom, mon_y, mon_bottom);

    let min_w = i64::from(MIN_VISIBLE_TITLEBAR_WIDTH_PX).min(i64::from(width));
    if overlap_w >= min_w && overlap_h >= i64::from(MIN_VISIBLE_TITLEBAR_HEIGHT_PX) {
        Some(overlap_w * overlap_h)
    } else {
        None
    }
}

fn center_on_monitor(
    monitor: &MonitorWorkArea,
    desired_w: u32,
    desired_h: u32,
    min_logical: (u32, u32),
    maximized: bool,
) -> ResolvedWindowPlacement {
    let min_w = scale_logical(min_logical.0, monitor.scale_factor_x1000).min(monitor.width);
    let min_h = scale_logical(min_logical.1, monitor.scale_factor_x1000).min(monitor.height);
    let width = desired_w.clamp(min_w, monitor.width.max(min_w));
    let height = desired_h.clamp(min_h, monitor.height.max(min_h));
    let x = monitor.x + ((monitor.width.saturating_sub(width)) / 2) as i32;
    let y = monitor.y + ((monitor.height.saturating_sub(height)) / 2) as i32;
    ResolvedWindowPlacement {
        x,
        y,
        width,
        height,
        maximized,
        scale_factor_x1000: monitor.scale_factor_x1000.max(500),
    }
}

/// Resolves persisted window bounds against currently attached monitors.
/// Ensures the window is never placed off-screen, below minimum size, or at minimized coordinates.
pub fn resolve_window_placement(
    saved: Option<&WindowStateFile>,
    monitors: &[MonitorWorkArea],
    primary_idx: usize,
    min_logical: (u32, u32),
    default_logical: (u32, u32),
) -> ResolvedWindowPlacement {
    let primary = monitors
        .get(primary_idx)
        .or_else(|| monitors.first())
        .copied()
        .unwrap_or(MonitorWorkArea {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            scale_factor_x1000: 1000,
        });

    let Some(saved) = saved else {
        let def_w = scale_logical(default_logical.0, primary.scale_factor_x1000);
        let def_h = scale_logical(default_logical.1, primary.scale_factor_x1000);
        return center_on_monitor(&primary, def_w, def_h, min_logical, false);
    };

    if !is_valid_normal_bounds(saved.x, saved.y, saved.width, saved.height) {
        let def_w = scale_logical(default_logical.0, primary.scale_factor_x1000);
        let def_h = scale_logical(default_logical.1, primary.scale_factor_x1000);
        return center_on_monitor(&primary, def_w, def_h, min_logical, saved.maximized);
    }

    // Find the monitor with the largest visible titlebar intersection.
    let best_monitor = monitors
        .iter()
        .filter_map(|m| {
            titlebar_visible_on_monitor(saved.x, saved.y, saved.width, m).map(|area| (area, m))
        })
        .max_by_key(|(area, _)| *area)
        .map(|(_, m)| *m);

    let Some(target) = best_monitor else {
        // Saved monitor was disconnected or resolution shrunk: keep saved size (clamped) on primary.
        return center_on_monitor(
            &primary,
            saved.width,
            saved.height,
            min_logical,
            saved.maximized,
        );
    };

    let min_w = scale_logical(min_logical.0, target.scale_factor_x1000).min(target.width);
    let min_h = scale_logical(min_logical.1, target.scale_factor_x1000).min(target.height);
    let width = saved.width.clamp(min_w, target.width.max(min_w));
    let height = saved.height.clamp(min_h, target.height.max(min_h));

    // Preserve exact position when visible, only preventing bottom overflow if top was clamped.
    let min_y = target.y - DWM_FRAME_OVERHANG_PX;
    let max_y = target.y + target.height.saturating_sub(TITLEBAR_GRAB_HEIGHT_PX as u32) as i32;
    let y = saved.y.clamp(min_y, max_y.max(min_y));

    ResolvedWindowPlacement {
        x: saved.x,
        y,
        width,
        height,
        maximized: saved.maximized,
        scale_factor_x1000: target.scale_factor_x1000.max(500),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use qterminal_protocol::WINDOW_STATE_SCHEMA_VERSION;

    fn primary_1080p() -> MonitorWorkArea {
        MonitorWorkArea {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
            scale_factor_x1000: 1000,
        }
    }

    fn left_monitor() -> MonitorWorkArea {
        MonitorWorkArea {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1040,
            scale_factor_x1000: 1250,
        }
    }

    fn saved(x: i32, y: i32, width: u32, height: u32, maximized: bool) -> WindowStateFile {
        WindowStateFile {
            schema_version: WINDOW_STATE_SCHEMA_VERSION,
            x,
            y,
            width,
            height,
            maximized,
            scale_factor_x1000: 1000,
        }
    }

    #[test]
    fn centers_default_window_when_no_saved_state() {
        let p = resolve_window_placement(None, &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p.width, 1440);
        assert_eq!(p.height, 900);
        assert_eq!(p.x, (1920 - 1440) / 2);
        assert_eq!(p.y, (1040 - 900) / 2);
        assert!(!p.maximized);
    }

    #[test]
    fn restores_exact_smaller_window_on_primary_monitor() {
        let s = saved(200, 150, 980, 640, false);
        let p = resolve_window_placement(Some(&s), &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p.x, 200);
        assert_eq!(p.y, 150);
        assert_eq!(p.width, 980);
        assert_eq!(p.height, 640);
        assert!(!p.maximized);
    }

    #[test]
    fn allows_negative_coordinates_on_left_monitor_and_dwm_overhang() {
        let monitors = [primary_1080p(), left_monitor()];
        let s = saved(-1927, -7, 1100, 720, false);
        let p = resolve_window_placement(Some(&s), &monitors, 0, (640, 420), (1440, 900));
        assert_eq!(p.x, -1927);
        assert_eq!(p.y, -7);
        assert_eq!(p.width, 1100);
        assert_eq!(p.height, 720);
        assert_eq!(p.scale_factor_x1000, 1250);
    }

    #[test]
    fn recovers_to_primary_center_when_secondary_monitor_disconnected() {
        let s = saved(-1500, 120, 1000, 700, true);
        let p = resolve_window_placement(Some(&s), &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p.width, 1000);
        assert_eq!(p.height, 700);
        assert_eq!(p.x, (1920 - 1000) / 2);
        assert_eq!(p.y, (1040 - 700) / 2);
        assert!(p.maximized);
    }

    #[test]
    fn rejects_windows_minimized_coordinates() {
        let s = saved(-32000, -32000, 160, 28, false);
        assert!(!is_valid_normal_bounds(s.x, s.y, s.width, s.height));
        let p = resolve_window_placement(Some(&s), &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p.width, 1440);
        assert_eq!(p.height, 900);
    }

    #[test]
    fn clamps_too_small_and_too_large_sizes() {
        let small = saved(100, 100, 300, 200, false);
        let p_small =
            resolve_window_placement(Some(&small), &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p_small.width, 640);
        assert_eq!(p_small.height, 420);

        let huge = saved(0, 0, 3840, 2160, false);
        let p_huge =
            resolve_window_placement(Some(&huge), &[primary_1080p()], 0, (640, 420), (1440, 900));
        assert_eq!(p_huge.width, 1920);
        assert_eq!(p_huge.height, 1040);
    }
}
