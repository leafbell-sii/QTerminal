use std::sync::{Arc, Mutex};

use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::grid::{Dimensions, Scroll};
use alacritty_terminal::index::{Column, Line, Point};
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::{Config, Term, TermMode};
use alacritty_terminal::vte::ansi::{Color, Processor};

#[derive(Debug, Clone, Copy)]
struct TermDims {
    cols: usize,
    rows: usize,
}

impl Dimensions for TermDims {
    fn total_lines(&self) -> usize {
        self.rows
    }

    fn screen_lines(&self) -> usize {
        self.rows
    }

    fn columns(&self) -> usize {
        self.cols
    }
}

#[derive(Clone, Default)]
struct QueueListener {
    pty_writes: Arc<Mutex<Vec<String>>>,
}

impl EventListener for QueueListener {
    fn send_event(&self, event: Event) {
        if let Event::PtyWrite(text) = event {
            if let Ok(mut guard) = self.pty_writes.lock() {
                guard.push(text);
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotCell {
    pub ch: char,
    pub fg: Color,
    pub bg: Color,
    pub wide: bool,
    pub wide_spacer: bool,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub inverse: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CellPoint {
    pub col: usize,
    pub row: usize,
}

#[derive(Debug, Clone)]
pub struct TerminalSnapshot {
    pub cols: usize,
    pub rows: usize,
    pub cells: Vec<SnapshotCell>,
    pub cursor_col: usize,
    pub cursor_row: usize,
    pub cursor_visible: bool,
    pub display_offset: usize,
    pub selection: Option<(CellPoint, CellPoint)>,
}

pub struct TerminalEmulator {
    term: Term<QueueListener>,
    listener: QueueListener,
    processor: Processor,
    cols: usize,
    rows: usize,
    dirty: bool,
    selection: Option<(CellPoint, CellPoint)>,
}

impl TerminalEmulator {
    pub fn new(cols: usize, rows: usize, scrollback_lines: usize) -> Self {
        let cols = cols.max(2);
        let rows = rows.max(2);
        let config = Config {
            scrolling_history: scrollback_lines,
            ..Config::default()
        };
        let dims = TermDims { cols, rows };
        let listener = QueueListener::default();
        let term = Term::new(config, &dims, listener.clone());
        Self {
            term,
            listener,
            processor: Processor::new(),
            cols,
            rows,
            dirty: true,
            selection: None,
        }
    }

    pub fn set_selection(&mut self, start: CellPoint, end: CellPoint) {
        self.selection = Some((start, end));
        self.dirty = true;
    }

    pub fn clear_selection(&mut self) {
        if self.selection.take().is_some() {
            self.dirty = true;
        }
    }

    pub fn normalized_selection(&self) -> Option<(CellPoint, CellPoint)> {
        let (a, b) = self.selection?;
        if (a.row, a.col) <= (b.row, b.col) {
            Some((a, b))
        } else {
            Some((b, a))
        }
    }

    pub fn selected_text(&self) -> Option<String> {
        let (start, end) = self.normalized_selection()?;
        if start == end {
            return None;
        }
        let grid = self.term.grid();
        let display_offset = grid.display_offset();
        let mut lines = Vec::new();
        let r0 = start.row.min(self.rows.saturating_sub(1));
        let r1 = end.row.min(self.rows.saturating_sub(1));
        for row in r0..=r1 {
            let line_idx = Line(row as i32 - display_offset as i32);
            let c0 = if row == r0 { start.col } else { 0 };
            let c1 = if row == r1 {
                end.col.min(self.cols.saturating_sub(1))
            } else {
                self.cols.saturating_sub(1)
            };
            let mut s = String::new();
            for col in c0..=c1 {
                let cell = &grid[Point::new(line_idx, Column(col))];
                if !cell.flags.contains(Flags::WIDE_CHAR_SPACER) {
                    s.push(cell.c);
                }
            }
            lines.push(s.trim_end().to_string());
        }
        let joined = lines.join("\r\n");
        if joined.trim().is_empty() {
            None
        } else {
            Some(joined)
        }
    }

    pub fn drain_pty_writes(&mut self) -> Vec<String> {
        match self.listener.pty_writes.lock() {
            Ok(mut q) if !q.is_empty() => std::mem::take(&mut *q),
            _ => Vec::new(),
        }
    }

    pub fn feed_bytes(&mut self, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        self.processor.advance(&mut self.term, bytes);
        self.dirty = true;
    }

    pub fn resize(&mut self, cols: usize, rows: usize) {
        let cols = cols.max(2);
        let rows = rows.max(2);
        if self.cols == cols && self.rows == rows {
            return;
        }
        self.cols = cols;
        self.rows = rows;
        self.term.resize(TermDims { cols, rows });
        self.dirty = true;
    }

    pub fn scroll_lines(&mut self, delta: i32) {
        if delta != 0 {
            self.term.scroll_display(Scroll::Delta(delta));
            self.dirty = true;
        }
    }

    pub fn scroll_to_bottom(&mut self) {
        if self.term.grid().display_offset() > 0 {
            self.term.scroll_display(Scroll::Bottom);
            self.dirty = true;
        }
    }

    pub fn is_dirty(&self) -> bool {
        self.dirty
    }

    pub fn mark_clean(&mut self) {
        self.dirty = false;
    }

    pub fn cols(&self) -> usize {
        self.cols
    }

    pub fn rows(&self) -> usize {
        self.rows
    }

    pub fn app_cursor_mode(&self) -> bool {
        self.term.mode().contains(TermMode::APP_CURSOR)
    }

    pub fn bracketed_paste_mode(&self) -> bool {
        self.term.mode().contains(TermMode::BRACKETED_PASTE)
    }

    pub fn snapshot(&self) -> TerminalSnapshot {
        let grid = self.term.grid();
        let display_offset = grid.display_offset();
        let mut cells = Vec::with_capacity(self.cols * self.rows);

        for row in 0..self.rows {
            let line_idx = Line(row as i32 - display_offset as i32);
            for col in 0..self.cols {
                let cell = &grid[Point::new(line_idx, Column(col))];
                let flags = cell.flags;
                cells.push(SnapshotCell {
                    ch: cell.c,
                    fg: cell.fg,
                    bg: cell.bg,
                    wide: flags.contains(Flags::WIDE_CHAR),
                    wide_spacer: flags.contains(Flags::WIDE_CHAR_SPACER),
                    bold: flags.contains(Flags::BOLD),
                    italic: flags.contains(Flags::ITALIC),
                    underline: flags.contains(Flags::UNDERLINE),
                    inverse: flags.contains(Flags::INVERSE),
                });
            }
        }

        let cursor_point = self.term.grid().cursor.point;
        let cursor_visible = display_offset == 0 && self.term.mode().contains(TermMode::SHOW_CURSOR);

        TerminalSnapshot {
            cols: self.cols,
            rows: self.rows,
            cells,
            cursor_col: cursor_point.column.0.min(self.cols.saturating_sub(1)),
            cursor_row: (cursor_point.line.0.max(0) as usize).min(self.rows.saturating_sub(1)),
            cursor_visible,
            display_offset,
            selection: self.normalized_selection(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn feeds_ansi_text_and_korean_wide_chars() {
        let mut emu = TerminalEmulator::new(40, 10, 500);
        emu.feed_bytes("Hello 한글\r\n\x1b[32mOK\x1b[0m".as_bytes());
        let snap = emu.snapshot();
        assert_eq!(snap.cells[0].ch, 'H');
        assert_eq!(snap.cells[6].ch, '한');
        assert!(snap.cells[6].wide);
        assert!(snap.cells[7].wide_spacer);
        assert_eq!(snap.cells[40].ch, 'O');
        assert_eq!(snap.cells[41].ch, 'K');
    }

    #[test]
    fn dsr_cursor_position_request_emits_pty_write_response() {
        let mut emu = TerminalEmulator::new(80, 24, 500);
        emu.feed_bytes(b"\x1b[6n");
        let writes = emu.drain_pty_writes();
        assert_eq!(writes, vec!["\x1b[1;1R".to_string()]);
    }

    #[test]
    fn extracts_selected_text_across_lines() {
        let mut emu = TerminalEmulator::new(40, 10, 100);
        emu.feed_bytes(b"hello world\r\nsecond line");
        emu.set_selection(CellPoint { col: 6, row: 0 }, CellPoint { col: 5, row: 1 });
        assert_eq!(emu.selected_text().as_deref(), Some("world\r\nsecond"));
    }
}
