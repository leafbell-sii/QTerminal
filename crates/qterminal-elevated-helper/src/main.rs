mod pipe_client;
mod pty_host;

use std::sync::{Arc, Mutex};

use qterminal_protocol::{
    read_frame, write_frame, HelperRequest, HelperResponse, HELPER_PROTOCOL_VERSION,
};

use crate::pipe_client::{connect_named_pipe, spawn_parent_watchdog, OverlappedPipeIo};
use crate::pty_host::ElevatedPtyHost;

struct CliArgs {
    pipe_name: String,
    parent_pid: u32,
}

fn parse_args(args: &[String]) -> Option<CliArgs> {
    let mut pipe_name: Option<String> = None;
    let mut parent_pid: Option<u32> = None;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--pipe" if i + 1 < args.len() => {
                pipe_name = Some(args[i + 1].clone());
                i += 2;
            }
            "--parent-pid" if i + 1 < args.len() => {
                parent_pid = args[i + 1].parse::<u32>().ok();
                i += 2;
            }
            _ => i += 1,
        }
    }

    Some(CliArgs {
        pipe_name: pipe_name?,
        parent_pid: parent_pid?,
    })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--version") {
        println!(
            "qterminal-elevated-helper {} (protocol v{})",
            env!("CARGO_PKG_VERSION"),
            HELPER_PROTOCOL_VERSION
        );
        return;
    }

    let Some(cli) = parse_args(&args) else {
        eprintln!("Usage: qterminal-elevated-helper --pipe <name> --parent-pid <pid>");
        std::process::exit(2);
    };

    let Ok(pipe_handle) = connect_named_pipe(&cli.pipe_name) else {
        std::process::exit(1);
    };
    let Ok(mut reader) = OverlappedPipeIo::new(Arc::clone(&pipe_handle)) else {
        std::process::exit(1);
    };
    let Ok(writer) = OverlappedPipeIo::new(Arc::clone(&pipe_handle)) else {
        std::process::exit(1);
    };
    let pipe_writer = Arc::new(Mutex::new(writer));

    // Security handshake: send AuthHello and wait for AuthAck { ok: true }.
    let hello = HelperRequest::AuthHello {
        protocol_version: HELPER_PROTOCOL_VERSION,
        parent_pid: cli.parent_pid,
    };
    if let Ok(mut w) = pipe_writer.lock() {
        if write_frame(&mut *w, &hello).is_err() {
            std::process::exit(1);
        }
    }
    match read_frame::<_, HelperResponse>(&mut reader) {
        Ok(Some(HelperResponse::AuthAck { ok: true })) => {}
        _ => std::process::exit(1),
    }

    let host = Arc::new(ElevatedPtyHost::new(Arc::clone(&pipe_writer)));
    let host_for_watchdog = Arc::clone(&host);
    spawn_parent_watchdog(cli.parent_pid, move || {
        host_for_watchdog.kill_all();
    });

    while let Ok(Some(req)) = read_frame::<_, HelperRequest>(&mut reader) {
        match req {
            HelperRequest::Spawn { request_id, spec } => match host.spawn(spec) {
                Ok((session_id, pid)) => {
                    host.send_response(&HelperResponse::Spawned {
                        request_id,
                        session_id,
                        pid,
                    });
                }
                Err(error) => {
                    host.send_response(&HelperResponse::SpawnFailed { request_id, error });
                }
            },
            HelperRequest::Write {
                session_id,
                data_base64,
            } => host.write(session_id, &data_base64),
            HelperRequest::Resize {
                session_id,
                cols,
                rows,
            } => host.resize(session_id, cols, rows),
            HelperRequest::Kill { session_id } => host.kill(session_id),
            HelperRequest::Ping => host.send_response(&HelperResponse::Pong),
            HelperRequest::Shutdown => break,
            HelperRequest::AuthHello { .. } => {}
        }
    }

    host.kill_all();
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn parses_pipe_and_parent_pid_arguments() {
        let args = vec![
            "qterminal-elevated-helper.exe".to_string(),
            "--pipe".to_string(),
            r"\\.\pipe\qterminal-elevated-abc".to_string(),
            "--parent-pid".to_string(),
            "12345".to_string(),
        ];
        let parsed = parse_args(&args).unwrap();
        assert_eq!(parsed.pipe_name, r"\\.\pipe\qterminal-elevated-abc");
        assert_eq!(parsed.parent_pid, 12345);
    }

    #[test]
    fn helper_protocol_version_is_v1() {
        assert_eq!(HELPER_PROTOCOL_VERSION, 1);
        let json = serde_json::to_string(&HelperResponse::Pong).unwrap();
        assert_eq!(json, r#"{"type":"pong"}"#);
    }
}
