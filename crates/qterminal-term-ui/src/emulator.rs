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

#[derive(Default)]
struct NullListener;

impl EventListener for NullListener {
    fn send_event(&self, _event: Event) {}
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

#[derive(Debug, Clone)]
pub struct TerminalSnapshot {
    pub cols: usize,
    pub rows: usize,
    pub cells: Vec<SnapshotCell>,
    pub cursor_col: usize,
    pub cursor_row: usize,
    pub cursor_visible: bool,
    pub display_offset: usize,
}

pub struct TerminalEmulator {
    term: Term<NullListener>,
    processor: Processor,
    cols: usize,
    rows: usize,
    dirty: bool,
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
        let term = Term::new(config, &dims, NullListener);
        Self {
            term,
            processor: Processor::new(),
            cols,
            rows,
            dirty: true,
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
}
