use std::mem::size_of;
use std::ptr::copy_nonoverlapping;

use qterminal_core::ClipboardPort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult, ClipboardFileEffect, ClipboardFiles};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{
    GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
};
use windows::Win32::UI::Shell::{DragQueryFileW, DROPFILES, HDROP};

use super::error_map::encode_wide;

const CF_HDROP: u32 = 15;
const DROPEFFECT_COPY: u32 = 1;
const DROPEFFECT_MOVE: u32 = 2;

#[derive(Debug, Default)]
pub struct WinClipboardAdapter;

impl WinClipboardAdapter {
    pub fn new() -> Self {
        Self
    }

    fn preferred_drop_effect_format() -> u32 {
        let wide = encode_wide("Preferred DropEffect");
        #[allow(unsafe_code)]
        unsafe {
            RegisterClipboardFormatW(PCWSTR(wide.as_ptr()))
        }
    }
}

struct ClipboardGuard;

impl ClipboardGuard {
    fn open() -> AppResult<Self> {
        #[allow(unsafe_code)]
        let opened = unsafe { OpenClipboard(None) };
        if opened.is_err() {
            return Err(AppError::new(
                AppErrorCode::ClipboardError,
                "error.clipboardError",
            ));
        }
        Ok(Self)
    }
}

impl Drop for ClipboardGuard {
    fn drop(&mut self) {
        #[allow(unsafe_code)]
        unsafe {
            let _ = CloseClipboard();
        }
    }
}

fn clipboard_err(detail: impl Into<String>) -> AppError {
    AppError::new(AppErrorCode::ClipboardError, "error.clipboardError").with_detail(detail)
}

impl ClipboardPort for WinClipboardAdapter {
    fn set_files(&self, paths: &[String], effect: ClipboardFileEffect) -> AppResult<()> {
        if paths.is_empty() {
            return Ok(());
        }

        let _guard = ClipboardGuard::open()?;
        #[allow(unsafe_code)]
        unsafe {
            EmptyClipboard().map_err(|e| clipboard_err(e.to_string()))?;
        }

        // Build UTF-16 double-null-terminated file list for CF_HDROP.
        let mut wide_list: Vec<u16> = Vec::new();
        for p in paths {
            wide_list.extend(p.encode_utf16());
            wide_list.push(0);
        }
        wide_list.push(0);

        let drop_size = size_of::<DROPFILES>() + wide_list.len() * size_of::<u16>();

        #[allow(unsafe_code)]
        unsafe {
            let hglobal = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, drop_size)
                .map_err(|e| clipboard_err(e.to_string()))?;
            let ptr = GlobalLock(hglobal) as *mut u8;
            if ptr.is_null() {
                let _ = GlobalFree(Some(hglobal));
                return Err(clipboard_err("GlobalLock failed for CF_HDROP"));
            }

            let header = ptr as *mut DROPFILES;
            (*header).pFiles = size_of::<DROPFILES>() as u32;
            (*header).fWide = true.into();

            let dest_chars = ptr.add(size_of::<DROPFILES>()) as *mut u16;
            copy_nonoverlapping(wide_list.as_ptr(), dest_chars, wide_list.len());
            let _ = GlobalUnlock(hglobal);

            if SetClipboardData(CF_HDROP, Some(HANDLE(hglobal.0))).is_err() {
                let _ = GlobalFree(Some(hglobal));
                return Err(clipboard_err("SetClipboardData(CF_HDROP) failed"));
            }

            // Write Preferred DropEffect (DROPEFFECT_COPY = 1, DROPEFFECT_MOVE = 2).
            let effect_fmt = Self::preferred_drop_effect_format();
            if effect_fmt != 0 {
                let effect_val: u32 = match effect {
                    ClipboardFileEffect::Copy => DROPEFFECT_COPY,
                    ClipboardFileEffect::Cut => DROPEFFECT_MOVE,
                };
                let eff_global = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, size_of::<u32>())
                    .map_err(|e| clipboard_err(e.to_string()))?;
                let eff_ptr = GlobalLock(eff_global) as *mut u32;
                if eff_ptr.is_null() {
                    let _ = GlobalFree(Some(eff_global));
                    return Err(clipboard_err("GlobalLock failed for DropEffect"));
                }
                *eff_ptr = effect_val;
                let _ = GlobalUnlock(eff_global);

                if SetClipboardData(effect_fmt, Some(HANDLE(eff_global.0))).is_err() {
                    let _ = GlobalFree(Some(eff_global));
                    return Err(clipboard_err("SetClipboardData(DropEffect) failed"));
                }
            }
        }

        Ok(())
    }

    fn get_files(&self) -> AppResult<Option<ClipboardFiles>> {
        #[allow(unsafe_code)]
        let available = unsafe { IsClipboardFormatAvailable(CF_HDROP).is_ok() };
        if !available {
            return Ok(None);
        }

        let _guard = ClipboardGuard::open()?;
        #[allow(unsafe_code)]
        let handle = unsafe {
            GetClipboardData(CF_HDROP).map_err(|e| clipboard_err(e.to_string()))?
        };
        let hdrop = HDROP(handle.0);

        #[allow(unsafe_code)]
        let count = unsafe { DragQueryFileW(hdrop, u32::MAX, None) };
        if count == 0 {
            return Ok(None);
        }

        let mut paths = Vec::with_capacity(count as usize);
        for idx in 0..count {
            #[allow(unsafe_code)]
            let len = unsafe { DragQueryFileW(hdrop, idx, None) };
            let mut buf = vec![0u16; (len + 1) as usize];
            #[allow(unsafe_code)]
            unsafe {
                DragQueryFileW(hdrop, idx, Some(&mut buf));
            }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            if !path.is_empty() {
                paths.push(path);
            }
        }

        let mut effect = ClipboardFileEffect::Copy;
        let effect_fmt = Self::preferred_drop_effect_format();
        if effect_fmt != 0 {
            #[allow(unsafe_code)]
            if let Ok(eff_handle) = unsafe { GetClipboardData(effect_fmt) } {
                let hglobal = HGLOBAL(eff_handle.0);
                #[allow(unsafe_code)]
                unsafe {
                    let ptr = GlobalLock(hglobal) as *const u32;
                    if !ptr.is_null() {
                        let raw_effect = *ptr;
                        if (raw_effect & DROPEFFECT_MOVE) != 0 {
                            effect = ClipboardFileEffect::Cut;
                        }
                        let _ = GlobalUnlock(hglobal);
                    }
                }
            }
        }

        Ok(Some(ClipboardFiles { paths, effect }))
    }
}

impl WinClipboardAdapter {
    pub fn set_text(text: &str) -> bool {
        const CF_UNICODETEXT: u32 = 13;
        let _guard = match ClipboardGuard::open() {
            Ok(g) => g,
            Err(_) => return false,
        };
        #[allow(unsafe_code)]
        if unsafe { EmptyClipboard() }.is_err() {
            return false;
        }
        let mut wide: Vec<u16> = text.encode_utf16().collect();
        wide.push(0);
        let byte_len = wide.len() * std::mem::size_of::<u16>();
        #[allow(unsafe_code)]
        let hglobal = match unsafe { GlobalAlloc(GMEM_MOVEABLE, byte_len) } {
            Ok(h) => h,
            Err(_) => return false,
        };
        #[allow(unsafe_code)]
        unsafe {
            let ptr = GlobalLock(hglobal) as *mut u16;
            if ptr.is_null() {
                return false;
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            let _ = GlobalUnlock(hglobal);
            SetClipboardData(CF_UNICODETEXT, Some(HANDLE(hglobal.0))).is_ok()
        }
    }

    pub fn get_text() -> Option<String> {
        const CF_UNICODETEXT: u32 = 13;
        let _guard = ClipboardGuard::open().ok()?;
        #[allow(unsafe_code)]
        let handle = unsafe { GetClipboardData(CF_UNICODETEXT) }.ok()?;
        let hglobal = HGLOBAL(handle.0);
        #[allow(unsafe_code)]
        unsafe {
            let ptr = GlobalLock(hglobal) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(hglobal);
            Some(text)
        }
    }
}
