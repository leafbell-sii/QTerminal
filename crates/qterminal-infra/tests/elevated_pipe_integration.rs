#![allow(clippy::unwrap_used)]

use std::collections::BTreeMap;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use qterminal_core::ports::{PtyEventSink, PtyTransportPort};
use qterminal_core::terminal::SpawnCommandSpec;
use qterminal_infra::terminal::win_pipe_security::{
    connect_pipe_client, create_restricted_named_pipe, generate_pipe_name, OverlappedPipeIo,
};
use qterminal_infra::ElevatedPipeTransport;
use qterminal_protocol::{
    read_frame, write_frame, HelperRequest, HelperResponse, PtyStreamEvent,
    HELPER_PROTOCOL_VERSION,
};

#[test]
fn creates_csprng_named_pipe_with_restricted_dacl() {
    let pipe_name = generate_pipe_name().unwrap();
    assert!(pipe_name.starts_with(r"\\.\pipe\qterminal-elevated-"));
    assert_eq!(pipe_name.len(), r"\\.\pipe\qterminal-elevated-".len() + 64);
    let _pipe = create_restricted_named_pipe(&pipe_name, true).unwrap();
}

#[test]
fn named_pipe_transport_completes_handshake_multiplex_and_shutdown() {
    let helper_thread_handle = Arc::new(Mutex::new(None::<thread::JoinHandle<()>>));
    let helper_slot = Arc::clone(&helper_thread_handle);

    let transport = ElevatedPipeTransport::with_custom_launcher(
        Arc::new(move |pipe_name, parent_pid| {
            let pipe_name = pipe_name.to_string();
            let handle = thread::spawn(move || {
                let pipe = Arc::new(connect_pipe_client(&pipe_name).unwrap());
                let mut reader = OverlappedPipeIo::new(Arc::clone(&pipe)).unwrap();
                let mut writer = OverlappedPipeIo::new(Arc::clone(&pipe)).unwrap();

                write_frame(
                    &mut writer,
                    &HelperRequest::AuthHello {
                        protocol_version: HELPER_PROTOCOL_VERSION,
                        parent_pid,
                    },
                )
                .unwrap();

                let ack: HelperResponse = read_frame(&mut reader).unwrap().unwrap();
                assert_eq!(ack, HelperResponse::AuthAck { ok: true });

                while let Ok(Some(req)) = read_frame::<_, HelperRequest>(&mut reader) {
                    match req {
                        HelperRequest::Spawn { request_id, .. } => {
                            write_frame(
                                &mut writer,
                                &HelperResponse::Spawned {
                                    request_id,
                                    session_id: 7,
                                    pid: 4242,
                                },
                            )
                            .unwrap();
                        }
                        HelperRequest::Write {
                            session_id,
                            data_base64,
                        } => {
                            // Echo back received bytes and exit cleanly.
                            write_frame(
                                &mut writer,
                                &HelperResponse::Output {
                                    session_id,
                                    data_base64,
                                },
                            )
                            .unwrap();
                            write_frame(
                                &mut writer,
                                &HelperResponse::Exited {
                                    session_id,
                                    exit_code: Some(0),
                                },
                            )
                            .unwrap();
                        }
                        HelperRequest::Shutdown => break,
                        _ => {}
                    }
                }
            });
            *helper_slot.lock().unwrap() = Some(handle);
            Ok(())
        }),
        false,
        None,
    );

    let (ev_tx, ev_rx) = mpsc::channel::<PtyStreamEvent>();
    let sink: PtyEventSink = Arc::new(move |ev| {
        let _ = ev_tx.send(ev);
    });

    let spec = SpawnCommandSpec {
        executable: "cmd.exe".to_string(),
        args: vec![],
        cwd: Some(r"C:\".to_string()),
        env: BTreeMap::new(),
        cols: 80,
        rows: 24,
    };

    let session = transport.spawn(spec, sink).unwrap();
    assert_eq!(session.pid(), 4242);

    session.write(b"hello-pipe").unwrap();

    let first = ev_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        first,
        PtyStreamEvent::Output {
            data_base64: BASE64.encode(b"hello-pipe"),
        }
    );

    let second = ev_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(second, PtyStreamEvent::Exited { exit_code: Some(0) });

    transport.shutdown();
    let handle = helper_thread_handle.lock().unwrap().take();
    if let Some(h) = handle {
        h.join().unwrap();
    }
}
