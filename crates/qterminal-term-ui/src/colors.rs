use alacritty_terminal::vte::ansi::{Color, NamedColor};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgba {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

impl Rgba {
    pub const fn rgb(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b, a: 255 }
    }

    pub const fn new(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }
}

#[derive(Debug, Clone)]
pub struct TerminalPalette {
    pub fg: Rgba,
    pub bg: Rgba,
    pub cursor: Rgba,
    pub selection_bg: Rgba,
    pub ansi: [Rgba; 16],
}

impl TerminalPalette {
    pub fn dark() -> Self {
        Self {
            fg: Rgba::rgb(0xe6, 0xed, 0xf3),
            bg: Rgba::rgb(0x0f, 0x12, 0x18),
            cursor: Rgba::rgb(0x38, 0xbd, 0xf8),
            selection_bg: Rgba::new(0x38, 0xbd, 0xf8, 0x55),
            ansi: [
                Rgba::rgb(0x1e, 0x24, 0x30), // Black
                Rgba::rgb(0xf8, 0x71, 0x71), // Red
                Rgba::rgb(0x4a, 0xde, 0x80), // Green
                Rgba::rgb(0xfb, 0xbf, 0x24), // Yellow
                Rgba::rgb(0x60, 0xa5, 0xfa), // Blue
                Rgba::rgb(0xc0, 0x84, 0xfc), // Magenta
                Rgba::rgb(0x38, 0xbd, 0xf8), // Cyan
                Rgba::rgb(0xd1, 0xd5, 0xdb), // White
                Rgba::rgb(0x6e, 0x77, 0x81), // BrightBlack
                Rgba::rgb(0xfc, 0xa5, 0xa5), // BrightRed
                Rgba::rgb(0x86, 0xef, 0xac), // BrightGreen
                Rgba::rgb(0xfd, 0xe0, 0x47), // BrightYellow
                Rgba::rgb(0x93, 0xc5, 0xfd), // BrightBlue
                Rgba::rgb(0xd8, 0xb4, 0xfe), // BrightMagenta
                Rgba::rgb(0x7d, 0xd3, 0xfc), // BrightCyan
                Rgba::rgb(0xf9, 0xfa, 0xfb), // BrightWhite
            ],
        }
    }

    pub fn light() -> Self {
        Self {
            fg: Rgba::rgb(0x11, 0x18, 0x27),
            bg: Rgba::rgb(0xfa, 0xfa, 0xfa),
            cursor: Rgba::rgb(0x02, 0x84, 0xc7),
            selection_bg: Rgba::new(0x02, 0x84, 0xc7, 0x40),
            ansi: [
                Rgba::rgb(0x1f, 0x29, 0x37),
                Rgba::rgb(0xdc, 0x26, 0x26),
                Rgba::rgb(0x15, 0x80, 0x3d),
                Rgba::rgb(0xb4, 0x53, 0x09),
                Rgba::rgb(0x25, 0x63, 0xeb),
                Rgba::rgb(0x93, 0x33, 0xea),
                Rgba::rgb(0x02, 0x84, 0xc7),
                Rgba::rgb(0x6b, 0x72, 0x80),
                Rgba::rgb(0x4b, 0x55, 0x63),
                Rgba::rgb(0xef, 0x44, 0x44),
                Rgba::rgb(0x16, 0xa3, 0x4a),
                Rgba::rgb(0xd9, 0x77, 0x06),
                Rgba::rgb(0x3b, 0x82, 0xf6),
                Rgba::rgb(0xa8, 0x55, 0xf7),
                Rgba::rgb(0x0e, 0xa5, 0xe9),
                Rgba::rgb(0x11, 0x18, 0x27),
            ],
        }
    }

    pub fn resolve(&self, color: Color) -> Rgba {
        match color {
            Color::Spec(rgb) => Rgba::rgb(rgb.r, rgb.g, rgb.b),
            Color::Named(named) => match named {
                NamedColor::Black | NamedColor::DimBlack => self.ansi[0],
                NamedColor::Red | NamedColor::DimRed => self.ansi[1],
                NamedColor::Green | NamedColor::DimGreen => self.ansi[2],
                NamedColor::Yellow | NamedColor::DimYellow => self.ansi[3],
                NamedColor::Blue | NamedColor::DimBlue => self.ansi[4],
                NamedColor::Magenta | NamedColor::DimMagenta => self.ansi[5],
                NamedColor::Cyan | NamedColor::DimCyan => self.ansi[6],
                NamedColor::White | NamedColor::DimWhite => self.ansi[7],
                NamedColor::BrightBlack => self.ansi[8],
                NamedColor::BrightRed => self.ansi[9],
                NamedColor::BrightGreen => self.ansi[10],
                NamedColor::BrightYellow => self.ansi[11],
                NamedColor::BrightBlue => self.ansi[12],
                NamedColor::BrightMagenta => self.ansi[13],
                NamedColor::BrightCyan => self.ansi[14],
                NamedColor::BrightWhite => self.ansi[15],
                NamedColor::Foreground | NamedColor::BrightForeground | NamedColor::DimForeground => {
                    self.fg
                }
                NamedColor::Background => self.bg,
                NamedColor::Cursor => self.cursor,
            },
            Color::Indexed(idx) => self.resolve_indexed(idx),
        }
    }

    fn resolve_indexed(&self, idx: u8) -> Rgba {
        if idx < 16 {
            return self.ansi[usize::from(idx)];
        }
        if idx >= 232 {
            let v = 8 + (idx - 232).saturating_mul(10);
            return Rgba::rgb(v, v, v);
        }
        let n = idx - 16;
        let r_i = n / 36;
        let g_i = (n % 36) / 6;
        let b_i = n % 6;
        let map = |v: u8| if v == 0 { 0 } else { 55 + v * 40 };
        Rgba::rgb(map(r_i), map(g_i), map(b_i))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_named_indexed_and_truecolor() {
        let pal = TerminalPalette::dark();
        assert_eq!(pal.resolve(Color::Named(NamedColor::Foreground)), pal.fg);
        assert_eq!(pal.resolve(Color::Indexed(232)), Rgba::rgb(8, 8, 8));
        assert_eq!(
            pal.resolve(Color::Spec(alacritty_terminal::vte::ansi::Rgb {
                r: 12,
                g: 34,
                b: 56
            })),
            Rgba::rgb(12, 34, 56)
        );
    }
}
