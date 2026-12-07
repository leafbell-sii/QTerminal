use std::collections::{HashMap, VecDeque};
use std::ffi::c_void;
use std::mem::size_of;
use std::path::Path;
use std::sync::Mutex;

use qterminal_core::IconPort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult};
use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
};
use windows::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_NORMAL, FILE_FLAGS_AND_ATTRIBUTES,
};
use windows::Win32::UI::Shell::{
    SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_SMALLICON,
    SHGFI_USEFILEATTRIBUTES,
};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

use super::error_map::encode_wide;

const ICON_CACHE_CAPACITY: usize = 512;

struct LruCache<K, V> {
    capacity: usize,
    map: HashMap<K, V>,
    order: VecDeque<K>,
}

impl<K: Eq + std::hash::Hash + Clone, V: Clone> LruCache<K, V> {
    fn new(capacity: usize) -> Self {
        Self {
            capacity,
            map: HashMap::with_capacity(capacity),
            order: VecDeque::with_capacity(capacity),
        }
    }

    fn get(&mut self, key: &K) -> Option<V> {
        let value = self.map.get(key)?.clone();
        self.touch(key);
        Some(value)
    }

    fn insert(&mut self, key: K, value: V) {
        if self.map.contains_key(&key) {
            self.map.insert(key.clone(), value);
            self.touch(&key);
            return;
        }
        if self.map.len() >= self.capacity {
            if let Some(oldest) = self.order.pop_front() {
                self.map.remove(&oldest);
            }
        }
        self.order.push_back(key.clone());
        self.map.insert(key, value);
    }

    fn touch(&mut self, key: &K) {
        if let Some(pos) = self.order.iter().position(|k| k == key) {
            self.order.remove(pos);
        }
        self.order.push_back(key.clone());
    }
}

struct IconGuard(HICON);
impl Drop for IconGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            #[allow(unsafe_code)]
            unsafe {
                let _ = DestroyIcon(self.0);
            }
        }
    }
}

struct BitmapGuard(HBITMAP);
impl Drop for BitmapGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            #[allow(unsafe_code)]
            unsafe {
                let _ = DeleteObject(HGDIOBJ(self.0.0));
            }
        }
    }
}

struct DcGuard(HDC);
impl Drop for DcGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            #[allow(unsafe_code)]
            unsafe {
                let _ = DeleteDC(self.0);
            }
        }
    }
}

pub struct IconCacheAdapter {
    cache: Mutex<LruCache<(String, u32), Vec<u8>>>,
}

impl Default for IconCacheAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl IconCacheAdapter {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(LruCache::new(ICON_CACHE_CAPACITY)),
        }
    }

    fn extract_icon_png(icon_key: &str, size: u32) -> AppResult<Vec<u8>> {
        let size_flag = if size <= 16 {
            SHGFI_SMALLICON
        } else {
            SHGFI_LARGEICON
        };

        let (target_str, attrs, flags) = if icon_key == "dir" {
            (
                "folder".to_string(),
                FILE_ATTRIBUTE_DIRECTORY,
                SHGFI_ICON | size_flag | SHGFI_USEFILEATTRIBUTES,
            )
        } else if let Some(ext) = icon_key.strip_prefix("ext:") {
            let clean_ext: String = ext
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            let dummy = if clean_ext.is_empty() {
                "file".to_string()
            } else {
                format!("file.{clean_ext}")
            };
            (
                dummy,
                FILE_ATTRIBUTE_NORMAL,
                SHGFI_ICON | size_flag | SHGFI_USEFILEATTRIBUTES,
            )
        } else if let Some(file_path) = icon_key.strip_prefix("file:") {
            if Path::new(file_path).exists() {
                (
                    file_path.to_string(),
                    FILE_FLAGS_AND_ATTRIBUTES(0),
                    SHGFI_ICON | size_flag,
                )
            } else {
                (
                    "file.exe".to_string(),
                    FILE_ATTRIBUTE_NORMAL,
                    SHGFI_ICON | size_flag | SHGFI_USEFILEATTRIBUTES,
                )
            }
        } else {
            (
                "file".to_string(),
                FILE_ATTRIBUTE_NORMAL,
                SHGFI_ICON | size_flag | SHGFI_USEFILEATTRIBUTES,
            )
        };

        let wide = encode_wide(&target_str);
        let mut shfi = SHFILEINFOW::default();
        #[allow(unsafe_code)]
        let res = unsafe {
            SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                attrs,
                Some(&mut shfi),
                size_of::<SHFILEINFOW>() as u32,
                flags,
            )
        };

        if res == 0 || shfi.hIcon.is_invalid() {
            return Err(
                AppError::new(AppErrorCode::NotFound, "error.notFound")
                    .with_param("path", icon_key)
                    .with_detail("SHGetFileInfoW returned no icon"),
            );
        }

        // Always destroy HICON on scope exit to prevent GDI handle leaks.
        let _icon_guard = IconGuard(shfi.hIcon);
        hicon_to_png(shfi.hIcon)
    }
}

fn hicon_to_png(hicon: HICON) -> AppResult<Vec<u8>> {
    let mut icon_info = ICONINFO::default();
    #[allow(unsafe_code)]
    unsafe {
        GetIconInfo(hicon, &mut icon_info).map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError").with_detail(e.to_string())
        })?;
    }

    let _color_guard = BitmapGuard(icon_info.hbmColor);
    let _mask_guard = BitmapGuard(icon_info.hbmMask);

    let bitmap_handle = if !icon_info.hbmColor.is_invalid() {
        icon_info.hbmColor
    } else {
        icon_info.hbmMask
    };

    let mut bmp = BITMAP::default();
    #[allow(unsafe_code)]
    let got_obj = unsafe {
        GetObjectW(
            HGDIOBJ(bitmap_handle.0),
            size_of::<BITMAP>() as i32,
            Some(&mut bmp as *mut BITMAP as *mut c_void),
        )
    };
    if got_obj == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
        return Err(
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("GetObjectW failed on icon bitmap"),
        );
    }

    let width = bmp.bmWidth as u32;
    let height = bmp.bmHeight as u32;

    #[allow(unsafe_code)]
    let hdc = unsafe { CreateCompatibleDC(None) };
    if hdc.is_invalid() {
        return Err(
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("CreateCompatibleDC failed"),
        );
    }
    let _dc_guard = DcGuard(hdc);

    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // top-down DIB
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let mut bgra = vec![0u8; (width * height * 4) as usize];
    #[allow(unsafe_code)]
    let lines = unsafe {
        GetDIBits(
            hdc,
            bitmap_handle,
            0,
            height,
            Some(bgra.as_mut_ptr() as *mut c_void),
            &mut bmi,
            DIB_RGB_COLORS,
        )
    };
    if lines == 0 {
        return Err(
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_detail("GetDIBits failed"),
        );
    }

    // Convert BGRA -> RGBA.
    let mut has_alpha = false;
    let (pixels, _) = bgra.as_chunks_mut::<4>();
    for chunk in pixels.iter_mut() {
        chunk.swap(0, 2);
        if chunk[3] != 0 {
            has_alpha = true;
        }
    }
    if !has_alpha {
        for chunk in pixels.iter_mut() {
            chunk[3] = 255;
        }
    }

    let mut png_bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError").with_detail(e.to_string())
        })?;
        writer.write_image_data(&bgra).map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError").with_detail(e.to_string())
        })?;
    }

    Ok(png_bytes)
}

impl IconPort for IconCacheAdapter {
    fn get_icon_png(&self, icon_key: &str, size: u32) -> AppResult<Vec<u8>> {
        let normalized_size = if size <= 16 { 16 } else { 32 };
        let cache_key = (icon_key.to_string(), normalized_size);

        if let Ok(mut guard) = self.cache.lock() {
            if let Some(hit) = guard.get(&cache_key) {
                return Ok(hit);
            }
        }

        let png = Self::extract_icon_png(icon_key, normalized_size)?;
        if let Ok(mut guard) = self.cache.lock() {
            guard.insert(cache_key, png.clone());
        }
        Ok(png)
    }
}
