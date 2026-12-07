#![allow(unsafe_code)]

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::sync::Arc;
use std::thread;

use windows::core::PCWSTR;
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_IO_PENDING, GENERIC_READ, GENERIC_WRITE, HANDLE,
};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, FILE_SHARE_NONE, OPEN_EXISTING,
};
use windows::Win32::System::IO::{GetOverlappedResult, OVERLAPPED};
use windows::Win32::System::Threading::{
    CreateEventW, OpenProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE,
};

pub struct OwnedHandle(HANDLE);

// SAFETY: Win32 kernel HANDLEs are process-wide and safe to share with overlapped I/O.
unsafe impl Send for OwnedHandle {}
unsafe impl Sync for OwnedHandle {}

impl OwnedHandle {
    pub fn raw(&self) -> HANDLE {
        self.0
    }
}

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        if !self.0.is_invalid() && !self.0 .0.is_null() {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}

pub struct OverlappedPipeIo {
    handle: Arc<OwnedHandle>,
    event: OwnedHandle,
}

impl OverlappedPipeIo {
    pub fn new(handle: Arc<OwnedHandle>) -> io::Result<Self> {
        let ev = unsafe { CreateEventW(None, true, false, PCWSTR::null()) }
            .map_err(|e| io::Error::other(e.to_string()))?;
        Ok(Self {
            handle,
            event: OwnedHandle(ev),
        })
    }
}

impl Read for OverlappedPipeIo {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        let mut overlapped = OVERLAPPED {
            hEvent: self.event.raw(),
            ..Default::default()
        };
        let mut read_bytes = 0u32;
        let res = unsafe {
            ReadFile(
                self.handle.raw(),
                Some(buf),
                Some(&mut read_bytes),
                Some(&mut overlapped),
            )
        };
        match res {
            Ok(()) => Ok(read_bytes as usize),
            Err(err) => {
                if unsafe { GetLastError() } == ERROR_IO_PENDING {
                    let mut transferred = 0u32;
                    unsafe {
                        GetOverlappedResult(self.handle.raw(), &overlapped, &mut transferred, true)
                    }
                    .map_err(|e| io::Error::new(io::ErrorKind::BrokenPipe, e.to_string()))?;
                    Ok(transferred as usize)
                } else {
                    Err(io::Error::new(io::ErrorKind::BrokenPipe, err.to_string()))
                }
            }
        }
    }
}

impl Write for OverlappedPipeIo {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        let mut overlapped = OVERLAPPED {
            hEvent: self.event.raw(),
            ..Default::default()
        };
        let mut written = 0u32;
        let res = unsafe {
            WriteFile(
                self.handle.raw(),
                Some(buf),
                Some(&mut written),
                Some(&mut overlapped),
            )
        };
        match res {
            Ok(()) => Ok(written as usize),
            Err(err) => {
                if unsafe { GetLastError() } == ERROR_IO_PENDING {
                    let mut transferred = 0u32;
                    unsafe {
                        GetOverlappedResult(self.handle.raw(), &overlapped, &mut transferred, true)
                    }
                    .map_err(|e| io::Error::new(io::ErrorKind::BrokenPipe, e.to_string()))?;
                    Ok(transferred as usize)
                } else {
                    Err(io::Error::new(io::ErrorKind::BrokenPipe, err.to_string()))
                }
            }
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub fn connect_named_pipe(pipe_name: &str) -> io::Result<Arc<OwnedHandle>> {
    let mut wide: Vec<u16> = OsStr::new(pipe_name).encode_wide().collect();
    wide.push(0);

    let handle = unsafe {
        CreateFileW(
            PCWSTR(wide.as_ptr()),
            GENERIC_READ.0 | GENERIC_WRITE.0,
            FILE_SHARE_NONE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_OVERLAPPED,
            None,
        )
    }
    .map_err(|e| io::Error::new(io::ErrorKind::ConnectionRefused, e.to_string()))?;

    Ok(Arc::new(OwnedHandle(handle)))
}

/// Spawns a background watchdog thread waiting on `parent_pid`.
/// If the parent QTerminal process exits or crashes, `on_parent_exit` runs and the helper exits.
pub fn spawn_parent_watchdog<F>(parent_pid: u32, on_parent_exit: F)
where
    F: FnOnce() + Send + 'static,
{
    let _ = thread::Builder::new()
        .name("qterminal-helper-watchdog".to_string())
        .spawn(move || {
            let Ok(handle) = (unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, parent_pid) }) else {
                on_parent_exit();
                std::process::exit(0);
            };
            let guard = OwnedHandle(handle);
            unsafe {
                let _ = WaitForSingleObject(guard.raw(), INFINITE);
            }
            on_parent_exit();
            std::process::exit(0);
        });
}
