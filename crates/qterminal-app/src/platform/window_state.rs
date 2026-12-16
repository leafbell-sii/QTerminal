use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use qterminal_core::{
    is_valid_normal_bounds, resolve_window_placement, ConfigService, MonitorWorkArea,
};
use qterminal_protocol::{WindowStateFile, WINDOW_STATE_SCHEMA_VERSION};
use slint::winit_030::winit::dpi::{PhysicalPosition, PhysicalSize};
use slint::winit_030::winit::event::WindowEvent;
use slint::winit_030::winit::window::{Icon, Window as WinitWindow};

const MIN_LOGICAL_WIDTH: u32 = 640;
const MIN_LOGICAL_HEIGHT: u32 = 420;
const DEFAULT_LOGICAL_WIDTH: u32 = 1440;
const DEFAULT_LOGICAL_HEIGHT: u32 = 900;
const SAVE_DEBOUNCE_MS: u64 = 300;
const APP_ICON_PNG: &[u8] = include_bytes!("../../assets/icons/32x32.png");

struct TrackedState {
    normal_bounds: WindowStateFile,
    maximized: bool,
    generation: u64,
}

/// Tracks normal physical window bounds and persists `window-state.json`
/// with debouncing on move/resize and synchronous flush on close.
pub struct WindowStateTracker {
    config_service: Arc<ConfigService>,
    state: Mutex<TrackedState>,
}

impl WindowStateTracker {
    pub fn new(config_service: Arc<ConfigService>) -> Arc<Self> {
        let saved = config_service.load_window_state().ok().flatten();
        let initial = saved.unwrap_or(WindowStateFile {
            schema_version: WINDOW_STATE_SCHEMA_VERSION,
            x: 100,
            y: 100,
            width: DEFAULT_LOGICAL_WIDTH,
            height: DEFAULT_LOGICAL_HEIGHT,
            maximized: false,
            scale_factor_x1000: 1000,
        });
        let maximized = initial.maximized;
        Arc::new(Self {
            config_service,
            state: Mutex::new(TrackedState {
                normal_bounds: initial,
                maximized,
                generation: 0,
            }),
        })
    }

    /// Applies persisted bounds & window icon onto the live `winit::window::Window`.
    /// Returns whether the window was restored in maximized state.
    pub fn restore_on_winit_window(&self, window: &WinitWindow) -> bool {
        if let Some(icon) = load_window_icon() {
            window.set_window_icon(Some(icon));
        }

        let saved = self.config_service.load_window_state().ok().flatten();
        let (monitors, primary_idx) = collect_monitors(window);
        let placement = resolve_window_placement(
            saved.as_ref(),
            &monitors,
            primary_idx,
            (MIN_LOGICAL_WIDTH, MIN_LOGICAL_HEIGHT),
            (DEFAULT_LOGICAL_WIDTH, DEFAULT_LOGICAL_HEIGHT),
        );

        window.set_outer_position(PhysicalPosition::new(placement.x, placement.y));
        let _ = window.request_inner_size(PhysicalSize::new(placement.width, placement.height));
        if placement.maximized {
            window.set_maximized(true);
        }

        if let Ok(mut guard) = self.state.lock() {
            guard.normal_bounds = WindowStateFile {
                schema_version: WINDOW_STATE_SCHEMA_VERSION,
                x: placement.x,
                y: placement.y,
                width: placement.width,
                height: placement.height,
                maximized: placement.maximized,
                scale_factor_x1000: placement.scale_factor_x1000,
            };
            guard.maximized = placement.maximized;
        }
        placement.maximized
    }

    pub fn handle_winit_event(self: &Arc<Self>, window: &WinitWindow, event: &WindowEvent) {
        match event {
            WindowEvent::Moved(_)
            | WindowEvent::Resized(_)
            | WindowEvent::ScaleFactorChanged { .. } => {
                self.capture_current_bounds(window);
            }
            WindowEvent::CloseRequested => {
                self.flush_sync(window);
            }
            _ => {}
        }
    }

    pub fn flush_sync(&self, window: &WinitWindow) {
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

    fn capture_current_bounds(self: &Arc<Self>, window: &WinitWindow) {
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

    fn update_state_from_window(&self, window: &WinitWindow) -> Option<u64> {
        if window.is_minimized().unwrap_or(false) {
            return None;
        }
        let is_maximized = window.is_maximized();
        let mut guard = self.state.lock().ok()?;

        let mut changed = false;
        if guard.maximized != is_maximized {
            guard.maximized = is_maximized;
            changed = true;
        }

        if !is_maximized {
            if let Ok(pos) = window.outer_position() {
                let size = window.inner_size();
                if is_valid_normal_bounds(pos.x, pos.y, size.width, size.height) {
                    let scale_x1000 = (window.scale_factor() * 1000.0)
                        .round()
                        .clamp(500.0, 4000.0) as u32;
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

fn collect_monitors(window: &WinitWindow) -> (Vec<MonitorWorkArea>, usize) {
    let primary_key = window
        .primary_monitor()
        .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height));

    let mut monitors = Vec::new();
    let mut primary_idx = 0usize;

    for (idx, monitor) in window.available_monitors().enumerate() {
        let pos = monitor.position();
        let size = monitor.size();
        if primary_key == Some((pos.x, pos.y, size.width, size.height)) {
            primary_idx = idx;
        }
        let scale_x1000 = (monitor.scale_factor() * 1000.0)
            .round()
            .clamp(500.0, 4000.0) as u32;
        monitors.push(MonitorWorkArea {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
            scale_factor_x1000: scale_x1000,
        });
    }

    (monitors, primary_idx)
}

fn load_window_icon() -> Option<Icon> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(APP_ICON_PNG));
    decoder.set_transformations(png::Transformations::ALPHA | png::Transformations::EXPAND);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..info.buffer_size()];
    let rgba = match info.color_type {
        png::ColorType::Rgba => bytes.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.as_chunks::<3>().0 {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        _ => return None,
    };
    Icon::from_rgba(rgba, info.width, info.height).ok()
}
