use tauri::http::{header, Response, StatusCode};

pub const ICON_PROTOCOL_SCHEME: &str = "qt-icon";

pub fn handle_icon_request<R: tauri::Runtime>(
    _ctx: tauri::UriSchemeContext<'_, R>,
    _request: tauri::http::Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    // Phase 2 wires SHGetFileInfoW + 512 LRU IconCacheAdapter here.
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(b"qt-icon protocol not yet populated".to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}
