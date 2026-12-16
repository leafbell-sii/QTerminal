use cosmic_text::{
    Attrs, Buffer, Family, FontSystem, Metrics, Shaping, SwashCache, SwashContent, Weight,
};

use crate::colors::{Rgba, TerminalPalette};
use crate::emulator::TerminalSnapshot;

#[derive(Debug, Clone)]
pub struct RasterizedFrame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub cell_width: f32,
    pub cell_height: f32,
}

pub trait TerminalRenderer {
    fn cell_metrics(&self) -> (f32, f32);
    fn render(&mut self, snapshot: &TerminalSnapshot, palette: &TerminalPalette) -> RasterizedFrame;
}

pub struct CosmicRasterizer {
    font_system: FontSystem,
    swash_cache: SwashCache,
    base_font_size: f32,
    line_height_ratio: f32,
    scale_factor: f32,
    font_size: f32,
    line_height: f32,
    cell_width: f32,
    cell_height: f32,
    font_family: String,
    rgba: Vec<u8>,
    last_width: u32,
    last_height: u32,
}

impl CosmicRasterizer {
    pub fn new(font_family: &str, font_size: f32, line_height_ratio: f32) -> Self {
        let mut font_system = FontSystem::new();
        let swash_cache = SwashCache::new();
        let base_font_size = font_size.clamp(9.0, 32.0);
        let line_height_ratio = line_height_ratio.clamp(1.0, 2.0);
        let scale_factor = 1.0_f32;
        let phys_font_size = base_font_size * scale_factor;
        let line_height = (phys_font_size * line_height_ratio).ceil();
        let cell_width =
            measure_mono_cell_width(&mut font_system, font_family, phys_font_size, line_height);

        Self {
            font_system,
            swash_cache,
            base_font_size,
            line_height_ratio,
            scale_factor,
            font_size: phys_font_size,
            line_height,
            cell_width,
            cell_height: line_height,
            font_family: font_family.to_string(),
            rgba: Vec::new(),
            last_width: 0,
            last_height: 0,
        }
    }

    /// Updates HiDPI scale factor and recomputes physical cell metrics.
    /// Returns `true` if the scale factor actually changed.
    pub fn set_scale_factor(&mut self, scale: f32) -> bool {
        let clamped = scale.clamp(0.5, 4.0);
        if (self.scale_factor - clamped).abs() < 0.01 {
            return false;
        }
        self.scale_factor = clamped;
        self.font_size = self.base_font_size * self.scale_factor;
        self.line_height = (self.font_size * self.line_height_ratio).ceil();
        self.cell_width = measure_mono_cell_width(
            &mut self.font_system,
            &self.font_family,
            self.font_size,
            self.line_height,
        );
        self.cell_height = self.line_height;
        true
    }

    pub fn compute_grid_size(&self, logical_width: f32, logical_height: f32) -> (usize, usize) {
        let phys_w = (logical_width * self.scale_factor).max(16.0);
        let phys_h = (logical_height * self.scale_factor).max(16.0);
        let cols = (phys_w / self.cell_width).floor().max(2.0) as usize;
        let rows = (phys_h / self.cell_height).floor().max(2.0) as usize;
        (cols, rows)
    }

    pub fn pixel_to_cell(&self, logical_x: f32, logical_y: f32) -> (usize, usize) {
        let px = (logical_x * self.scale_factor).max(0.0);
        let py = (logical_y * self.scale_factor).max(0.0);
        let col = (px / self.cell_width.max(1.0)).floor() as usize;
        let row = (py / self.cell_height.max(1.0)).floor() as usize;
        (col, row)
    }

    #[allow(clippy::too_many_arguments)]
    fn fill_rect(
        buf: &mut [u8],
        buf_w: usize,
        buf_h: usize,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        color: Rgba,
    ) {
        let x0 = x.max(0) as usize;
        let y0 = y.max(0) as usize;
        let x1 = (x + w).min(buf_w as i32).max(0) as usize;
        let y1 = (y + h).min(buf_h as i32).max(0) as usize;
        for py in y0..y1 {
            let row_offset = py * buf_w * 4;
            for px in x0..x1 {
                let idx = row_offset + px * 4;
                buf[idx] = color.r;
                buf[idx + 1] = color.g;
                buf[idx + 2] = color.b;
                buf[idx + 3] = color.a;
            }
        }
    }

    fn blend_pixel(buf: &mut [u8], idx: usize, color: Rgba, alpha: u8) {
        if alpha == 0 {
            return;
        }
        if alpha == 255 {
            buf[idx] = color.r;
            buf[idx + 1] = color.g;
            buf[idx + 2] = color.b;
            buf[idx + 3] = 255;
            return;
        }
        let a = u16::from(alpha);
        let inv = 255 - a;
        buf[idx] = ((u16::from(color.r) * a + u16::from(buf[idx]) * inv) / 255) as u8;
        buf[idx + 1] = ((u16::from(color.g) * a + u16::from(buf[idx + 1]) * inv) / 255) as u8;
        buf[idx + 2] = ((u16::from(color.b) * a + u16::from(buf[idx + 2]) * inv) / 255) as u8;
        buf[idx + 3] = 255;
    }

    fn blend_subpixel(buf: &mut [u8], idx: usize, color: Rgba, r_cov: u8, g_cov: u8, b_cov: u8) {
        let blend_ch = |dst: u8, src: u8, cov: u8| -> u8 {
            let a = u16::from(cov);
            let inv = 255 - a;
            ((u16::from(src) * a + u16::from(dst) * inv) / 255) as u8
        };
        buf[idx] = blend_ch(buf[idx], color.r, r_cov);
        buf[idx + 1] = blend_ch(buf[idx + 1], color.g, g_cov);
        buf[idx + 2] = blend_ch(buf[idx + 2], color.b, b_cov);
        buf[idx + 3] = 255;
    }
}

impl TerminalRenderer for CosmicRasterizer {
    fn cell_metrics(&self) -> (f32, f32) {
        (self.cell_width, self.cell_height)
    }

    fn render(&mut self, snapshot: &TerminalSnapshot, palette: &TerminalPalette) -> RasterizedFrame {
        let cw = self.cell_width.ceil() as usize;
        let ch = self.cell_height.ceil() as usize;
        let width = (snapshot.cols * cw).max(2);
        let height = (snapshot.rows * ch).max(2);

        if self.last_width != width as u32 || self.last_height != height as u32 {
            self.rgba.resize(width * height * 4, 0);
            self.last_width = width as u32;
            self.last_height = height as u32;
        }

        for px in self.rgba.as_chunks_mut::<4>().0 {
            px[0] = palette.bg.r;
            px[1] = palette.bg.g;
            px[2] = palette.bg.b;
            px[3] = 255;
        }

        let metrics = Metrics::new(self.font_size, self.line_height);
        let mut line_buf = Buffer::new(&mut self.font_system, metrics);
        let family = if self.font_family.trim().is_empty() {
            Family::Monospace
        } else {
            Family::Name(&self.font_family)
        };

        for row in 0..snapshot.rows {
            let row_y = (row * ch) as i32;
            for col in 0..snapshot.cols {
                let cell = &snapshot.cells[row * snapshot.cols + col];
                if cell.wide_spacer {
                    continue;
                }
                let is_cursor = snapshot.cursor_visible
                    && row == snapshot.cursor_row
                    && col == snapshot.cursor_col;

                let is_selected = snapshot.selection.is_some_and(|(s, e)| {
                    if s == e {
                        false
                    } else {
                        (row, col) >= (s.row, s.col) && (row, col) <= (e.row, e.col)
                    }
                });

                let mut fg = palette.resolve(cell.fg);
                let mut bg = palette.resolve(cell.bg);
                if cell.inverse {
                    std::mem::swap(&mut fg, &mut bg);
                }
                if is_selected {
                    bg = Rgba::new(38, 99, 153, 255);
                    fg = Rgba::new(240, 246, 252, 255);
                }
                if is_cursor {
                    bg = palette.cursor;
                    fg = palette.bg;
                }

                let cell_span = if cell.wide { cw * 2 } else { cw };
                let cell_x = (col * cw) as i32;

                if bg != palette.bg {
                    Self::fill_rect(
                        &mut self.rgba,
                        width,
                        height,
                        cell_x,
                        row_y,
                        cell_span as i32,
                        ch as i32,
                        bg,
                    );
                }

                if cell.ch != ' ' && cell.ch != '\0' {
                    let mut text_str = [0u8; 4];
                    let s = cell.ch.encode_utf8(&mut text_str);
                    let mut attrs = Attrs::new().family(family);
                    if cell.bold {
                        attrs = attrs.weight(Weight::BOLD);
                    }
                    line_buf.set_text(&mut self.font_system, s, &attrs, Shaping::Advanced);
                    line_buf.shape_until_scroll(&mut self.font_system, false);

                    for run in line_buf.layout_runs() {
                        for glyph in run.glyphs {
                            let physical = glyph.physical((cell_x as f32, row_y as f32), 1.0);
                            if let Some(image) =
                                self.swash_cache.get_image(&mut self.font_system, physical.cache_key)
                            {
                                let gx = physical.x + image.placement.left;
                                let gy = physical.y + run.line_y as i32 - image.placement.top;
                                let iw = image.placement.width as usize;
                                let ih = image.placement.height as usize;
                                for iy in 0..ih {
                                    let py = gy + iy as i32;
                                    if py < 0 || py >= height as i32 {
                                        continue;
                                    }
                                    for ix in 0..iw {
                                        let px = gx + ix as i32;
                                        if px < 0 || px >= width as i32 {
                                            continue;
                                        }
                                        let dst_idx = (py as usize * width + px as usize) * 4;
                                        match image.content {
                                            SwashContent::Mask => {
                                                let alpha = image.data[iy * iw + ix];
                                                Self::blend_pixel(&mut self.rgba, dst_idx, fg, alpha);
                                            }
                                            SwashContent::SubpixelMask => {
                                                let src = (iy * iw + ix) * 4;
                                                if src + 2 < image.data.len() {
                                                    Self::blend_subpixel(
                                                        &mut self.rgba,
                                                        dst_idx,
                                                        fg,
                                                        image.data[src],
                                                        image.data[src + 1],
                                                        image.data[src + 2],
                                                    );
                                                }
                                            }
                                            SwashContent::Color => {
                                                let src = (iy * iw + ix) * 4;
                                                if src + 3 < image.data.len() {
                                                    let c = Rgba::new(
                                                        image.data[src],
                                                        image.data[src + 1],
                                                        image.data[src + 2],
                                                        255,
                                                    );
                                                    Self::blend_pixel(
                                                        &mut self.rgba,
                                                        dst_idx,
                                                        c,
                                                        image.data[src + 3],
                                                    );
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if cell.underline {
                    Self::fill_rect(
                        &mut self.rgba,
                        width,
                        height,
                        cell_x,
                        row_y + ch as i32 - 2,
                        cell_span as i32,
                        1,
                        fg,
                    );
                }
            }
        }

        RasterizedFrame {
            width: width as u32,
            height: height as u32,
            rgba: self.rgba.clone(),
            cell_width: self.cell_width,
            cell_height: self.cell_height,
        }
    }
}

fn measure_mono_cell_width(
    font_system: &mut FontSystem,
    font_family: &str,
    font_size: f32,
    line_height: f32,
) -> f32 {
    let mut buf = Buffer::new(font_system, Metrics::new(font_size, line_height));
    let family = if font_family.trim().is_empty() {
        Family::Monospace
    } else {
        Family::Name(font_family)
    };
    buf.set_text(font_system, "M", &Attrs::new().family(family), Shaping::Basic);
    buf.shape_until_scroll(font_system, false);
    for run in buf.layout_runs() {
        if let Some(glyph) = run.glyphs.first() {
            if glyph.w > 1.0 {
                return glyph.w.ceil();
            }
        }
    }
    (font_size * 0.62).ceil().max(6.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emulator::TerminalEmulator;

    #[test]
    fn rasterizer_produces_rgba_frame_with_expected_dimensions() {
        let mut emu = TerminalEmulator::new(20, 5, 100);
        emu.feed_bytes(b"echo hello\r\n");
        let snap = emu.snapshot();
        let mut rast = CosmicRasterizer::new("Consolas", 13.0, 1.2);
        let frame = rast.render(&snap, &TerminalPalette::dark());
        assert!(frame.width > 0 && frame.height > 0);
        assert_eq!(frame.rgba.len(), (frame.width * frame.height * 4) as usize);
    }

    #[test]
    fn rasterizer_scales_physical_frame_for_hidpi() {
        let mut emu = TerminalEmulator::new(20, 5, 100);
        emu.feed_bytes(b"HiDPI");
        let snap = emu.snapshot();
        let mut rast = CosmicRasterizer::new("Consolas", 13.0, 1.2);
        let f1 = rast.render(&snap, &TerminalPalette::dark());
        assert!(rast.set_scale_factor(2.0));
        let f2 = rast.render(&snap, &TerminalPalette::dark());
        assert!(f2.width > f1.width);
        assert!(f2.height > f1.height);
    }
}
