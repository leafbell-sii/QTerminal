#![allow(unsafe_code)]

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr;

use qterminal_protocol::{AppError, AppErrorCode, AppResult};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_CANCELLED, ERROR_IO_PENDING,
    ERROR_PIPE_CONNECTED, GENERIC_READ, GENERIC_WRITE, HANDLE, HLOCAL, INVALID_HANDLE_VALUE,
    WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
use windows::Win32::Security::{
    GetTokenInformation, TokenElevation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES,
    TOKEN_ELEVATION, TOKEN_QUERY, TOKEN_USER,
};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, FILE_SHARE_NONE, OPEN_EXISTING,
    PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeClientProcessId,
    PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows::Win32::System::Threading::{
    CreateEventW, GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
    WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

pub struct OwnedHandle(HANDLE);

// SAFETY: Win32 kernel HANDLEs are process-wide and safe to send/share across threads
// when paired with Overlapped I/O or external synchronization.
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

/// Separate read/write views over a single `FILE_FLAG_OVERLAPPED` Named Pipe handle.
/// Because each direction uses its own `OVERLAPPED` + manual-reset event, concurrent
/// reads and writes never deadlock.
pub struct OverlappedPipeIo {
    handle: std::sync::Arc<OwnedHandle>,
    event: OwnedHandle,
}

impl OverlappedPipeIo {
    pub fn new(handle: std::sync::Arc<OwnedHandle>) -> io::Result<Self> {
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
        let mut read_bytes: u32 = 0;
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
                    let mut transferred: u32 = 0;
                    unsafe {
                        GetOverlappedResult(
                            self.handle.raw(),
                            &overlapped,
                            &mut transferred,
                            true,
                        )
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
        let mut written: u32 = 0;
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
                    let mut transferred: u32 = 0;
                    unsafe {
                        GetOverlappedResult(
                            self.handle.raw(),
                            &overlapped,
                            &mut transferred,
                            true,
                        )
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

pub fn generate_pipe_name() -> AppResult<String> {
    let mut bytes = [0u8; 32];
    unsafe { BCryptGenRandom(None, &mut bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }
        .ok()
        .map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail(format!("BCryptGenRandom failed: {e}"))
        })?;

    let mut hex = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(format!(r"\\.\pipe\qterminal-elevated-{hex}"))
}

/// Creates a local Named Pipe. When `enforce_restricted_dacl` is true (always in production),
/// sets a protected DACL allowing ONLY the current user SID and `BUILTIN\Administrators`
/// (`D:P(A;;GA;;;{user_sid})(A;;GA;;;BA)`), denying `Everyone`, `Authenticated Users`, and remote clients.
pub fn create_restricted_named_pipe(
    pipe_name: &str,
    enforce_restricted_dacl: bool,
) -> AppResult<OwnedHandle> {
    let pipe_wide = to_wide_null(pipe_name);

    let mut sd = PSECURITY_DESCRIPTOR::default();
    let sa_opt = if enforce_restricted_dacl {
        let user_sid = current_process_user_sid()?;
        // D:P = Protected DACL; GA = Generic All; BA = BUILTIN\Administrators
        let sddl = format!("D:P(A;;GA;;;{user_sid})(A;;GA;;;BA)");
        let sddl_wide = to_wide_null(&sddl);
        unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                PCWSTR(sddl_wide.as_ptr()),
                SDDL_REVISION_1,
                &mut sd,
                None,
            )
        }
        .map_err(|e| {
            AppError::new(
                AppErrorCode::ElevatedHelperUnavailable,
                "error.elevatedHelperUnavailable",
            )
            .with_detail(format!("Failed to build Named Pipe DACL: {e}"))
        })?;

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
            1,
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
        return Err(AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail("CreateNamedPipeW returned INVALID_HANDLE_VALUE"));
    }

    Ok(OwnedHandle(handle))
}

pub fn wait_for_pipe_client(pipe: &OwnedHandle, timeout_ms: u32) -> AppResult<()> {
    let ev = unsafe { CreateEventW(None, true, false, PCWSTR::null()) }.map_err(|e| {
        AppError::new(AppErrorCode::InternalError, "error.internal")
            .with_detail(format!("CreateEventW failed: {e}"))
    })?;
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
            let wait = unsafe { WaitForSingleObject(ev_guard.raw(), timeout_ms) };
            if wait == WAIT_OBJECT_0 {
                let mut transferred = 0u32;
                unsafe { GetOverlappedResult(pipe.raw(), &overlapped, &mut transferred, false) }
                    .map_err(|e| {
                        AppError::new(
                            AppErrorCode::ElevatedHelperUnavailable,
                            "error.elevatedHelperUnavailable",
                        )
                        .with_detail(format!("ConnectNamedPipe overlapped result failed: {e}"))
                    })?;
                return Ok(());
            }
            pipe.cancel_io();
            let detail = if wait == WAIT_TIMEOUT {
                "Timed out waiting for elevated helper to connect"
            } else {
                "WaitForSingleObject failed while waiting for elevated helper"
            };
            return Err(AppError::new(
                AppErrorCode::ElevatedHelperUnavailable,
                "error.elevatedHelperUnavailable",
            )
            .with_detail(detail));
        }
        return Err(AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail(format!("ConnectNamedPipe failed: {err}")));
    }

    Ok(())
}

/// Verifies the connected Named Pipe client process:
/// (a) same user SID, (b) `TokenElevation != 0` (when `require_elevated` is true),
/// and (c) executable filename matches `expected_exe_name` (when `Some`).
pub fn verify_pipe_client(
    pipe: &OwnedHandle,
    expected_exe_name: Option<&str>,
    require_elevated: bool,
) -> AppResult<u32> {
    let mut client_pid: u32 = 0;
    unsafe { GetNamedPipeClientProcessId(pipe.raw(), &mut client_pid) }.map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("GetNamedPipeClientProcessId failed: {e}"))
    })?;

    let proc_handle =
        unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, client_pid) }.map_err(
            |e| {
                AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                    .with_detail(format!("OpenProcess({client_pid}) failed: {e}"))
            },
        )?;
    let proc_guard = OwnedHandle(proc_handle);

    let my_sid = current_process_user_sid()?;
    let (client_sid, is_elevated) = process_token_info(proc_guard.raw())?;
    if !my_sid.eq_ignore_ascii_case(&client_sid) {
        disconnect_pipe(pipe);
        return Err(
            AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                .with_detail("Elevated helper client SID mismatch"),
        );
    }

    if require_elevated && !is_elevated {
        disconnect_pipe(pipe);
        return Err(
            AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                .with_detail("Elevated helper client token is not elevated"),
        );
    }

    if let Some(expected_name) = expected_exe_name {
        let image_path = query_process_image_path(proc_guard.raw())?;
        let actual_name = Path::new(&image_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        if !actual_name.eq_ignore_ascii_case(expected_name) {
            disconnect_pipe(pipe);
            return Err(
                AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
                    .with_detail(format!(
                        "Unexpected helper image: {actual_name} (expected {expected_name})"
                    )),
            );
        }
    }

    Ok(client_pid)
}

pub fn disconnect_pipe(pipe: &OwnedHandle) {
    unsafe {
        let _ = DisconnectNamedPipe(pipe.raw());
    }
}

/// Launches `qterminal-elevated-helper.exe` via `ShellExecuteExW("runas")`.
/// Maps `ERROR_CANCELLED (1223)` cleanly to `AppErrorCode::UacCancelled`.
pub fn launch_elevated_helper(
    helper_exe: &Path,
    pipe_name: &str,
    parent_pid: u32,
) -> AppResult<()> {
    let verb = to_wide_null("runas");
    let file = to_wide_null(&helper_exe.to_string_lossy());
    let params = to_wide_null(&format!("--pipe \"{pipe_name}\" --parent-pid {parent_pid}"));

    let mut sei = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: PCWSTR(verb.as_ptr()),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };

    let res = unsafe { ShellExecuteExW(&mut sei) };
    if let Err(err) = res {
        let last = unsafe { GetLastError() };
        if last == ERROR_CANCELLED {
            return Err(AppError::new(AppErrorCode::UacCancelled, "error.uacCancelled"));
        }
        return Err(AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail(format!("ShellExecuteExW(runas) failed: {err}")));
    }

    if !sei.hProcess.is_invalid() && !sei.hProcess.0.is_null() {
        unsafe {
            let _ = CloseHandle(sei.hProcess);
        }
    }
    Ok(())
}

/// Connects to an existing Named Pipe as a client (used in integration tests).
pub fn connect_pipe_client(pipe_name: &str) -> AppResult<OwnedHandle> {
    let wide = to_wide_null(pipe_name);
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
    .map_err(|e| {
        AppError::new(
            AppErrorCode::ElevatedHelperUnavailable,
            "error.elevatedHelperUnavailable",
        )
        .with_detail(format!("CreateFileW(pipe) failed: {e}"))
    })?;
    Ok(OwnedHandle(handle))
}

fn current_process_user_sid() -> AppResult<String> {
    let (sid, _) = process_token_info(unsafe { GetCurrentProcess() })?;
    Ok(sid)
}

fn process_token_info(process: HANDLE) -> AppResult<(String, bool)> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) }.map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("OpenProcessToken failed: {e}"))
    })?;
    let token_guard = OwnedHandle(token);

    // 1. Query TokenUser
    let mut needed: u32 = 0;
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
    .map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("GetTokenInformation(TokenUser) failed: {e}"))
    })?;

    let token_user = unsafe { &*(buf.as_ptr().cast::<TOKEN_USER>()) };
    let mut sid_pwstr = PWSTR::null();
    unsafe { ConvertSidToStringSidW(token_user.User.Sid, &mut sid_pwstr) }.map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("ConvertSidToStringSidW failed: {e}"))
    })?;
    let sid_str = unsafe { sid_pwstr.to_string() }.unwrap_or_default();
    unsafe {
        let _ = LocalFree(Some(HLOCAL(sid_pwstr.0.cast())));
    }

    // 2. Query TokenElevation
    let mut elevation = TOKEN_ELEVATION::default();
    let mut elev_len = std::mem::size_of::<TOKEN_ELEVATION>() as u32;
    unsafe {
        GetTokenInformation(
            token_guard.raw(),
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
            elev_len,
            &mut elev_len,
        )
    }
    .map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("GetTokenInformation(TokenElevation) failed: {e}"))
    })?;

    Ok((sid_str, elevation.TokenIsElevated != 0))
}

fn query_process_image_path(process: HANDLE) -> AppResult<String> {
    let mut buf = vec![0u16; 1024];
    let mut size = buf.len() as u32;
    unsafe {
        QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut size,
        )
    }
    .map_err(|e| {
        AppError::new(AppErrorCode::PermissionDenied, "error.permissionDenied")
            .with_detail(format!("QueryFullProcessImageNameW failed: {e}"))
    })?;
    Ok(String::from_utf16_lossy(&buf[..size as usize]))
}

fn to_wide_null(s: &str) -> Vec<u16> {
    let mut v: Vec<u16> = OsStr::new(s).encode_wide().collect();
    v.push(0);
    v
}

#[allow(dead_code)]
fn _assert_null_ptr_unused() {
    let _ = ptr::null::<u8>();
}
