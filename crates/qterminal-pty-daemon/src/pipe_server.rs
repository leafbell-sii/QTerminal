#![allow(unsafe_code)]

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::sync::Arc;

use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_ALREADY_EXISTS, ERROR_IO_PENDING,
    ERROR_PIPE_CONNECTED, HANDLE, HLOCAL, INVALID_HANDLE_VALUE,
};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{
    GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY,
    TOKEN_USER,
};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
    FILE_SHARE_NONE, OPEN_EXISTING, PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, TerminateJobObject,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeClientProcessId,
    PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows::Win32::System::Threading::{
    CreateEventW, CreateMutexW, GetCurrentProcess, OpenProcess, OpenProcessToken,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
};

pub struct OwnedHandle(HANDLE);

// SAFETY: Win32 kernel HANDLEs are process-wide and safe to share with synchronized/overlapped I/O.
unsafe impl Send for OwnedHandle {}
unsafe impl Sync for OwnedHandle {}

impl OwnedHandle {
    pub fn raw(&self) -> HANDLE {
        self.0
    }

    pub fn cancel_io(&self) {
        unsafe {
            let _ = CancelIoEx(self.0, None);
        }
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

/// Acquires a named local mutex to guarantee a single daemon per data directory.
/// Returns `Ok(None)` if another daemon instance already holds the mutex.
pub fn acquire_single_instance_mutex(mutex_name: &str) -> io::Result<Option<OwnedHandle>> {
    let wide = to_wide_null(mutex_name);
    let handle = unsafe { CreateMutexW(None, true, PCWSTR(wide.as_ptr())) }
        .map_err(|e| io::Error::other(format!("CreateMutexW failed: {e}")))?;
    let last = unsafe { GetLastError() };
    if last == ERROR_ALREADY_EXISTS {
        unsafe {
            let _ = CloseHandle(handle);
        }
        return Ok(None);
    }
    Ok(Some(OwnedHandle(handle)))
}

pub fn create_daemon_named_pipe(pipe_name: &str, enforce_dacl: bool) -> io::Result<OwnedHandle> {
    let pipe_wide = to_wide_null(pipe_name);
    let mut sd = PSECURITY_DESCRIPTOR::default();

    let sa_opt = if enforce_dacl {
        let user_sid = current_process_user_sid()?;
        let sddl = format!("D:P(A;;GA;;;{user_sid})");
        let sddl_wide = to_wide_null(&sddl);
        unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                PCWSTR(sddl_wide.as_ptr()),
                SDDL_REVISION_1,
                &mut sd,
                None,
            )
        }
        .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;

        Some(SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: sd.0,
            bInheritHandle: false.into(),
        })
    } else {
        None
    };

    let handle = unsafe {
        CreateNamedPipeW(
            PCWSTR(pipe_wide.as_ptr()),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            16,
            65536,
            65536,
            0,
            sa_opt.as_ref().map(|sa| sa as *const SECURITY_ATTRIBUTES),
        )
    };

    if !sd.0.is_null() {
        unsafe {
            let _ = LocalFree(Some(HLOCAL(sd.0)));
        }
    }

    if handle == INVALID_HANDLE_VALUE || handle.is_invalid() {
        return Err(io::Error::other("CreateNamedPipeW returned INVALID_HANDLE_VALUE"));
    }

    Ok(OwnedHandle(handle))
}

pub fn accept_pipe_client(pipe: &OwnedHandle) -> io::Result<()> {
    let ev = unsafe { CreateEventW(None, true, false, PCWSTR::null()) }
        .map_err(|e| io::Error::other(e.to_string()))?;
    let ev_guard = OwnedHandle(ev);

    let mut overlapped = OVERLAPPED {
        hEvent: ev_guard.raw(),
        ..Default::default()
    };

    let res = unsafe { ConnectNamedPipe(pipe.raw(), Some(&mut overlapped)) };
    if let Err(err) = res {
        let last = unsafe { GetLastError() };
        if last == ERROR_PIPE_CONNECTED {
            return Ok(());
        }
        if last == ERROR_IO_PENDING {
            let mut transferred = 0u32;
            unsafe { GetOverlappedResult(pipe.raw(), &overlapped, &mut transferred, true) }
                .map_err(|e| io::Error::new(io::ErrorKind::BrokenPipe, e.to_string()))?;
            return Ok(());
        }
        return Err(io::Error::other(format!("ConnectNamedPipe failed: {err}")));
    }
    Ok(())
}

pub fn verify_client_same_user(pipe: &OwnedHandle) -> io::Result<u32> {
    let mut client_pid: u32 = 0;
    unsafe { GetNamedPipeClientProcessId(pipe.raw(), &mut client_pid) }
        .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;

    let proc_handle =
        unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, client_pid) }
            .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;
    let proc_guard = OwnedHandle(proc_handle);

    let my_sid = current_process_user_sid()?;
    let client_sid = process_user_sid(proc_guard.raw())?;
    if !my_sid.eq_ignore_ascii_case(&client_sid) {
        disconnect_pipe(pipe);
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Daemon client SID mismatch",
        ));
    }

    Ok(client_pid)
}

pub fn disconnect_pipe(pipe: &OwnedHandle) {
    unsafe {
        let _ = DisconnectNamedPipe(pipe.raw());
    }
}

pub fn connect_daemon_pipe(pipe_name: &str) -> io::Result<OwnedHandle> {
    let wide = to_wide_null(pipe_name);
    let handle = unsafe {
        CreateFileW(
            PCWSTR(wide.as_ptr()),
            FILE_GENERIC_READ.0 | FILE_GENERIC_WRITE.0,
            FILE_SHARE_NONE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_OVERLAPPED,
            None,
        )
    }
    .map_err(|e| io::Error::other(format!("Failed to connect to daemon pipe: {e}")))?;

    if handle == INVALID_HANDLE_VALUE || handle.is_invalid() {
        return Err(io::Error::other("CreateFileW returned INVALID_HANDLE_VALUE"));
    }
    Ok(OwnedHandle(handle))
}

/// Assigns a spawned shell PID to a dedicated Job Object so explicit `kill`
/// terminates the entire child process tree cleanly.
pub fn assign_pid_to_job(pid: u32) -> Option<OwnedHandle> {
    if pid == 0 {
        return None;
    }
    let job = unsafe { CreateJobObjectW(None, PCWSTR::null()) }.ok()?;
    let job_guard = OwnedHandle(job);

    let proc_handle =
        unsafe { OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid) }.ok()?;
    let proc_guard = OwnedHandle(proc_handle);

    unsafe { AssignProcessToJobObject(job_guard.raw(), proc_guard.raw()) }.ok()?;
    Some(job_guard)
}

pub fn terminate_job(job: &OwnedHandle) {
    unsafe {
        let _ = TerminateJobObject(job.raw(), 1);
    }
}

fn current_process_user_sid() -> io::Result<String> {
    process_user_sid(unsafe { GetCurrentProcess() })
}

fn process_user_sid(process: HANDLE) -> io::Result<String> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) }
        .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;
    let token_guard = OwnedHandle(token);

    let mut needed = 0u32;
    let _ = unsafe { GetTokenInformation(token_guard.raw(), TokenUser, None, 0, &mut needed) };
    let mut buf = vec![0u8; needed as usize];
    unsafe {
        GetTokenInformation(
            token_guard.raw(),
            TokenUser,
            Some(buf.as_mut_ptr().cast()),
            needed,
            &mut needed,
        )
    }
    .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;

    let token_user = unsafe { &*(buf.as_ptr().cast::<TOKEN_USER>()) };
    let mut sid_pwstr = PWSTR::null();
    unsafe { ConvertSidToStringSidW(token_user.User.Sid, &mut sid_pwstr) }
        .map_err(|e| io::Error::new(io::ErrorKind::PermissionDenied, e.to_string()))?;
    let sid_str = unsafe { sid_pwstr.to_string() }.unwrap_or_default();
    unsafe {
        let _ = LocalFree(Some(HLOCAL(sid_pwstr.0.cast())));
    }
    Ok(sid_str)
}

fn to_wide_null(s: &str) -> Vec<u16> {
    let mut v: Vec<u16> = OsStr::new(s).encode_wide().collect();
    v.push(0);
    v
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn creates_daemon_named_pipe_with_dacl() {
        let pipe_name = format!(r"\\.\pipe\qt-daemon-unit-{}", std::process::id());
        let _pipe = create_daemon_named_pipe(&pipe_name, true).unwrap();
    }
}
