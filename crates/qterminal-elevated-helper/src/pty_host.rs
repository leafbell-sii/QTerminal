use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use qterminal_protocol::{
    write_frame, AppError, AppErrorCode, AppResult, HelperResponse, HelperSpawnSpec,
};

use crate::pipe_client::OverlappedPipeIo;

const OUTPUT_BATCH_WINDOW: Duration = Duration::from_millis(16);
const OUTPUT_BATCH_MAX_BYTES: usize = 16 * 1024;

struct HostedSession {
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn portable_pty::ChildKiller + Send + Sync>>,
    last_size: Mutex<(u16, u16)>,
}

pub struct ElevatedPtyHost {
    pipe_writer: Arc<Mutex<OverlappedPipeIo>>,
    sessions: Arc<Mutex<HashMap<u64, Arc<HostedSession>>>>,
    next_session_id: AtomicU64,
}

impl ElevatedPtyHost {
    pub fn new(pipe_writer: Arc<Mutex<OverlappedPipeIo>>) -> Self {
        Self {
            pipe_writer,
            sessions: Arc::new(Mutex::new(HashMap::new())),
            next_session_id: AtomicU64::new(1),
        }
    }

    pub fn send_response(&self, resp: &HelperResponse) {
        if let Ok(mut guard) = self.pipe_writer.lock() {
            let _ = write_frame(&mut *guard, resp);
        }
    }

    pub fn spawn(&self, spec: HelperSpawnSpec) -> AppResult<(u64, u32)> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: spec.rows.max(1),
                cols: spec.cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| {
                AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                    .with_detail(format!("Elevated ConPTY openpty failed: {e}"))
            })?;

        let mut cmd = CommandBuilder::new(&spec.executable);
        for arg in &spec.args {
            cmd.arg(arg);
        }
        if !spec.cwd.trim().is_empty() {
            cmd.cwd(&spec.cwd);
        }
        for (k, v) in &spec.env {
            cmd.env(k, v);
        }

        let child = pair.slave.spawn_command(cmd).map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Elevated ConPTY spawn failed: {e}"))
        })?;
        drop(pair.slave);

        let pid = child.process_id().unwrap_or(0);
        let killer = child.clone_killer();
        let reader = pair.master.try_clone_reader().map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Elevated ConPTY reader clone failed: {e}"))
        })?;
        let writer = pair.master.take_writer().map_err(|e| {
            AppError::new(AppErrorCode::PtySpawnFailed, "error.ptySpawnFailed")
                .with_detail(format!("Elevated ConPTY writer take failed: {e}"))
        })?;

        let session_id = self.next_session_id.fetch_add(1, Ordering::Relaxed);
        let hosted = Arc::new(HostedSession {
            master: Mutex::new(Some(pair.master)),
            writer: Mutex::new(writer),
            killer: Mutex::new(killer),
            last_size: Mutex::new((spec.cols.max(1), spec.rows.max(1))),
        });

        if let Ok(mut guard) = self.sessions.lock() {
            guard.insert(session_id, Arc::clone(&hosted));
        }

        self.start_io_threads(session_id, hosted, reader, child);
        Ok((session_id, pid))
    }

    pub fn write(&self, session_id: u64, data_base64: &str) {
        let Ok(bytes) = BASE64.decode(data_base64) else {
            return;
        };
        let session = self
            .sessions
            .lock()
            .ok()
            .and_then(|g| g.get(&session_id).cloned());
        if let Some(session) = session {
            if let Ok(mut w) = session.writer.lock() {
                let _ = w.write_all(&bytes);
                let _ = w.flush();
            }
        }
    }

    pub fn resize(&self, session_id: u64, cols: u16, rows: u16) {
        let session = self
            .sessions
            .lock()
            .ok()
            .and_then(|g| g.get(&session_id).cloned());
        if let Some(session) = session {
            let next_size = (cols.max(1), rows.max(1));
            if let Ok(mut last) = session.last_size.lock() {
                if *last == next_size {
                    return;
                }
                *last = next_size;
            }
            if let Ok(guard) = session.master.lock() {
                if let Some(master) = guard.as_ref() {
                    let _ = master.resize(PtySize {
                        rows: next_size.1,
                        cols: next_size.0,
                        pixel_width: 0,
                        pixel_height: 0,
                    });
                }
            }
        }
    }

    pub fn kill(&self, session_id: u64) {
        let session = self
            .sessions
            .lock()
            .ok()
            .and_then(|mut g| g.remove(&session_id));
        if let Some(session) = session {
            terminate_session(&session);
        }
    }

    pub fn kill_all(&self) {
        let all: Vec<Arc<HostedSession>> = self
            .sessions
            .lock()
            .map(|mut g| g.drain().map(|(_, s)| s).collect())
            .unwrap_or_default();
        for session in all {
            terminate_session(&session);
        }
    }

    fn start_io_threads(
        &self,
        session_id: u64,
        hosted: Arc<HostedSession>,
        mut reader: Box<dyn Read + Send>,
        mut child: Box<dyn Child + Send + Sync>,
    ) {
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let (exit_tx, exit_rx) = mpsc::channel::<Option<i32>>();

        let hosted_for_waiter = Arc::clone(&hosted);
        let _ = thread::Builder::new()
            .name(format!("qterminal-helper-wait-{session_id}"))
            .spawn(move || {
                let code = child
                    .wait()
                    .ok()
                    .map(|status| i32::try_from(status.exit_code()).unwrap_or(-1));
                let _ = exit_tx.send(code);
                if let Ok(mut guard) = hosted_for_waiter.master.lock() {
                    let _ = guard.take();
                }
            });

        let _ = thread::Builder::new()
            .name(format!("qterminal-helper-read-{session_id}"))
            .spawn(move || {
                let mut buf = [0u8; 4096];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if tx.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                    }
                }
            });

        let pipe_writer = Arc::clone(&self.pipe_writer);
        let sessions = Arc::clone(&self.sessions);
        let _ = thread::Builder::new()
            .name(format!("qterminal-helper-batch-{session_id}"))
            .spawn(move || {
                let mut pending = Vec::<u8>::with_capacity(OUTPUT_BATCH_MAX_BYTES);
                let mut batch_start: Option<Instant> = None;

                loop {
                    let timeout = batch_start.map_or(Duration::from_millis(50), |start| {
                        OUTPUT_BATCH_WINDOW.saturating_sub(start.elapsed())
                    });

                    match rx.recv_timeout(timeout) {
                        Ok(chunk) => {
                            if batch_start.is_none() {
                                batch_start = Some(Instant::now());
                            }
                            pending.extend_from_slice(&chunk);
                            if pending.len() >= OUTPUT_BATCH_MAX_BYTES {
                                flush_output(&pipe_writer, session_id, &mut pending);
                                batch_start = None;
                            }
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => {
                            if !pending.is_empty() {
                                flush_output(&pipe_writer, session_id, &mut pending);
                                batch_start = None;
                            }
                        }
                        Err(mpsc::RecvTimeoutError::Disconnected) => {
                            if !pending.is_empty() {
                                flush_output(&pipe_writer, session_id, &mut pending);
                            }
                            break;
                        }
                    }
                }

                let exit_code = exit_rx.recv_timeout(Duration::from_secs(2)).ok().flatten();
                if let Ok(mut guard) = sessions.lock() {
                    guard.remove(&session_id);
                }
                if let Ok(mut w) = pipe_writer.lock() {
                    let _ = write_frame(
                        &mut *w,
                        &HelperResponse::Exited {
                            session_id,
                            exit_code,
                        },
                    );
                }
            });
    }
}

fn flush_output(pipe_writer: &Mutex<OverlappedPipeIo>, session_id: u64, pending: &mut Vec<u8>) {
    if pending.is_empty() {
        return;
    }
    let data_base64 = BASE64.encode(&pending);
    pending.clear();
    if let Ok(mut w) = pipe_writer.lock() {
        let _ = write_frame(
            &mut *w,
            &HelperResponse::Output {
                session_id,
                data_base64,
            },
        );
    }
}

fn terminate_session(session: &HostedSession) {
    if let Ok(mut killer) = session.killer.lock() {
        let _ = killer.kill();
    }
    if let Ok(mut master) = session.master.lock() {
        let _ = master.take();
    }
}
