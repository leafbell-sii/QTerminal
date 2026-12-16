mod console_attach;
mod pipe_server;
mod session_host;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use qterminal_protocol::{
    read_frame, write_frame, DaemonMetadataFile, DaemonRequest, DaemonResponse,
    DAEMON_PROTOCOL_VERSION,
};

use crate::pipe_server::{
    accept_pipe_client, acquire_single_instance_mutex, create_daemon_named_pipe, disconnect_pipe,
    verify_client_same_user, OverlappedPipeIo, OwnedHandle,
};
use crate::session_host::{send_to_writer, DaemonPtyHost};

const DEFAULT_IDLE_EXIT_SECS: u64 = 10;

struct CliArgs {
    pipe_name: String,
    data_dir: PathBuf,
    mutex_name: Option<String>,
    enforce_dacl: bool,
    idle_exit_secs: u64,
}

fn parse_args(args: &[String]) -> Option<CliArgs> {
    let mut pipe_name: Option<String> = None;
    let mut data_dir: Option<PathBuf> = None;
    let mut mutex_name: Option<String> = None;
    let mut enforce_dacl = true;
    let mut idle_exit_secs = DEFAULT_IDLE_EXIT_SECS;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--pipe" if i + 1 < args.len() => {
                pipe_name = Some(args[i + 1].clone());
                i += 2;
            }
            "--data-dir" if i + 1 < args.len() => {
                data_dir = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--mutex" if i + 1 < args.len() => {
                mutex_name = Some(args[i + 1].clone());
                i += 2;
            }
            "--no-dacl" => {
                enforce_dacl = false;
                i += 1;
            }
            "--idle-exit-secs" if i + 1 < args.len() => {
                if let Ok(secs) = args[i + 1].parse::<u64>() {
                    idle_exit_secs = secs;
                }
                i += 2;
            }
            _ => i += 1,
        }
    }

    Some(CliArgs {
        pipe_name: pipe_name?,
        data_dir: data_dir?,
        mutex_name,
        enforce_dacl,
        idle_exit_secs,
    })
}

fn metadata_path(data_dir: &Path) -> PathBuf {
    data_dir.join("pty-daemon.json")
}

fn write_metadata(data_dir: &Path, pipe_name: &str) {
    let _ = fs::create_dir_all(data_dir);
    let meta = DaemonMetadataFile {
        protocol_version: DAEMON_PROTOCOL_VERSION,
        daemon_pid: std::process::id(),
        pipe_name: pipe_name.to_string(),
        started_at_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    };
    if let Ok(json) = serde_json::to_string_pretty(&meta) {
        let target = metadata_path(data_dir);
        let tmp = data_dir.join(format!("pty-daemon.json.tmp.{}", std::process::id()));
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &target);
        }
    }
}

fn remove_metadata(data_dir: &Path) {
    let _ = fs::remove_file(metadata_path(data_dir));
}

struct AttachConsoleArgs {
    pipe_name: String,
    session_id: String,
}

fn parse_attach_console_args(args: &[String]) -> Option<AttachConsoleArgs> {
    if !args.iter().any(|a| a == "--attach-console") {
        return None;
    }
    let mut pipe_name: Option<String> = None;
    let mut session_id: Option<String> = None;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--pipe" if i + 1 < args.len() => {
                pipe_name = Some(args[i + 1].clone());
                i += 2;
            }
            "--session" if i + 1 < args.len() => {
                session_id = Some(args[i + 1].clone());
                i += 2;
            }
            _ => i += 1,
        }
    }
    Some(AttachConsoleArgs {
        pipe_name: pipe_name?,
        session_id: session_id?,
    })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--version") {
        println!(
            "qterminal-pty-daemon {} (protocol v{})",
            env!("CARGO_PKG_VERSION"),
            DAEMON_PROTOCOL_VERSION
        );
        return;
    }

    if let Some(attach) = parse_attach_console_args(&args) {
        let code = console_attach::run_console_attach(&attach.pipe_name, &attach.session_id);
        std::process::exit(code);
    }

    let Some(cli) = parse_args(&args) else {
        std::process::exit(2);
    };

    let _mutex_guard = if let Some(ref mutex_name) = cli.mutex_name {
        match acquire_single_instance_mutex(mutex_name) {
            Ok(Some(guard)) => Some(guard),
            Ok(None) => return, // Another daemon already owns this data_dir.
            Err(_) => std::process::exit(1),
        }
    } else {
        None
    };

    write_metadata(&cli.data_dir, &cli.pipe_name);

    let host = Arc::new(DaemonPtyHost::new());
    let shutdown_flag = Arc::new(AtomicBool::new(false));

    // Idle monitor: exit cleanly when 0 running sessions and 0 clients persist for idle_exit_secs.
    let host_for_idle = Arc::clone(&host);
    let data_dir_for_idle = cli.data_dir.clone();
    let shutdown_for_idle = Arc::clone(&shutdown_flag);
    let idle_limit = Duration::from_secs(cli.idle_exit_secs);
    let _ = thread::Builder::new()
        .name("qt-daemon-idle".to_string())
        .spawn(move || {
            let mut idle_since: Option<Instant> = None;
            loop {
                thread::sleep(Duration::from_secs(1));
                if shutdown_for_idle.load(Ordering::Relaxed) {
                    remove_metadata(&data_dir_for_idle);
                    std::process::exit(0);
                }
                if host_for_idle.running_session_count() == 0 && host_for_idle.client_count() == 0 {
                    let started = idle_since.get_or_insert_with(Instant::now);
                    if started.elapsed() >= idle_limit {
                        remove_metadata(&data_dir_for_idle);
                        std::process::exit(0);
                    }
                } else {
                    idle_since = None;
                }
            }
        });

    while !shutdown_flag.load(Ordering::Relaxed) {
        let Ok(pipe) = create_daemon_named_pipe(&cli.pipe_name, cli.enforce_dacl) else {
            thread::sleep(Duration::from_millis(100));
            continue;
        };
        let pipe_arc = Arc::new(pipe);
        if accept_pipe_client(&pipe_arc).is_err() {
            continue;
        }
        if cli.enforce_dacl && verify_client_same_user(&pipe_arc).is_err() {
            continue;
        }

        let host_clone = Arc::clone(&host);
        let shutdown_clone = Arc::clone(&shutdown_flag);
        let _ = thread::Builder::new()
            .name("qt-daemon-client".to_string())
            .spawn(move || {
                handle_client(pipe_arc, host_clone, shutdown_clone);
            });
    }

    host.kill_all();
    remove_metadata(&cli.data_dir);
}

fn handle_client(
    pipe: Arc<OwnedHandle>,
    host: Arc<DaemonPtyHost>,
    shutdown_flag: Arc<AtomicBool>,
) {
    let Ok(mut reader) = OverlappedPipeIo::new(Arc::clone(&pipe)) else {
        disconnect_pipe(&pipe);
        return;
    };
    let Ok(mut writer) = OverlappedPipeIo::new(Arc::clone(&pipe)) else {
        disconnect_pipe(&pipe);
        return;
    };

    // Handshake: expect AuthHello
    let hello: Option<DaemonRequest> = match read_frame(&mut reader) {
        Ok(frame) => frame,
        Err(_) => {
            disconnect_pipe(&pipe);
            return;
        }
    };
    let auth_ok = matches!(
        hello,
        Some(DaemonRequest::AuthHello {
            protocol_version,
            ..
        }) if protocol_version == DAEMON_PROTOCOL_VERSION
    );

    let _ = write_frame(
        &mut writer,
        &DaemonResponse::AuthAck {
            ok: auth_ok,
            daemon_pid: std::process::id(),
            protocol_version: DAEMON_PROTOCOL_VERSION,
        },
    );
    if !auth_ok {
        disconnect_pipe(&pipe);
        return;
    }

    let writer_arc = Arc::new(Mutex::new(writer));
    let client_id = host.register_client(Arc::clone(&writer_arc));

    while let Ok(Some(req)) = read_frame::<_, DaemonRequest>(&mut reader) {
        match req {
            DaemonRequest::AuthHello { .. } => {}
            DaemonRequest::Spawn { request_id, spec } => {
                match host.spawn(client_id, Arc::clone(&writer_arc), spec) {
                    Ok(session) => send_to_writer(
                        &writer_arc,
                        &DaemonResponse::Spawned {
                            request_id,
                            session,
                        },
                    ),
                    Err(error) => send_to_writer(
                        &writer_arc,
                        &DaemonResponse::SpawnFailed { request_id, error },
                    ),
                }
            }
            DaemonRequest::ListSessions { request_id } => {
                let sessions = host.list_sessions();
                send_to_writer(
                    &writer_arc,
                    &DaemonResponse::SessionList {
                        request_id,
                        sessions,
                    },
                );
            }
            DaemonRequest::Attach {
                request_id,
                session_id,
            } => match host.attach(client_id, Arc::clone(&writer_arc), &session_id) {
                Ok((session, replay_base64)) => send_to_writer(
                    &writer_arc,
                    &DaemonResponse::Attached {
                        request_id,
                        session,
                        replay_base64,
                    },
                ),
                Err(error) => send_to_writer(
                    &writer_arc,
                    &DaemonResponse::RequestFailed { request_id, error },
                ),
            },
            DaemonRequest::Detach { session_id } => {
                host.detach(client_id, &session_id);
            }
            DaemonRequest::UpdateBinding {
                session_id,
                pane_id,
                tab_id,
            } => {
                host.update_binding(&session_id, pane_id, tab_id);
            }
            DaemonRequest::Write {
                session_id,
                data_base64,
            } => {
                host.write(&session_id, &data_base64);
            }
            DaemonRequest::Resize {
                session_id,
                cols,
                rows,
            } => {
                host.resize(&session_id, cols, rows);
            }
            DaemonRequest::Kill {
                request_id,
                session_id,
            } => {
                let killed_count = host.kill(&session_id);
                send_to_writer(
                    &writer_arc,
                    &DaemonResponse::Killed {
                        request_id,
                        killed_count,
                    },
                );
            }
            DaemonRequest::KillAll { request_id } => {
                let killed_count = host.kill_all();
                send_to_writer(
                    &writer_arc,
                    &DaemonResponse::Killed {
                        request_id,
                        killed_count,
                    },
                );
            }
            DaemonRequest::Ping => {
                send_to_writer(&writer_arc, &DaemonResponse::Pong);
            }
            DaemonRequest::Shutdown => {
                shutdown_flag.store(true, Ordering::Relaxed);
                break;
            }
        }
    }

    host.unregister_client(client_id);
    pipe.cancel_io();
    disconnect_pipe(&pipe);
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn parses_daemon_cli_args() {
        let args = vec![
            "qterminal-pty-daemon.exe".to_string(),
            "--pipe".to_string(),
            r"\\.\pipe\qterminal-pty-daemon-abc".to_string(),
            "--data-dir".to_string(),
            r"C:\Temp\qt".to_string(),
            "--mutex".to_string(),
            r"Local\QTerminalPtyDaemon-abc".to_string(),
            "--idle-exit-secs".to_string(),
            "30".to_string(),
        ];
        let parsed = parse_args(&args).unwrap();
        assert_eq!(parsed.pipe_name, r"\\.\pipe\qterminal-pty-daemon-abc");
        assert_eq!(parsed.data_dir, PathBuf::from(r"C:\Temp\qt"));
        assert_eq!(
            parsed.mutex_name.as_deref(),
            Some(r"Local\QTerminalPtyDaemon-abc")
        );
        assert!(parsed.enforce_dacl);
        assert_eq!(parsed.idle_exit_secs, 30);
    }

    #[test]
    fn parses_attach_console_cli_args() {
        let args = vec![
            "qterminal-pty-daemon.exe".to_string(),
            "--attach-console".to_string(),
            "--pipe".to_string(),
            r"\\.\pipe\qterminal-pty-daemon-v3-abc".to_string(),
            "--session".to_string(),
            "bg-4".to_string(),
        ];
        let parsed = parse_attach_console_args(&args).unwrap();
        assert_eq!(parsed.pipe_name, r"\\.\pipe\qterminal-pty-daemon-v3-abc");
        assert_eq!(parsed.session_id, "bg-4");
    }
}
