#![allow(unsafe_code)]

use std::sync::Mutex;

use qterminal_core::PowerManagementPort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult};
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Power::{
    PowerClearRequest, PowerCreateRequest, PowerRequestExecutionRequired,
    PowerRequestSystemRequired, PowerSetRequest,
};
use windows::Win32::System::SystemServices::POWER_REQUEST_CONTEXT_VERSION;
use windows::Win32::System::Threading::{
    POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0,
};

struct ActivePowerHandle {
    raw: isize,
    execution_acquired: bool,
}

impl ActivePowerHandle {
    fn handle(&self) -> HANDLE {
        HANDLE(self.raw as *mut core::ffi::c_void)
    }

    fn release(self) {
        let h = self.handle();
        // SAFETY: `h` was returned by `PowerCreateRequest` and is released at most once.
        unsafe {
            let _ = PowerClearRequest(h, PowerRequestSystemRequired);
            if self.execution_acquired {
                let _ = PowerClearRequest(h, PowerRequestExecutionRequired);
            }
            let _ = CloseHandle(h);
        }
    }
}

/// Process-wide Windows power request adapter using `PowerCreateRequest` / `PowerSetRequest`.
/// Prevents system sleep (`PowerRequestSystemRequired` + best-effort `PowerRequestExecutionRequired`)
/// while intentionally allowing the display to turn off.
pub struct WinPowerManagementAdapter {
    active: Mutex<Option<ActivePowerHandle>>,
}

impl WinPowerManagementAdapter {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }
}

impl Default for WinPowerManagementAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl PowerManagementPort for WinPowerManagementAdapter {
    fn acquire_system_awake(&self, reason: &str) -> AppResult<()> {
        let mut guard = self.active.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("WinPowerManagementAdapter lock poisoned")
        })?;
        if guard.is_some() {
            return Ok(());
        }

        let mut wide_reason: Vec<u16> = reason.encode_utf16().chain(std::iter::once(0)).collect();
        let context = REASON_CONTEXT {
            Version: POWER_REQUEST_CONTEXT_VERSION,
            Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
            Reason: REASON_CONTEXT_0 {
                SimpleReasonString: PWSTR(wide_reason.as_mut_ptr()),
            },
        };

        // SAFETY: `context` points to `wide_reason` for the duration of `PowerCreateRequest`.
        let handle = unsafe { PowerCreateRequest(&context) }.map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("PowerCreateRequest failed: {e}"))
        })?;

        // SAFETY: `handle` is valid; acquire system-required and best-effort execution-required.
        let sys_res = unsafe { PowerSetRequest(handle, PowerRequestSystemRequired) };
        if let Err(e) = sys_res {
            unsafe {
                let _ = CloseHandle(handle);
            }
            return Err(
                AppError::new(AppErrorCode::InternalError, "error.internalError")
                    .with_detail(format!("PowerSetRequest(SystemRequired) failed: {e}")),
            );
        }

        let execution_acquired =
            unsafe { PowerSetRequest(handle, PowerRequestExecutionRequired).is_ok() };

        *guard = Some(ActivePowerHandle {
            raw: handle.0 as isize,
            execution_acquired,
        });
        Ok(())
    }

    fn release_system_awake(&self) -> AppResult<()> {
        let mut guard = self.active.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("WinPowerManagementAdapter lock poisoned")
        })?;
        if let Some(active) = guard.take() {
            active.release();
        }
        Ok(())
    }
}

impl Drop for WinPowerManagementAdapter {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(active) = guard.take() {
                active.release();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acquires_and_releases_windows_power_request() {
        let adapter = WinPowerManagementAdapter::new();
        adapter
            .acquire_system_awake("QTerminal unit test")
            .expect("PowerCreateRequest/PowerSetRequest should succeed on Windows");
        adapter
            .release_system_awake()
            .expect("PowerClearRequest should succeed");
    }
}
