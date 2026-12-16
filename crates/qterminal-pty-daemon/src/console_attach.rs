#![allow(unsafe_code)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_protocol::{
    read_frame, write_frame, DaemonRequest, DaemonResponse, TerminalSessionStatus,
    DAEMON_PROTOCOL_VERSION,
};
use windows::core::BOOL;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Storage::FileSystem::WriteFile;
use windows::Win32::System::Console::{
    GetConsoleCP, GetConsoleMode, GetConsoleOutputCP, GetConsoleScreenBufferInfo, GetStdHandle,
    ReadConsoleInputW, SetConsoleCP, SetConsoleCtrlHandler, SetConsoleMode, SetConsoleOutputCP,
    CONSOLE_MODE, CONSOLE_SCREEN_BUFFER_INFO, CTRL_BREAK_EVENT, CTRL_C_EVENT,
    DISABLE_NEWLINE_AUTO_RETURN, ENABLE_EXTENDED_FLAGS, ENABLE_PROCESSED_OUTPUT,
    ENABLE_VIRTUAL_TERMINAL_INPUT, ENABLE_VIRTUAL_TERMINAL_PROCESSING, ENABLE_WINDOW_INPUT,
    INPUT_RECORD, KEY_EVENT, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, WINDOW_BUFFER_SIZE_EVENT,
};

use crate::pipe_server::{connect_daemon_pipe, OverlappedPipeIo};

const UTF8_CODEPAGE: u32 = 65001;

struct ConsoleModeGuard {
    stdin: HANDLE,
    stdout: HANDLE,
    orig_in_mode: Option<CONSOLE_MODE>,
    orig_out_mode: Option<CONSOLE_MODE>,
    orig_in_cp: u32,
    orig_out_cp: u32,
}

impl ConsoleModeGuard {
    fn enter_raw_vt() -> Option<Self> {
        let stdin = unsafe { GetStdHandle(STD_INPUT_HANDLE) }.ok()?;
        let stdout = unsafe { GetStdHandle(STD_OUTPUT_HANDLE) }.ok()?;
        if stdin.is_invalid() || stdout.is_invalid() {
            return None;
        }

        let orig_in_cp = unsafe { GetConsoleCP() };
        let orig_out_cp = unsafe { GetConsoleOutputCP() };
        let mut orig_in_mode = CONSOLE_MODE(0);
        let mut orig_out_mode = CONSOLE_MODE(0);

        let has_in = unsafe { GetConsoleMode(stdin, &mut orig_in_mode) }.is_ok();
        let has_out = unsafe { GetConsoleMode(stdout, &mut orig_out_mode) }.is_ok();

        unsafe {
            let _ = SetConsoleCP(UTF8_CODEPAGE);
            let _ = SetConsoleOutputCP(UTF8_CODEPAGE);
            if has_out {
                let raw_out = orig_out_mode
                    | ENABLE_PROCESSED_OUTPUT
                    | ENABLE_VIRTUAL_TERMINAL_PROCESSING
                    | DISABLE_NEWLINE_AUTO_RETURN;
                let _ = SetConsoleMode(stdout, raw_out);
            }
            if has_in {
                let raw_in =
                    ENABLE_VIRTUAL_TERMINAL_INPUT | ENABLE_WINDOW_INPUT | ENABLE_EXTENDED_FLAGS;
                let _ = SetConsoleMode(stdin, raw_in);
            }
            let _ = SetConsoleCtrlHandler(Some(console_ctrl_handler), true);
        }

        Some(Self {
            stdin,
            stdout,
            orig_in_mode: has_in.then_some(orig_in_mode),
            orig_out_mode: has_out.then_some(orig_out_mode),
            orig_in_cp,
            orig_out_cp,
        })
    }

    fn viewport_size(&self) -> (u16, u16) {
        query_viewport_size(self.stdout)
    }
}

impl Drop for ConsoleModeGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = SetConsoleCtrlHandler(Some(console_ctrl_handler), false);
            if let Some(m) = self.orig_in_mode {
                let _ = SetConsoleMode(self.stdin, m);
            }
            if let Some(m) = self.orig_out_mode {
                let _ = SetConsoleMode(self.stdout, m);
            }
            if self.orig_in_cp != 0 {
                let _ = SetConsoleCP(self.orig_in_cp);
            }
            if self.orig_out_cp != 0 {
                let _ = SetConsoleOutputCP(self.orig_out_cp);
            }
        }
    }
}

unsafe extern "system" fn console_ctrl_handler(ctrl_type: u32) -> BOOL {
    // Let Ctrl+C / Ctrl+Break flow as raw VT input (`\x03`) to the remote PTY instead of killing the bridge.
    if ctrl_type == CTRL_C_EVENT || ctrl_type == CTRL_BREAK_EVENT {
        BOOL(1)
    } else {
        BOOL(0)
    }
}

fn query_viewport_size(stdout: HANDLE) -> (u16, u16) {
    let mut info = CONSOLE_SCREEN_BUFFER_INFO::default();
    if unsafe { GetConsoleScreenBufferInfo(stdout, &mut info) }.is_ok() {
        let cols = (info.srWindow.Right - info.srWindow.Left + 1).max(1) as u16;
        let rows = (info.srWindow.Bottom - info.srWindow.Top + 1).max(1) as u16;
        return (cols, rows);
    }
    (120, 30)
}

fn write_all_console(stdout: HANDLE, bytes: &[u8]) {
    let mut offset = 0;
    while offset < bytes.len() {
        let mut written = 0u32;
        if unsafe { WriteFile(stdout, Some(&bytes[offset..]), Some(&mut written), None) }.is_err() {
            break;
        }
        if written == 0 {
            break;
        }
        offset += written as usize;
    }
}

/// Attaches the current Windows Console (e.g. a Windows Terminal tab) directly to a live
/// persistent session hosted by `qterminal-pty-daemon`, allowing seamless continuation even
/// after QTerminal GUI exits.
pub fn run_console_attach(pipe_name: &str, session_id: &str) -> i32 {
    let Ok(pipe) = connect_daemon_pipe(pipe_name) else {
        eprintln!("QTerminal: failed to connect to background terminal daemon ({pipe_name}).");
        return 1;
    };
    let pipe_arc = Arc::new(pipe);
    let Ok(mut reader) = OverlappedPipeIo::new(Arc::clone(&pipe_arc)) else {
        return 1;
    };
    let Ok(mut writer) = OverlappedPipeIo::new(Arc::clone(&pipe_arc)) else {
        return 1;
    };

    // 1. Handshake
    let hello = DaemonRequest::AuthHello {
        protocol_version: DAEMON_PROTOCOL_VERSION,
        client_pid: std::process::id(),
    };
    if write_frame(&mut writer, &hello).is_err() {
        return 1;
    }
    match read_frame::<_, DaemonResponse>(&mut reader) {
        Ok(Some(DaemonResponse::AuthAck { ok: true, .. })) => {}
        _ => {
            eprintln!("QTerminal: daemon authentication handshake failed.");
            return 1;
        }
    }

    // 2. Enter raw VT console mode
    let Some(console) = ConsoleModeGuard::enter_raw_vt() else {
        eprintln!("QTerminal: standard console handles are unavailable.");
        return 1;
    };
    let stdin_raw = console.stdin.0 as usize;
    let stdout_raw = console.stdout.0 as usize;
    let (init_cols, init_rows) = console.viewport_size();

    // 3. Attach to target session
    let attach_req = DaemonRequest::Attach {
        request_id: 1,
        session_id: session_id.to_string(),
    };
    if write_frame(&mut writer, &attach_req).is_err() {
        return 1;
    }

    let writer_arc = Arc::new(Mutex::new(writer));
    let stop_flag = Arc::new(AtomicBool::new(false));
    let mut exit_code = 0i32;

    // Wait for initial `Attached` response (ignoring unrelated broadcasts like `SessionsChanged`)
    loop {
        match read_frame::<_, DaemonResponse>(&mut reader) {
            Ok(Some(DaemonResponse::Attached {
                request_id: 1,
                session,
                replay_base64,
            })) => {
                if let Ok(replay) = BASE64.decode(&replay_base64) {
                    if !replay.is_empty() {
                        write_all_console(console.stdout, &replay);
                    }
                }
                if let Ok(mut w) = writer_arc.lock() {
                    let _ = write_frame(
                        &mut *w,
                        &DaemonRequest::Resize {
                            session_id: session_id.to_string(),
                            cols: init_cols,
                            rows: init_rows,
                        },
                    );
                }
                if session.status == TerminalSessionStatus::Exited {
                    return session.exit_code.unwrap_or(0);
                }
                break;
            }
            Ok(Some(DaemonResponse::RequestFailed {
                request_id: 1,
                error,
            })) => {
                drop(console);
                eprintln!(
                    "QTerminal: session '{session_id}' could not be attached ({}).",
                    error.detail.unwrap_or(error.message_key)
                );
                return 1;
            }
            Ok(Some(_)) => continue,
            _ => return 1,
        }
    }

    // 4. Spawn stdin + resize pump thread
    let writer_for_in = Arc::clone(&writer_arc);
    let stop_for_in = Arc::clone(&stop_flag);
    let sid_for_in = session_id.to_string();
    let _ = thread::Builder::new()
        .name("qt-console-attach-in".to_string())
        .spawn(move || {
            let stdin = HANDLE(stdin_raw as *mut std::ffi::c_void);
            let stdout = HANDLE(stdout_raw as *mut std::ffi::c_void);
            let mut records = [INPUT_RECORD::default(); 64];
            let mut last_size = (init_cols, init_rows);
            let mut pending_high_surrogate: Option<u16> = None;

            while !stop_for_in.load(Ordering::Relaxed) {
                let mut count = 0u32;
                if unsafe { ReadConsoleInputW(stdin, &mut records, &mut count) }.is_err() {
                    break;
                }
                if count == 0 {
                    continue;
                }

                let mut utf16_units: Vec<u16> = Vec::new();
                let mut resized = false;

                for rec in &records[..count as usize] {
                    match u32::from(rec.EventType) {
                        KEY_EVENT => {
                            let key = unsafe { rec.Event.KeyEvent };
                            if !key.bKeyDown.as_bool() {
                                continue;
                            }
                            let ch = unsafe { key.uChar.UnicodeChar };
                            if ch == 0 {
                                continue;
                            }
                            let repeat = key.wRepeatCount.max(1);
                            for _ in 0..repeat {
                                if (0xD800..=0xDBFF).contains(&ch) {
                                    pending_high_surrogate = Some(ch);
                                } else if (0xDC00..=0xDFFF).contains(&ch) {
                                    if let Some(hi) = pending_high_surrogate.take() {
                                        utf16_units.push(hi);
                                        utf16_units.push(ch);
                                    }
                                } else {
                                    pending_high_surrogate = None;
                                    utf16_units.push(ch);
                                }
                            }
                        }
                        WINDOW_BUFFER_SIZE_EVENT => {
                            resized = true;
                        }
                        _ => {}
                    }
                }

                if !utf16_units.is_empty() {
                    let utf8 = String::from_utf16_lossy(&utf16_units);
                    if !utf8.is_empty() {
                        let req = DaemonRequest::Write {
                            session_id: sid_for_in.clone(),
                            data_base64: BASE64.encode(utf8.as_bytes()),
                        };
                        if let Ok(mut w) = writer_for_in.lock() {
                            if write_frame(&mut *w, &req).is_err() {
                                break;
                            }
                        }
                    }
                }

                if resized {
                    let next_size = query_viewport_size(stdout);
                    if next_size != last_size {
                        last_size = next_size;
                        let req = DaemonRequest::Resize {
                            session_id: sid_for_in.clone(),
                            cols: next_size.0,
                            rows: next_size.1,
                        };
                        if let Ok(mut w) = writer_for_in.lock() {
                            let _ = write_frame(&mut *w, &req);
                        }
                    }
                }
            }
        });

    // 5. Pump daemon Output -> stdout until Exited or disconnect
    while let Ok(Some(resp)) = read_frame::<_, DaemonResponse>(&mut reader) {
        match resp {
            DaemonResponse::Output {
                session_id: ref sid,
                data_base64,
            } if sid == session_id => {
                if let Ok(bytes) = BASE64.decode(&data_base64) {
                    write_all_console(console.stdout, &bytes);
                }
            }
            DaemonResponse::Exited {
                session_id: ref sid,
                exit_code: code,
            } if sid == session_id => {
                exit_code = code.unwrap_or(0);
                break;
            }
            _ => {}
        }
    }

    stop_flag.store(true, Ordering::Relaxed);
    if let Ok(mut w) = writer_arc.lock() {
        let _ = write_frame(
            &mut *w,
            &DaemonRequest::Detach {
                session_id: session_id.to_string(),
            },
        );
    }
    pipe_arc.cancel_io();
    exit_code
}
