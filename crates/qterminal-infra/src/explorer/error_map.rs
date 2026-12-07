use std::io::ErrorKind;

use qterminal_protocol::{AppError, AppErrorCode};

pub fn map_io_error(err: &std::io::Error, path: &str) -> AppError {
    let (code, key) = match err.kind() {
        ErrorKind::NotFound => (AppErrorCode::NotFound, "error.notFound"),
        ErrorKind::PermissionDenied => (AppErrorCode::PermissionDenied, "error.permissionDenied"),
        ErrorKind::AlreadyExists => (AppErrorCode::AlreadyExists, "error.alreadyExists"),
        ErrorKind::InvalidInput => (AppErrorCode::InvalidPath, "error.invalidPath"),
        _ => (AppErrorCode::IoError, "error.ioError"),
    };
    AppError::new(code, key)
        .with_param("path", path)
        .with_detail(err.to_string())
}

pub fn encode_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Expands Windows `%VAR%` environment variables in a user-provided path.
pub fn expand_env_vars(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if chars[i] == '%' {
            if let Some(end_offset) = chars[i + 1..].iter().position(|&c| c == '%') {
                let end = i + 1 + end_offset;
                if end > i + 1 {
                    let var_name: String = chars[i + 1..end].iter().collect();
                    if let Ok(val) = std::env::var(&var_name) {
                        result.push_str(&val);
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        result.push(chars[i]);
        i += 1;
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_known_windows_env_vars() {
        std::env::set_var("QTERMINAL_TEST_DIR", "C:\\TestRoot");
        assert_eq!(
            expand_env_vars("%QTERMINAL_TEST_DIR%\\sub"),
            "C:\\TestRoot\\sub"
        );
        assert_eq!(expand_env_vars("C:\\Plain\\Path"), "C:\\Plain\\Path");
    }
}
