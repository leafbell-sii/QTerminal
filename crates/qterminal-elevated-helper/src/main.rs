use qterminal_protocol::{HelperResponse, HELPER_PROTOCOL_VERSION};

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

    // Phase 4 implements the ACL-protected Named Pipe client, ConPTY host, and parent PID watchdog.
    let ping_ack = HelperResponse::Pong;
    if let Ok(serialized) = serde_json::to_string(&ping_ack) {
        println!("{serialized}");
    }
}

#[cfg(test)]
mod tests {
    use qterminal_protocol::{HelperResponse, HELPER_PROTOCOL_VERSION};

    #[test]
    fn helper_protocol_version_is_v1() {
        assert_eq!(HELPER_PROTOCOL_VERSION, 1);
        let json = serde_json::to_string(&HelperResponse::Pong).unwrap();
        assert_eq!(json, r#"{"type":"pong"}"#);
    }
}
