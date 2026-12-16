#![allow(unsafe_code)]

use std::collections::{HashMap, VecDeque};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;

use qterminal_core::ThumbnailPort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult};
use windows::core::PCWSTR;
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
    SIIGBF_RESIZETOFIT,
};

const WORKER_COUNT: usize = 4;
const MAX_CACHE_ENTRIES: usize = 400;
const MAX_CACHE_BYTES: usize = 32 * 1024 * 1024;
const MAX_QUEUE_DEPTH: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct ThumbCacheKey {
    norm_path: String,
    size: u32,
    mtime_ms: i64,
    file_size: u64,
}

struct ByteBoundedLru {
    entries: HashMap<ThumbCacheKey, Vec<u8>>,
    order: VecDeque<ThumbCacheKey>,
    total_bytes: usize,
    max_entries: usize,
    max_bytes: usize,
}

impl ByteBoundedLru {
    fn new(max_entries: usize, max_bytes: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            total_bytes: 0,
            max_entries,
            max_bytes,
        }
    }

    fn get(&mut self, key: &ThumbCacheKey) -> Option<Vec<u8>> {
        let value = self.entries.get(key)?.clone();
        if let Some(pos) = self.order.iter().position(|k| k == key) {
            self.order.remove(pos);
        }
        self.order.push_back(key.clone());
        Some(value)
    }

    fn insert(&mut self, key: ThumbCacheKey, png_bytes: Vec<u8>) {
        if png_bytes.len() > self.max_bytes {
            return;
        }
        if let Some(prev) = self.entries.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(prev.len());
            if let Some(pos) = self.order.iter().position(|k| k == &key) {
                self.order.remove(pos);
            }
        }
        while (self.entries.len() >= self.max_entries
            || self.total_bytes + png_bytes.len() > self.max_bytes)
            && !self.order.is_empty()
        {
            if let Some(oldest) = self.order.pop_front() {
                if let Some(removed) = self.entries.remove(&oldest) {
                    self.total_bytes = self.total_bytes.saturating_sub(removed.len());
                }
            }
        }
        self.total_bytes += png_bytes.len();
        self.entries.insert(key.clone(), png_bytes);
        self.order.push_back(key);
    }
}

struct ThumbJob {
    path: String,
    size: u32,
    reply: mpsc::Sender<AppResult<Vec<u8>>>,
}

/// Windows Explorer-compatible thumbnail & high-res shell icon extractor using
/// `IShellItemImageFactory` on a dedicated COM STA worker pool with byte-bounded LRU caching.
pub struct WinThumbnailAdapter {
    cache: Arc<Mutex<ByteBoundedLru>>,
    tx: mpsc::SyncSender<ThumbJob>,
}

impl WinThumbnailAdapter {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::sync_channel::<ThumbJob>(MAX_QUEUE_DEPTH);
        let shared_rx = Arc::new(Mutex::new(rx));

        for idx in 0..WORKER_COUNT {
            let worker_rx = Arc::clone(&shared_rx);
            let _ = thread::Builder::new()
                .name(format!("qterminal-thumb-sta-{idx}"))
                .spawn(move || {
                    // SAFETY: Initialize COM STA once per worker thread for IShellItemImageFactory.
                    let com_ok = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };
                    loop {
                        let job = {
                            let Ok(guard) = worker_rx.lock() else {
                                break;
                            };
                            guard.recv()
                        };
                        let Ok(job) = job else {
                            break;
                        };
                        let result = extract_shell_thumbnail_png(&job.path, job.size);
                        let _ = job.reply.send(result);
                    }
                    if com_ok {
                        // SAFETY: Matching CoUninitialize for successful CoInitializeEx on this thread.
                        unsafe {
                            CoUninitialize();
                        }
                    }
                });
        }

        Self {
            cache: Arc::new(Mutex::new(ByteBoundedLru::new(
                MAX_CACHE_ENTRIES,
                MAX_CACHE_BYTES,
            ))),
            tx,
        }
    }
}

impl Default for WinThumbnailAdapter {
    fn default() -> Self {
        Self::new()
    }
}

fn clamp_thumbnail_size(size: u32) -> u32 {
    if size <= 96 {
        96
    } else {
        160
    }
}

impl ThumbnailPort for WinThumbnailAdapter {
    fn get_thumbnail_png(
        &self,
        path: &str,
        size: u32,
        mtime_ms: i64,
        file_size: u64,
    ) -> AppResult<Vec<u8>> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err(AppError::new(
                AppErrorCode::InvalidArgument,
                "error.invalidArgument",
            ));
        }

        let clamped_size = clamp_thumbnail_size(size);
        let key = ThumbCacheKey {
            norm_path: trimmed.replace('/', "\\").to_ascii_lowercase(),
            size: clamped_size,
            mtime_ms,
            file_size,
        };

        if let Ok(mut guard) = self.cache.lock() {
            if let Some(hit) = guard.get(&key) {
                return Ok(hit);
            }
        }

        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .try_send(ThumbJob {
                path: trimmed.to_string(),
                size: clamped_size,
                reply: reply_tx,
            })
            .map_err(|_| {
                AppError::new(AppErrorCode::IoError, "error.ioError")
                    .with_detail("Thumbnail worker queue saturated")
            })?;

        let png_bytes = reply_rx.recv().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("Thumbnail worker disconnected")
        })??;

        if let Ok(mut guard) = self.cache.lock() {
            guard.insert(key, png_bytes.clone());
        }
        Ok(png_bytes)
    }
}

fn extract_shell_thumbnail_png(path: &str, size: u32) -> AppResult<Vec<u8>> {
    let wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // SAFETY: Caller runs on COM STA thread; `wide` is NUL-terminated UTF-16.
    let factory: IShellItemImageFactory =
        unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }.map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail(format!("SHCreateItemFromParsingName failed: {e}"))
        })?;

    let target = SIZE {
        cx: size as i32,
        cy: size as i32,
    };

    // Prefer Explorer thumbnail preview; fall back to high-res shell icon if no thumbnail handler exists.
    let hbitmap = unsafe {
        factory
            .GetImage(target, SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK)
            .or_else(|_| factory.GetImage(target, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK))
    }
    .map_err(|e| {
        AppError::new(AppErrorCode::IoError, "error.ioError")
            .with_detail(format!("IShellItemImageFactory::GetImage failed: {e}"))
    })?;

    let result = hbitmap_to_png(hbitmap);
    // SAFETY: We own the HBITMAP returned by GetImage and must free it.
    unsafe {
        let _ = DeleteObject(hbitmap.into());
    }
    result
}

fn hbitmap_to_png(hbitmap: HBITMAP) -> AppResult<Vec<u8>> {
    // SAFETY: Standard GDI DIB readout into an owned Vec<u8> buffer.
    unsafe {
        let mut bm = BITMAP::default();
        let got = GetObjectW(
            hbitmap.into(),
            std::mem::size_of::<BITMAP>() as i32,
            Some((&mut bm as *mut BITMAP).cast()),
        );
        if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
            return Err(AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("Invalid thumbnail HBITMAP dimensions"));
        }

        let width = bm.bmWidth as u32;
        let height = bm.bmHeight as u32;
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32), // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let pixel_bytes = (width as usize)
            .checked_mul(height as usize)
            .and_then(|px| px.checked_mul(4))
            .ok_or_else(|| AppError::new(AppErrorCode::IoError, "error.ioError"))?;
        let mut bgra = vec![0u8; pixel_bytes];

        let hdc = CreateCompatibleDC(None);
        if hdc.is_invalid() {
            return Err(AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("CreateCompatibleDC failed"));
        }

        let lines = GetDIBits(
            hdc,
            hbitmap,
            0,
            height,
            Some(bgra.as_mut_ptr().cast()),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        let _ = DeleteDC(hdc);
        if lines == 0 {
            return Err(AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("GetDIBits failed for thumbnail"));
        }

        // Convert BGRA to RGBA; if all alpha values are 0 (opaque BMP thumbnails), set alpha to 255.
        let (pixels, _) = bgra.as_chunks::<4>();
        let any_alpha = pixels.iter().any(|px| px[3] != 0);
        let mut rgba = Vec::with_capacity(bgra.len());
        for px in pixels {
            let a = if any_alpha { px[3] } else { 255 };
            rgba.push(px[2]);
            rgba.push(px[1]);
            rgba.push(px[0]);
            rgba.push(a);
        }

        let mut png_out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_out, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().map_err(|e| {
                AppError::new(AppErrorCode::IoError, "error.ioError").with_detail(e.to_string())
            })?;
            writer.write_image_data(&rgba).map_err(|e| {
                AppError::new(AppErrorCode::IoError, "error.ioError").with_detail(e.to_string())
            })?;
        }
        Ok(png_out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_bounded_lru_evicts_oldest_entries_when_exceeding_byte_budget() {
        let mut cache = ByteBoundedLru::new(10, 100);
        let k1 = ThumbCacheKey {
            norm_path: "c:\\a.png".into(),
            size: 96,
            mtime_ms: 1,
            file_size: 10,
        };
        let k2 = ThumbCacheKey {
            norm_path: "c:\\b.png".into(),
            size: 96,
            mtime_ms: 1,
            file_size: 10,
        };
        let k3 = ThumbCacheKey {
            norm_path: "c:\\c.png".into(),
            size: 96,
            mtime_ms: 1,
            file_size: 10,
        };
        cache.insert(k1.clone(), vec![1u8; 60]);
        cache.insert(k2.clone(), vec![2u8; 60]);
        assert!(cache.get(&k1).is_none());
        assert!(cache.get(&k2).is_some());
        cache.insert(k3.clone(), vec![3u8; 40]);
        assert!(cache.get(&k2).is_some());
        assert!(cache.get(&k3).is_some());
        assert_eq!(cache.total_bytes, 100);
    }

    #[test]
    fn extracts_png_thumbnail_for_existing_windows_directory() {
        let adapter = WinThumbnailAdapter::new();
        let bytes = adapter
            .get_thumbnail_png(r"C:\Windows", 96, 0, 0)
            .expect("should extract shell image for C:\\Windows");
        assert!(bytes.starts_with(&[137, 80, 78, 71]));
    }
}
