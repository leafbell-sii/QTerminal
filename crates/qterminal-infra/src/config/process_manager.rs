use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;

use qterminal_core::{
    ExternalAppEventSink, ExternalAppLaunchSpec, ExternalProcessPort, GracefulCloseResult,
};
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, ExternalAppStatusChangedEvent, TrackedProcessDto,
};
use windows::core::BOOL;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, WAIT_OBJECT_0, WPARAM};
use windows::Win32::System::Threading::{
    GetExitCodeProcess, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
    WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE,
};

const STILL_ACTIVE: u32 = 259;

pub struct ProcessManagerAdapter {
    tracked: Arc<Mutex<BTreeMap<u32, TrackedProcessDto>>>,
    sink: Arc<dyn ExternalAppEventSink>,
}

impl ProcessManagerAdapter {
    pub fn new(sink: Arc<dyn ExternalAppEventSink>) -> Self {
        Self {
            tracked: Arc::new(Mutex::new(BTreeMap::new())),
            sink,
        }
    }
}

impl ExternalProcessPort for ProcessManagerAdapter {
    fn is_executable_running(&self, executable: &str) -> bool {
        let target_norm = normalize_exe_key(executable);
        if target_norm.is_empty() {
            return false;
        }
        if let Ok(guard) = self.tracked.lock() {
            for proc_info in guard.values() {
                if proc_info.running
                    && is_pid_alive(proc_info.pid)
                    && matches_executable(&proc_info.executable, &target_norm)
                {
                    return true;
                }
            }
        }
        is_windowed_process_running(&target_norm)
    }

    fn launch(&self, spec: ExternalAppLaunchSpec) -> AppResult<TrackedProcessDto> {
        let mut cmd = Command::new(&spec.executable);
        cmd.args(&spec.args);
        if let Some(cwd) = &spec.cwd {
            cmd.current_dir(cwd);
        }

        let mut child = cmd.spawn().map_err(|err| {
            AppError::new(
                AppErrorCode::ExternalAppLaunchFailed,
                "error.externalAppLaunchFailed",
            )
            .with_param("name", &spec.app_name)
            .with_detail(err.to_string())
        })?;

        let pid = child.id();
        let dto = TrackedProcessDto {
            preset_id: spec.preset_id.clone(),
            app_id: spec.app_id.clone(),
            app_name: spec.app_name.clone(),
            executable: spec.executable.clone(),
            pid,
            running: true,
            on_preset_switch: spec.on_preset_switch,
        };

        if let Ok(mut guard) = self.tracked.lock() {
            guard.insert(pid, dto.clone());
        }

        self.sink.emit_status_changed(ExternalAppStatusChangedEvent {
            preset_id: spec.preset_id.clone(),
            app_id: spec.app_id.clone(),
            pid,
            running: true,
        });

        let tracked_ref = Arc::clone(&self.tracked);
        let sink_ref = Arc::clone(&self.sink);
        let preset_id = spec.preset_id;
        let app_id = spec.app_id;

        thread::spawn(move || {
            let _ = child.wait();
            if let Ok(mut guard) = tracked_ref.lock() {
                if let Some(entry) = guard.get_mut(&pid) {
                    entry.running = false;
                }
            }
            sink_ref.emit_status_changed(ExternalAppStatusChangedEvent {
                preset_id,
                app_id,
                pid,
                running: false,
            });
        });

        Ok(dto)
    }

    fn list_tracked(&self) -> Vec<TrackedProcessDto> {
        let Ok(mut guard) = self.tracked.lock() else {
            return Vec::new();
        };
        for entry in guard.values_mut() {
            if entry.running && !is_pid_alive(entry.pid) {
                entry.running = false;
            }
        }
        guard.values().cloned().collect()
    }

    fn untrack(&self, pid: u32) {
        if let Ok(mut guard) = self.tracked.lock() {
            guard.remove(&pid);
        }
    }

    fn close_graceful(&self, pid: u32, timeout_ms: u64) -> AppResult<GracefulCloseResult> {
        if !is_pid_alive(pid) {
            self.mark_exited(pid);
            return Ok(GracefulCloseResult::AlreadyExited);
        }

        let posted_count = post_wm_close_to_pid(pid);
        if posted_count == 0 {
            // Process has no top-level windows to receive WM_CLOSE.
            return Ok(GracefulCloseResult::TimedOut);
        }

        if wait_for_pid_exit(pid, timeout_ms) {
            self.mark_exited(pid);
            Ok(GracefulCloseResult::Closed)
        } else {
            Ok(GracefulCloseResult::TimedOut)
        }
    }

    fn terminate(&self, pid: u32) -> AppResult<()> {
        if !is_pid_alive(pid) {
            self.mark_exited(pid);
            return Ok(());
        }
        terminate_pid_win32(pid)?;
        self.mark_exited(pid);
        Ok(())
    }
}

impl ProcessManagerAdapter {
    fn mark_exited(&self, pid: u32) {
        if let Ok(mut guard) = self.tracked.lock() {
            if let Some(entry) = guard.get_mut(&pid) {
                entry.running = false;
            }
        }
    }
}

fn normalize_exe_key(executable: &str) -> String {
    executable.trim().replace('/', "\\").to_ascii_lowercase()
}

fn matches_executable(candidate: &str, target_norm: &str) -> bool {
    let cand_norm = normalize_exe_key(candidate);
    if cand_norm == target_norm {
        return true;
    }
    let target_name = Path::new(target_norm)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    let cand_name = Path::new(&cand_norm)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    !target_name.is_empty() && !target_norm.contains('\\') && cand_name == target_name
}

#[allow(unsafe_code)]
fn is_pid_alive(pid: u32) -> bool {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code).is_ok();
        let _ = CloseHandle(handle);
        ok && exit_code == STILL_ACTIVE
    }
}

#[allow(unsafe_code)]
fn wait_for_pid_exit(pid: u32, timeout_ms: u64) -> bool {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else {
            return true;
        };
        let wait_ms = u32::try_from(timeout_ms).unwrap_or(u32::MAX - 1);
        let status = WaitForSingleObject(handle, wait_ms);
        let _ = CloseHandle(handle);
        status == WAIT_OBJECT_0
    }
}

#[allow(unsafe_code)]
fn terminate_pid_win32(pid: u32) -> AppResult<()> {
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid).map_err(
            |err| {
                AppError::new(
                    AppErrorCode::PermissionDenied,
                    "error.externalAppStopFailed",
                )
                .with_detail(err.to_string())
            },
        )?;
        let term_res = TerminateProcess(handle, 1);
        if term_res.is_ok() {
            let _ = WaitForSingleObject(handle, 2_000);
        }
        let _ = CloseHandle(handle);
        term_res.map_err(|err| {
            AppError::new(
                AppErrorCode::InternalError,
                "error.externalAppStopFailed",
            )
            .with_detail(err.to_string())
        })
    }
}

struct CloseEnumState {
    target_pid: u32,
    posted: usize,
}

#[allow(unsafe_code)]
unsafe extern "system" fn enum_windows_close_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let state = &mut *(lparam.0 as *mut CloseEnumState);
    let mut window_pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut window_pid));
    if window_pid == state.target_pid && PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)).is_ok() {
        state.posted += 1;
    }
    BOOL(1)
}

#[allow(unsafe_code)]
fn post_wm_close_to_pid(pid: u32) -> usize {
    let mut state = CloseEnumState {
        target_pid: pid,
        posted: 0,
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_windows_close_proc),
            LPARAM((&mut state as *mut CloseEnumState) as isize),
        );
    }
    state.posted
}

struct FindExeState<'a> {
    target_norm: &'a str,
    found: bool,
}

#[allow(unsafe_code)]
unsafe extern "system" fn enum_windows_find_exe_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let state = &mut *(lparam.0 as *mut FindExeState<'_>);
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid != 0 {
        if let Some(image_path) = query_process_image_path(pid) {
            if matches_executable(&image_path, state.target_norm) {
                state.found = true;
                return BOOL(0);
            }
        }
    }
    BOOL(1)
}

#[allow(unsafe_code)]
fn is_windowed_process_running(target_norm: &str) -> bool {
    let mut state = FindExeState {
        target_norm,
        found: false,
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_windows_find_exe_proc),
            LPARAM((&mut state as *mut FindExeState<'_>) as isize),
        );
    }
    state.found
}

#[allow(unsafe_code)]
fn query_process_image_path(pid: u32) -> Option<String> {
    unsafe {
        let handle: HANDLE = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if ok && len > 0 {
            Some(String::from_utf16_lossy(&buf[..len as usize]))
        } else {
            None
        }
    }
}
