use std::collections::HashMap;

use qterminal_core::ExplorerService;
use slint::{Image, Rgba8Pixel, SharedPixelBuffer};

const MAX_CACHED_ICONS: usize = 512;
const DEFAULT_ICON_SIZE: u32 = 16;

/// Decodes Windows OS file icons (`IconCacheAdapter` PNG bytes) into cached `slint::Image`s.
#[derive(Default)]
pub struct IconBridge {
    cache: HashMap<String, Option<Image>>,
}

impl IconBridge {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn resolve(&mut self, service: &ExplorerService, icon_key: &str) -> Option<Image> {
        if icon_key.is_empty() {
            return None;
        }
        if let Some(cached) = self.cache.get(icon_key) {
            return cached.clone();
        }
        if self.cache.len() >= MAX_CACHED_ICONS {
            self.cache.clear();
        }
        let decoded = service
            .get_icon_png(icon_key, DEFAULT_ICON_SIZE)
            .ok()
            .and_then(|bytes| decode_png_to_slint_image(&bytes));
        self.cache.insert(icon_key.to_string(), decoded.clone());
        decoded
    }
}

pub fn decode_png_to_slint_image(png_bytes: &[u8]) -> Option<Image> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::ALPHA | png::Transformations::EXPAND);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..info.buffer_size()];
    if info.width == 0 || info.height == 0 {
        return None;
    }

    let mut pixel_buf = SharedPixelBuffer::<Rgba8Pixel>::new(info.width, info.height);
    let dst = pixel_buf.make_mut_bytes();
    match info.color_type {
        png::ColorType::Rgba if dst.len() == bytes.len() => {
            dst.copy_from_slice(bytes);
        }
        png::ColorType::Rgb if dst.len() == (bytes.len() / 3) * 4 => {
            for (i, chunk) in bytes.as_chunks::<3>().0.iter().enumerate() {
                let o = i * 4;
                dst[o] = chunk[0];
                dst[o + 1] = chunk[1];
                dst[o + 2] = chunk[2];
                dst[o + 3] = 255;
            }
        }
        _ => return None,
    }
    Some(Image::from_rgba8(pixel_buf))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_embedded_app_png_to_slint_image() {
        let png_bytes = include_bytes!("../assets/icons/32x32.png");
        let img = decode_png_to_slint_image(png_bytes);
        assert!(img.is_some());
    }
}
