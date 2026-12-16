use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use qterminal_core::TerminalManager;
use qterminal_infra::{
    DaemonPipeTransport, ElevatedPipeTransport, LocalConPtyTransport, ShellDiscoveryAdapter,
    ShellInitAdapter,
};
use qterminal_protocol::{
    BackgroundTerminalDto, PtyStreamEvent, ShellProfile, TerminalSpawnRequest,
};
use qterminal_term_ui::colors::TerminalPalette;
use qterminal_term_ui::emulator::{CellPoint, TerminalEmulator};
use qterminal_term_ui::input::{encode_key_to_vt, encode_paste_to_vt, VtModifiers};
use qterminal_term_ui::rasterizer::{CosmicRasterizer, TerminalRenderer};
use slint::{Image, Rgba8Pixel, SharedPixelBuffer};

struct TerminalSessionUi {
    emulator: TerminalEmulator,
    title: Option<String>,
    cwd: String,
    exited: bool,
    cached_image: Option<Image>,
    last_dark_mode: bool,
    selection_anchor: Option<CellPoint>,
}

pub struct TerminalPool {
    manager: Arc<TerminalManager>,
    rasterizer: CosmicRasterizer,
    sessions: HashMap<String, TerminalSessionUi>,
    pending_events: Arc<Mutex<Vec<(String, PtyStreamEvent)>>>,
    scrollback_lines: usize,
}

impl TerminalPool {
    pub fn new(data_dir: PathBuf, font_family: &str, font_size: f32, line_height: f32, scrollback_lines: usize) -> Self {
        let init_dir = data_dir.join("shell-init");
        let manager = TerminalManager::new(
            Arc::new(ShellDiscoveryAdapter::new()),
            Arc::new(LocalConPtyTransport::new()),
        )
        .with_persistent_transport(Arc::new(DaemonPipeTransport::new(data_dir, None)))
        .with_elevated_transport(Arc::new(ElevatedPipeTransport::new(None)))
        .with_shell_init(Arc::new(ShellInitAdapter::new(init_dir)));

        Self {
            manager: Arc::new(manager),
            rasterizer: CosmicRasterizer::new(font_family, font_size, line_height),
            sessions: HashMap::new(),
            pending_events: Arc::new(Mutex::new(Vec::new())),
            scrollback_lines,
        }
    }

    pub fn set_scale_factor(&mut self, scale: f32) {
        if self.rasterizer.set_scale_factor(scale) {
            for sess in self.sessions.values_mut() {
                sess.cached_image = None;
            }
        }
    }

    pub fn resolve_default_shell_profile(&self, preferred: Option<&str>) -> String {
        let profiles = self.manager.list_profiles();
        if let Some(pref) = preferred.map(str::trim).filter(|s| !s.is_empty()) {
            if profiles.iter().any(|p| p.id == pref) {
                return pref.to_string();
            }
            let auto_pref = format!("auto:{pref}");
            if profiles.iter().any(|p| p.id == auto_pref) {
                return auto_pref;
            }
        }
        for fallback in ["auto:pwsh", "auto:winps", "auto:cmd"] {
            if profiles.iter().any(|p| p.id == fallback) {
                return fallback.to_string();
            }
        }
        profiles
            .first()
            .map(|p| p.id.clone())
            .unwrap_or_else(|| "auto:cmd".to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn_session(
        &mut self,
        pane_id: &str,
        tab_id: &str,
        shell_profile_id: &str,
        cwd: &str,
        elevated: bool,
        pixel_width: f32,
        pixel_height: f32,
    ) -> Result<String, String> {
        let (cols, rows) = self.rasterizer.compute_grid_size(pixel_width, pixel_height);
        let req = TerminalSpawnRequest {
            shell_profile_id: shell_profile_id.to_string(),
            cwd: cwd.to_string(),
            cols: cols.min(u16::MAX as usize) as u16,
            rows: rows.min(u16::MAX as usize) as u16,
            elevated,
            enable_osc_sync: true,
            extra_env: None,
            startup_command: None,
            startup_command_wait_for_prompt: Some(true),
            pane_id: Some(pane_id.to_string()),
            tab_id: Some(tab_id.to_string()),
        };

        let queue = Arc::clone(&self.pending_events);
        let sid_slot: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let sid_slot_cb = Arc::clone(&sid_slot);
        let early_buf: Arc<Mutex<Vec<PtyStreamEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let early_buf_cb = Arc::clone(&early_buf);

        let resp = self
            .manager
            .spawn(
                req,
                Arc::new(move |ev| {
                    if let Ok(slot) = sid_slot_cb.lock() {
                        if let Some(ref sid) = *slot {
                            if let Ok(mut q) = queue.lock() {
                                q.push((sid.clone(), ev));
                            }
                            return;
                        }
                    }
                    if let Ok(mut buf) = early_buf_cb.lock() {
                        buf.push(ev);
                    }
                }),
            )
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;

        let session_id = resp.session_id.clone();
        if let Ok(mut slot) = sid_slot.lock() {
            *slot = Some(session_id.clone());
        }
        if let Ok(mut early) = early_buf.lock() {
            if !early.is_empty() {
                if let Ok(mut q) = self.pending_events.lock() {
                    for ev in early.drain(..) {
                        q.push((session_id.clone(), ev));
                    }
                }
            }
        }

        self.sessions.insert(
            session_id.clone(),
            TerminalSessionUi {
                emulator: TerminalEmulator::new(cols, rows, self.scrollback_lines),
                title: None,
                cwd: cwd.to_string(),
                exited: false,
                cached_image: None,
                last_dark_mode: true,
                selection_anchor: None,
            },
        );
        Ok(session_id)
    }

    /// Drains all queued PTY events into `alacritty_terminal`.
    /// Returns `(ui_changed, cwd_updates)` where `cwd_updates` is `(session_id, win_path)`.
    pub fn drain_events(&mut self) -> (bool, Vec<(String, String)>) {
        let events: Vec<(String, PtyStreamEvent)> = match self.pending_events.lock() {
            Ok(mut q) if !q.is_empty() => std::mem::take(&mut *q),
            _ => return (false, Vec::new()),
        };

        let mut changed = false;
        let mut replies: Vec<(String, String)> = Vec::new();
        let mut cwd_updates: Vec<(String, String)> = Vec::new();
        for (session_id, ev) in events {
            let Some(sess) = self.sessions.get_mut(&session_id) else {
                continue;
            };
            match ev {
                PtyStreamEvent::Output { data_base64 } => {
                    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&data_base64)
                    {
                        sess.emulator.feed_bytes(&bytes);
                        for reply in sess.emulator.drain_pty_writes() {
                            replies.push((session_id.clone(), reply));
                        }
                        changed = true;
                    }
                }
                PtyStreamEvent::CwdChanged { win_path, .. } => {
                    if !sess.cwd.eq_ignore_ascii_case(&win_path) {
                        sess.cwd = win_path.clone();
                        cwd_updates.push((session_id.clone(), win_path));
                        changed = true;
                    }
                }
                PtyStreamEvent::TitleChanged { title } => {
                    sess.title = title;
                    changed = true;
                }
                PtyStreamEvent::Exited { .. } => {
                    sess.exited = true;
                    changed = true;
                }
                PtyStreamEvent::PromptState { .. } => {}
            }
        }
        for (session_id, reply) in replies {
            let _ = self.manager.write(&[session_id], &reply);
        }
        (changed, cwd_updates)
    }

    pub fn render_image(&mut self, session_id: &str, dark_mode: bool) -> Option<Image> {
        let sess = self.sessions.get_mut(session_id)?;
        if !sess.emulator.is_dirty() && sess.last_dark_mode == dark_mode {
            if let Some(ref img) = sess.cached_image {
                return Some(img.clone());
            }
        }
        let palette = if dark_mode {
            TerminalPalette::dark()
        } else {
            TerminalPalette::light()
        };
        let snap = sess.emulator.snapshot();
        let frame = self.rasterizer.render(&snap, &palette);
        let mut pixel_buf = SharedPixelBuffer::<Rgba8Pixel>::new(frame.width, frame.height);
        let dst = pixel_buf.make_mut_bytes();
        if dst.len() == frame.rgba.len() {
            dst.copy_from_slice(&frame.rgba);
        }
        let img = Image::from_rgba8(pixel_buf);
        sess.emulator.mark_clean();
        sess.last_dark_mode = dark_mode;
        sess.cached_image = Some(img.clone());
        Some(img)
    }

    pub fn resize_for_pixels(&mut self, session_id: &str, pixel_width: f32, pixel_height: f32) {
        let (cols, rows) = self.rasterizer.compute_grid_size(pixel_width, pixel_height);
        let Some(sess) = self.sessions.get_mut(session_id) else {
            return;
        };
        if sess.emulator.cols() == cols && sess.emulator.rows() == rows {
            return;
        }
        sess.emulator.resize(cols, rows);
        let _ = self.manager.resize(
            session_id,
            cols.min(u16::MAX as usize) as u16,
            rows.min(u16::MAX as usize) as u16,
        );
    }

    pub fn send_key(&mut self, session_id: &str, code: &str, text: Option<&str>, mods: VtModifiers) {
        let app_cursor = self
            .sessions
            .get(session_id)
            .is_some_and(|s| s.emulator.app_cursor_mode());
        if let Some(bytes) = encode_key_to_vt(code, text, mods, app_cursor) {
            if let Some(sess) = self.sessions.get_mut(session_id) {
                sess.emulator.scroll_to_bottom();
            }
            if let Ok(s) = std::str::from_utf8(&bytes) {
                let _ = self.manager.write(&[session_id.to_string()], s);
            }
        }
    }

    pub fn send_committed_text(&mut self, session_id: &str, text: &str) {
        if text.is_empty() {
            return;
        }
        if let Some(sess) = self.sessions.get_mut(session_id) {
            sess.emulator.scroll_to_bottom();
        }
        let _ = self.manager.write(&[session_id.to_string()], text);
    }

    pub fn scroll_lines(&mut self, session_id: &str, delta: i32) {
        if let Some(sess) = self.sessions.get_mut(session_id) {
            sess.emulator.scroll_lines(delta);
        }
    }

    pub fn begin_selection(&mut self, session_id: &str, logical_x: f32, logical_y: f32) {
        let (col, row) = self.rasterizer.pixel_to_cell(logical_x, logical_y);
        if let Some(sess) = self.sessions.get_mut(session_id) {
            let pt = CellPoint { col, row };
            sess.selection_anchor = Some(pt);
            sess.emulator.clear_selection();
        }
    }

    pub fn update_selection(&mut self, session_id: &str, logical_x: f32, logical_y: f32) {
        let (col, row) = self.rasterizer.pixel_to_cell(logical_x, logical_y);
        if let Some(sess) = self.sessions.get_mut(session_id) {
            if let Some(anchor) = sess.selection_anchor {
                sess.emulator.set_selection(anchor, CellPoint { col, row });
            }
        }
    }

    pub fn copy_selection(&mut self, session_id: &str) -> Option<String> {
        let sess = self.sessions.get_mut(session_id)?;
        let text = sess.emulator.selected_text()?;
        sess.emulator.clear_selection();
        Some(text)
    }

    pub fn paste_text(&mut self, session_id: &str, text: &str) {
        if text.is_empty() {
            return;
        }
        let bracketed = self
            .sessions
            .get(session_id)
            .is_some_and(|s| s.emulator.bracketed_paste_mode());
        let bytes = encode_paste_to_vt(text, bracketed);
        if let Some(sess) = self.sessions.get_mut(session_id) {
            sess.emulator.scroll_to_bottom();
        }
        if let Ok(s) = std::str::from_utf8(&bytes) {
            let _ = self.manager.write(&[session_id.to_string()], s);
        }
    }

    pub fn list_profiles(&self) -> Vec<ShellProfile> {
        self.manager.list_profiles()
    }

    pub fn list_sessions(&self) -> Vec<BackgroundTerminalDto> {
        self.manager.list_sessions().unwrap_or_default()
    }

    pub fn send_key_targets(
        &mut self,
        session_ids: &[String],
        code: &str,
        text: Option<&str>,
        mods: VtModifiers,
    ) {
        for sid in session_ids {
            self.send_key(sid, code, text, mods);
        }
    }

    pub fn send_committed_text_targets(&mut self, session_ids: &[String], text: &str) {
        for sid in session_ids {
            self.send_committed_text(sid, text);
        }
    }

    pub fn popout_wt(&self, session_id: &str) {
        let title = self.session_title(session_id);
        let _ = self.manager.popout_to_windows_terminal(session_id, title);
    }

    pub fn sync_cd(&self, session_id: &str, target_dir: &str) {
        let _ = self.manager.sync_cd(session_id, target_dir, false);
    }

    pub fn insert_dropped_paths(&mut self, session_id: &str, paths: &[String]) {
        if paths.is_empty() {
            return;
        }
        if let Ok(formatted) = self.manager.format_drop_paths(session_id, paths) {
            if !formatted.escaped_text.is_empty() {
                self.send_committed_text(session_id, &formatted.escaped_text);
            }
        }
    }

    pub fn kill_session(&mut self, session_id: &str) {
        let _ = self.manager.kill(session_id);
        self.sessions.remove(session_id);
    }

    pub fn session_title(&self, session_id: &str) -> Option<&str> {
        self.sessions.get(session_id).and_then(|s| s.title.as_deref())
    }

    pub fn session_cwd(&self, session_id: &str) -> Option<&str> {
        self.sessions.get(session_id).map(|s| s.cwd.as_str())
    }
}
