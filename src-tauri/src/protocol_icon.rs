use tauri::http::{header, Response, StatusCode};
use tauri::Manager;

use crate::state::AppState;

pub const ICON_PROTOCOL_SCHEME: &str = "qt-icon";

pub fn handle_icon_request<R: tauri::Runtime>(
    ctx: tauri::UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let query = request.uri().query().unwrap_or("");
    let mut icon_key = String::new();
    let mut size: u32 = 16;

    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            match k {
                "key" => icon_key = percent_decode(v),
                "size" => {
                    if let Ok(parsed) = v.parse::<u32>() {
                        size = parsed;
                    }
                }
                _ => {}
            }
        }
    }

    if icon_key.is_empty() {
        return error_response(StatusCode::BAD_REQUEST, b"missing icon key");
    }

    let state = ctx.app_handle().state::<AppState>();
    match state.explorer_service.get_icon_png(&icon_key, size) {
        Ok(png_bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "image/png")
            .header(header::CACHE_CONTROL, "public, max-age=86400")
            .body(png_bytes)
            .unwrap_or_else(|_| Response::new(Vec::new())),
        Err(_) => error_response(StatusCode::NOT_FOUND, b"icon not found"),
    }
}

fn error_response(status: StatusCode, body: &[u8]) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(body.to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
