use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use qterminal_core::{
    is_valid_normal_bounds, resolve_window_placement, ConfigService, MonitorWorkArea,
};
use qterminal_protocol::{WindowStateFile, WINDOW_STATE_SCHEMA_VERSION};
use tauri::{PhysicalPosition, PhysicalSize, Position, Size, WebviewWindow, WindowEvent};

const MIN_LOGICAL_WIDTH: u32 = 640;
const MIN_LOGICAL_HEIGHT: u32 = 420;
const DEFAULT_LOGICAL_WIDTH: u32 = 1440;
const DEFAULT_LOGICAL_HEIGHT: u32 = 900;
const SAVE_DEBOUNCE_MS: u64 = 300;

struct TrackedState {
    normal_bounds: WindowStateFile,
    maximized: bool,
    generation: u64,
}

/// Tracks normal (unmaximized) physical window bounds and persists `window-state.json`
/// with debouncing on move/resize and synchronous flush on window close.
pub struct WindowStateTracker {
    config_service: Arc<ConfigService>,
    state: Mutex<TrackedState>,
}

impl WindowStateTracker {
    /// Restores the main window from `window-state.json` while hidden, then reveals it.
    pub fn restore_and_show(
        window: &WebviewWindow,
        config_service: Arc<ConfigService>,
    ) -> Arc<Self> {
        let saved = config_service.load_window_state().ok().flatten();
        let (monitors, primary_idx) = collect_monitors(window);
        let placement = resolve_window_placement(
            saved.as_ref(),
            &monitors,
            primary_idx,
            (MIN_LOGICAL_WIDTH, MIN_LOGICAL_HEIGHT),
            (DEFAULT_LOGICAL_WIDTH, DEFAULT_LOGICAL_HEIGHT),
        );

        // Apply position first so WM_DPICHANGED settles on the target monitor before sizing.
        let _ = window.set_position(Position::Physical(PhysicalPosition::new(
            placement.x,
            placement.y,
        )));
        let _ = window.set_size(Size::Physical(PhysicalSize::new(
            placement.width,
            placement.height,
        )));
        if placement.maximized {
            let _ = window.maximize();
        }
        let _ = window.show();

        let initial = WindowStateFile {
            schema_version: WINDOW_STATE_SCHEMA_VERSION,
            x: placement.x,
            y: placement.y,
            width: placement.width,
            height: placement.height,
            maximized: placement.maximized,
            scale_factor_x1000: placement.scale_factor_x1000,
        };

        Arc::new(Self {
            config_service,
            state: Mutex::new(TrackedState {
                normal_bounds: initial,
                maximized: placement.maximized,
                generation: 0,
            }),
        })
    }

    pub fn handle_window_event(self: &Arc<Self>, window: &WebviewWindow, event: &WindowEvent) {
        match event {
            WindowEvent::Moved(_)
            | WindowEvent::Resized(_)
            | WindowEvent::ScaleFactorChanged { .. } => {
                self.capture_current_bounds(window);
            }
            _ => {}
        }
    }

    /// Synchronously persists the latest tracked window geometry before the window closes.
    pub fn flush_sync(&self, window: &WebviewWindow) {
        self.update_state_from_window(window);
        let snapshot = {
            let Ok(guard) = self.state.lock() else {
                return;
            };
            let mut out = guard.normal_bounds.clone();
            out.maximized = guard.maximized;
            out
        };
        let _ = self.config_service.save_window_state(snapshot);
    }

    fn capture_current_bounds(self: &Arc<Self>, window: &WebviewWindow) {
        let Some(generation) = self.update_state_from_window(window) else {
            return;
        };

        let tracker = Arc::clone(self);
        let _ = thread::Builder::new()
            .name("qterminal-window-state-save".to_string())
            .spawn(move || {
                thread::sleep(Duration::from_millis(SAVE_DEBOUNCE_MS));
                let snapshot = {
                    let Ok(guard) = tracker.state.lock() else {
                        return;
                    };
                    if guard.generation != generation {
                        return;
                    }
                    let mut out = guard.normal_bounds.clone();
                    out.maximized = guard.maximized;
                    out
                };
                let _ = tracker.config_service.save_window_state(snapshot);
            });
    }

    fn update_state_from_window(&self, window: &WebviewWindow) -> Option<u64> {
        if window.is_minimized().unwrap_or(false) {
            return None;
        }
        let is_maximized = window.is_maximized().unwrap_or(false);
        let mut guard = self.state.lock().ok()?;

        let mut changed = false;
        if guard.maximized != is_maximized {
            guard.maximized = is_maximized;
            changed = true;
        }

        if !is_maximized {
            if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
                if is_valid_normal_bounds(pos.x, pos.y, size.width, size.height) {
                    let scale_x1000 = window
                        .scale_factor()
                        .map(|s| (s * 1000.0).round().clamp(500.0, 4000.0) as u32)
                        .unwrap_or(1000);
                    let next = WindowStateFile {
                        schema_version: WINDOW_STATE_SCHEMA_VERSION,
                        x: pos.x,
                        y: pos.y,
                        width: size.width,
                        height: size.height,
                        maximized: false,
                        scale_factor_x1000: scale_x1000,
                    };
                    if guard.normal_bounds != next {
                        guard.normal_bounds = next;
                        changed = true;
                    }
                }
            }
        }

        if !changed {
            return None;
        }

        guard.generation = guard.generation.wrapping_add(1);
        Some(guard.generation)
    }
}

fn collect_monitors(window: &WebviewWindow) -> (Vec<MonitorWorkArea>, usize) {
    let primary_key = window
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height));

    let raw_monitors = window.available_monitors().unwrap_or_default();
    let mut monitors = Vec::with_capacity(raw_monitors.len());
    let mut primary_idx = 0usize;

    for (idx, monitor) in raw_monitors.into_iter().enumerate() {
        let pos = monitor.position();
        let size = monitor.size();
        if primary_key == Some((pos.x, pos.y, size.width, size.height)) {
            primary_idx = idx;
        }
        let work = monitor.work_area();
        let scale_x1000 = (monitor.scale_factor() * 1000.0)
            .round()
            .clamp(500.0, 4000.0) as u32;
        monitors.push(MonitorWorkArea {
            x: work.position.x,
            y: work.position.y,
            width: work.size.width,
            height: work.size.height,
            scale_factor_x1000: scale_x1000,
        });
    }

    (monitors, primary_idx)
}
