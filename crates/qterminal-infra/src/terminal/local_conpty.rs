use std::io::{Read, Write};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use qterminal_core::{
    PtyEventSink, PtySessionHandle, PtyTransportPort, SpawnCommandSpec, Utf8ChunkBuffer,
};
use qterminal_protocol::{AppError, AppErrorCode, AppResult, PtyStreamEvent};

const BATCH_WINDOW: Duration = Duration::from_millis(16);
const BATCH_MAX_BYTES: usize = 16 * 1024;
const READ_BUFFER_BYTES: usize = 8 * 1024;

pub struct LocalConPtyTransport;

impl LocalConPtyTransport {
    pub fn new() -> Self {
        Self
    }
}

impl Default for LocalConPtyTransport {
    fn default() -> Self {
        Self::new()
    }
}

struct LocalPtySessionHandle {
    pid: u32,
    master: Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>,
    writer: Arc<Mutex<Option<Box<dyn Write + Send>>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    last_size: Mutex<(u16, u16)>,
}

impl PtySessionHandle for LocalPtySessionHandle {
    fn pid(&self) -> u32 {
        self.pid
    }

    fn write(&self, data: &[u8]) -> AppResult<()> {
        let mut guard = self.writer.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail("PTY writer lock poisoned")
        })?;
        let Some(writer) = guard.as_mut() else {
            return Err(
                AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                    .with_detail("PTY writer is already closed"),
            );
        };
        writer.write_all(data).map_err(|err| {
            AppError::new(AppErrorCode::IoError, "error.io")
                .with_detail(format!("PTY write failed: {err}"))
        })?;
        writer.flush().map_err(|err| {
            AppError::new(AppErrorCode::IoError, "error.io")
                .with_detail(format!("PTY flush failed: {err}"))
        })?;
        Ok(())
    }

    fn resize(&self, cols: u16, rows: u16) -> AppResult<()> {
        let next_size = (cols.max(1), rows.max(1));
        if let Ok(mut last) = self.last_size.lock() {
            if *last == next_size {
                return Ok(());
            }
            *last = next_size;
        }
        let guard = self.master.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internal")
                .with_detail("PTY master lock poisoned")
        })?;
        let Some(master) = guard.as_ref() else {
            return Err(
                AppError::new(AppErrorCode::PtyNotFound, "error.ptyNotFound")
                    .with_detail("PTY master is already closed"),
            );
        };
        master
            .resize(PtySize {
                rows: next_size.1,
                cols: next_size.0,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| {
                AppError::new(AppErrorCode::IoError, "error.io")
                    .with_detail(format!("PTY resize failed: {err}"))
            })
    }

    fn kill(&self) -> AppResult<()> {
        // Close writer first so the child stops waiting for stdin.
        if let Ok(mut writer_guard) = self.writer.lock() {
            let _ = writer_guard.take();
        }

        // Terminate child process (ignore ERROR_TIMEOUT=1460 / already-exited errors
        // because dropping the ConPTY master handle below closes the pseudo-console
        // and tears down remaining attached processes cleanly).
        if let Ok(mut killer) = self.killer.lock() {
            if let Err(err) = killer.kill() {
                if err.raw_os_error() != Some(1460) {
                    // Best-effort: still close master before returning.
                    if let Ok(mut master_guard) = self.master.lock() {
                        let _ = master_guard.take();
                    }
                    return Err(AppError::new(AppErrorCode::IoError, "error.io")
                        .with_detail(format!("PTY kill failed: {err}")));
                }
            }
        }

        // Dropping the ConPTY master calls ClosePseudoConsole, causing reader EOF.
        if let Ok(mut master_guard) = self.master.lock() {
            let _ = master_guard.take();
        }
        Ok(())
    }
}

impl PtyTransportPort for LocalConPtyTransport {
    fn spawn(
        &self,
        spec: SpawnCommandSpec,
        on_event: PtyEventSink,
    ) -> AppResult<Arc<dyn PtySessionHandle>> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: spec.rows,
                cols: spec.cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Failed to open ConPTY: {err}"))
            })?;

        let mut cmd = CommandBuilder::new(&spec.executable);
        for arg in &spec.args {
            cmd.arg(arg);
        }
        if let Some(cwd) = &spec.cwd {
            cmd.cwd(cwd);
        }
        for (key, value) in &spec.env {
            cmd.env(key, value);
        }

        let mut child = pair.slave.spawn_command(cmd).map_err(|err| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Failed to spawn '{}': {err}", spec.executable))
        })?;

        // Drop slave handle immediately so ConPTY EOF propagates when child exits.
        drop(pair.slave);

        let pid = child.process_id().unwrap_or(0);
        let killer = child.clone_killer();

        let mut reader = pair.master.try_clone_reader().map_err(|err| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Failed to clone PTY reader: {err}"))
        })?;

        let writer = pair.master.take_writer().map_err(|err| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Failed to take PTY writer: {err}"))
        })?;

        let master = Arc::new(Mutex::new(Some(pair.master)));
        let writer = Arc::new(Mutex::new(Some(writer)));
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let (exit_tx, exit_rx) = mpsc::channel::<Option<i32>>();

        // Thread 1: Child waiter -> closes ConPTY writer & master when process exits so ConPTY
        // flushes final output and delivers EOF to the reader pipe even after external termination.
        let master_for_waiter = Arc::clone(&master);
        let writer_for_waiter = Arc::clone(&writer);
        thread::Builder::new()
            .name(format!("qt-pty-wait-{pid}"))
            .spawn(move || {
                let exit_code = child.wait().ok().map(|status| status.exit_code() as i32);
                let _ = exit_tx.send(exit_code);
                if let Ok(mut guard) = writer_for_waiter.lock() {
                    let _ = guard.take();
                }
                if let Ok(mut guard) = master_for_waiter.lock() {
                    let _ = guard.take();
                }
            })
            .map_err(|err| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Failed to spawn PTY waiter thread: {err}"))
            })?;

        // Thread 2: Blocking raw PTY reader -> feeds byte chunks to coalescer.
        thread::Builder::new()
            .name(format!("qt-pty-read-{pid}"))
            .spawn(move || {
                let mut buf = [0u8; READ_BUFFER_BYTES];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            if tx.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            })
            .map_err(|err| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Failed to spawn PTY reader thread: {err}"))
            })?;

        // Thread 3: 16ms / 16KB coalescer + UTF-8 boundary preservation + exit emission.
        thread::Builder::new()
            .name(format!("qt-pty-batch-{pid}"))
            .spawn(move || {
                let mut utf8_buf = Utf8ChunkBuffer::new();
                let mut pending = Vec::with_capacity(BATCH_MAX_BYTES);
                let mut batch_started: Option<Instant> = None;

                let emit_bytes = |bytes: &[u8]| {
                    if bytes.is_empty() {
                        return;
                    }
                    let encoded = BASE64_STANDARD.encode(bytes);
                    on_event(PtyStreamEvent::Output {
                        data_base64: encoded,
                    });
                };

                loop {
                    let timeout = match batch_started {
                        Some(started) => BATCH_WINDOW.saturating_sub(started.elapsed()),
                        None => Duration::from_secs(3600),
                    };

                    match rx.recv_timeout(timeout) {
                        Ok(chunk) => {
                            if batch_started.is_none() {
                                batch_started = Some(Instant::now());
                            }
                            pending.extend_from_slice(&chunk);

                            if pending.len() >= BATCH_MAX_BYTES {
                                let safe_bytes = utf8_buf.push(&pending);
                                pending.clear();
                                batch_started = None;
                                emit_bytes(&safe_bytes);
                            }
                        }
                        Err(RecvTimeoutError::Timeout) => {
                            if !pending.is_empty() {
                                let safe_bytes = utf8_buf.push(&pending);
                                pending.clear();
                                emit_bytes(&safe_bytes);
                            }
                            batch_started = None;
                        }
                        Err(RecvTimeoutError::Disconnected) => {
                            if !pending.is_empty() {
                                let safe_bytes = utf8_buf.push(&pending);
                                pending.clear();
                                emit_bytes(&safe_bytes);
                            }
                            let tail = utf8_buf.flush();
                            emit_bytes(&tail);
                            break;
                        }
                    }
                }

                let exit_code = exit_rx
                    .recv_timeout(Duration::from_secs(2))
                    .ok()
                    .flatten();
                on_event(PtyStreamEvent::Exited { exit_code });
            })
            .map_err(|err| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Failed to spawn PTY batch thread: {err}"))
            })?;

        Ok(Arc::new(LocalPtySessionHandle {
            pid,
            master,
            writer,
            killer: Mutex::new(killer),
            last_size: Mutex::new((spec.cols.max(1), spec.rows.max(1))),
        }))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::mpsc;

    use qterminal_core::{ShellDiscoveryPort, TerminalManager};
    use qterminal_protocol::TerminalSpawnRequest;

    use super::*;
    use crate::terminal::ShellDiscoveryAdapter;

    fn wait_for_output_and_exit(
        manager: &TerminalManager,
        session_id: &str,
        rx: &mpsc::Receiver<PtyStreamEvent>,
        needle: &str,
        timeout: Duration,
    ) -> (String, bool) {
        let deadline = Instant::now() + timeout;
        let mut collected = String::new();
        let mut exited = false;
        let mut responded_dsr = false;

        while Instant::now() < deadline {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(remaining.min(Duration::from_millis(100))) {
                Ok(PtyStreamEvent::Output { data_base64 }) => {
                    if let Ok(raw) = BASE64_STANDARD.decode(&data_base64) {
                        let chunk = String::from_utf8_lossy(&raw);
                        if !responded_dsr && chunk.contains("\x1b[6n") {
                            responded_dsr = true;
                            let _ = manager.write(&[session_id.to_string()], "\x1b[1;1R");
                        }
                        collected.push_str(&chunk);
                        if collected.contains(needle) && exited {
                            break;
                        }
                    }
                }
                Ok(PtyStreamEvent::Exited { .. }) => {
                    exited = true;
                    if collected.contains(needle) {
                        break;
                    }
                }
                Ok(_) => {}
                Err(RecvTimeoutError::Timeout) => {
                    if collected.contains(needle) && exited {
                        break;
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }

        (collected, exited)
    }

    #[test]
    fn cmd_conpty_spawn_write_resize_and_exit() {
        let manager = TerminalManager::new(
            Arc::new(ShellDiscoveryAdapter::new()),
            Arc::new(LocalConPtyTransport::new()),
        );
        let (tx, rx) = mpsc::channel();
        let sink: PtyEventSink = Arc::new(move |evt| {
            let _ = tx.send(evt);
        });

        let spawned = manager
            .spawn(
                TerminalSpawnRequest {
                    shell_profile_id: "auto:cmd".to_string(),
                    cwd: std::env::temp_dir().to_string_lossy().into_owned(),
                    cols: 100,
                    rows: 30,
                    elevated: false,
                    enable_osc_sync: false,
                    extra_env: None,
                    startup_command: None,
                    startup_command_wait_for_prompt: None,
                    pane_id: None,
                    tab_id: None,
                },
                sink,
            )
            .unwrap();

        assert!(spawned.pid > 0);
        manager.resize(&spawned.session_id, 120, 35).unwrap();
        manager
            .write(
                std::slice::from_ref(&spawned.session_id),
                "\x1b[1;1Recho QTERM_CMD_OK\r\nexit\r\n",
            )
            .unwrap();

        let (output, exited) = wait_for_output_and_exit(
            &manager,
            &spawned.session_id,
            &rx,
            "QTERM_CMD_OK",
            Duration::from_secs(10),
        );
        assert!(
            output.contains("QTERM_CMD_OK"),
            "expected QTERM_CMD_OK in output, got: {output:?}"
        );
        assert!(exited, "expected cmd session to emit Exited event");
    }

    #[test]
    fn powershell_conpty_spawn_write_and_kill() {
        let discovery = Arc::new(ShellDiscoveryAdapter::new());
        let profiles = discovery.discover_shells();
        let ps_id = if profiles.iter().any(|p| p.id == "auto:pwsh") {
            "auto:pwsh"
        } else {
            "auto:winps"
        };

        let manager = TerminalManager::new(discovery, Arc::new(LocalConPtyTransport::new()));
        let (tx, rx) = mpsc::channel();
        let sink: PtyEventSink = Arc::new(move |evt| {
            let _ = tx.send(evt);
        });

        let mut extra_env = BTreeMap::new();
        extra_env.insert("QTERM_TEST".to_string(), "1".to_string());

        let spawned = manager
            .spawn(
                TerminalSpawnRequest {
                    shell_profile_id: ps_id.to_string(),
                    cwd: std::env::temp_dir().to_string_lossy().into_owned(),
                    cols: 100,
                    rows: 30,
                    elevated: false,
                    enable_osc_sync: false,
                    extra_env: Some(extra_env),
                    startup_command: None,
                    startup_command_wait_for_prompt: None,
                    pane_id: None,
                    tab_id: None,
                },
                sink,
            )
            .unwrap();

        manager
            .write(
                std::slice::from_ref(&spawned.session_id),
                "\x1b[1;1RWrite-Output 'QTERM_PS_OK'\r\n",
            )
            .unwrap();

        let deadline = Instant::now() + Duration::from_secs(15);
        let mut collected = String::new();
        let mut responded_dsr = false;
        while Instant::now() < deadline {
            if let Ok(PtyStreamEvent::Output { data_base64 }) =
                rx.recv_timeout(Duration::from_millis(100))
            {
                if let Ok(raw) = BASE64_STANDARD.decode(&data_base64) {
                    let chunk = String::from_utf8_lossy(&raw);
                    if !responded_dsr && chunk.contains("\x1b[6n") {
                        responded_dsr = true;
                        let _ = manager.write(
                            std::slice::from_ref(&spawned.session_id),
                            "\x1b[1;1R",
                        );
                    }
                    collected.push_str(&chunk);
                    if collected.contains("QTERM_PS_OK") {
                        break;
                    }
                }
            }
        }

        assert!(
            collected.contains("QTERM_PS_OK"),
            "expected QTERM_PS_OK in PowerShell output, got: {collected:?}"
        );

        manager.kill(&spawned.session_id).unwrap();
        assert_eq!(manager.active_session_count(), 0);
    }
}
