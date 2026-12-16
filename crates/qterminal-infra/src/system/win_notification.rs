#![allow(unsafe_code)]

use std::sync::{Arc, Once};

use qterminal_core::DesktopNotificationPort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult, DesktopNotificationRequest};
use windows::core::{HSTRING, PCWSTR};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
    REG_OPTION_NON_VOLATILE, REG_SZ,
};
use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows::Win32::UI::WindowsAndMessaging::{
    FlashWindowEx, FLASHWINFO, FLASHW_ALL, FLASHW_TIMERNOFG,
};

const APP_USER_MODEL_ID: &str = "com.qterminal.desktop";
const APP_DISPLAY_NAME: &str = "QTerminal";

pub type NotificationClickCallback = Arc<dyn Fn(String) + Send + Sync>;

static AUMID_INIT: Once = Once::new();

/// Native Windows 10/11 Toast notification + Taskbar flash adapter using WinRT
/// `ToastNotificationManager` and Win32 `FlashWindowEx` (zero extra crate dependencies).
pub struct WinNotificationAdapter {
    on_click: Option<NotificationClickCallback>,
}

impl WinNotificationAdapter {
    pub fn new(on_click: Option<NotificationClickCallback>) -> Self {
        ensure_aumid_registered();
        Self { on_click }
    }
}

impl DesktopNotificationPort for WinNotificationAdapter {
    fn show_toast(&self, request: &DesktopNotificationRequest) -> AppResult<()> {
        ensure_aumid_registered();

        let xml_payload = build_toast_xml(&request.title, &request.body, &request.session_id);
        let doc = XmlDocument::new().map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("XmlDocument::new failed: {e}"))
        })?;
        doc.LoadXml(&HSTRING::from(xml_payload)).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("XmlDocument::LoadXml failed: {e}"))
        })?;

        let toast = ToastNotification::CreateToastNotification(&doc).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("CreateToastNotification failed: {e}"))
        })?;

        if let Some(cb) = self.on_click.clone() {
            let session_id = request.session_id.clone();
            let handler = TypedEventHandler::new(move |_sender, _args| {
                cb(session_id.clone());
                Ok(())
            });
            let _ = toast.Activated(&handler);
        }

        let notifier =
            ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_USER_MODEL_ID))
                .map_err(|e| {
                    AppError::new(AppErrorCode::InternalError, "error.internalError")
                        .with_detail(format!("CreateToastNotifierWithId failed: {e}"))
                })?;

        notifier.Show(&toast).map_err(|e| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail(format!("ToastNotifier::Show failed: {e}"))
        })?;
        Ok(())
    }

    fn flash_taskbar_window(&self, hwnd_raw: isize) -> AppResult<()> {
        if hwnd_raw == 0 {
            return Ok(());
        }
        let info = FLASHWINFO {
            cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
            hwnd: HWND(hwnd_raw as *mut core::ffi::c_void),
            dwFlags: FLASHW_ALL | FLASHW_TIMERNOFG,
            uCount: 3,
            dwTimeout: 0,
        };
        // SAFETY: `info` is stack-allocated with accurate `cbSize` and valid `hwnd`.
        unsafe {
            let _ = FlashWindowEx(&info);
        }
        Ok(())
    }
}

fn ensure_aumid_registered() {
    AUMID_INIT.call_once(|| {
        let wide_aumid: Vec<u16> = APP_USER_MODEL_ID
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        // SAFETY: NUL-terminated UTF-16 AUMID string.
        unsafe {
            let _ = SetCurrentProcessExplicitAppUserModelID(PCWSTR(wide_aumid.as_ptr()));
        }

        // Ensure HKCU AUMID registration so portable and dev builds without a Start Menu shortcut
        // still deliver Windows 10/11 Action Center toast notifications.
        let subkey = format!(r"Software\Classes\AppUserModelId\{APP_USER_MODEL_ID}");
        let wide_subkey: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
        let wide_val_name: Vec<u16> = "DisplayName"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let wide_display: Vec<u16> = APP_DISPLAY_NAME
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();

        // SAFETY: Standard HKCU registry key creation & REG_SZ write; non-fatal if blocked.
        unsafe {
            let mut hkey = HKEY::default();
            if RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(wide_subkey.as_ptr()),
                Some(0),
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                None,
                &mut hkey,
                None,
            )
            .is_ok()
            {
                let bytes = std::slice::from_raw_parts(
                    wide_display.as_ptr().cast::<u8>(),
                    wide_display.len() * std::mem::size_of::<u16>(),
                );
                let _ = RegSetValueExW(
                    hkey,
                    PCWSTR(wide_val_name.as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                );
                let _ = RegCloseKey(hkey);
            }
        }
    });
}

fn build_toast_xml(title: &str, body: &str, session_id: &str) -> String {
    let escaped_title = escape_xml(title);
    let escaped_body = escape_xml(body);
    let escaped_session = escape_xml(session_id);
    format!(
        r#"<toast launch="session={escaped_session}"><visual><binding template="ToastGeneric"><text>{escaped_title}</text><text>{escaped_body}</text></binding></visual></toast>"#
    )
}

fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_xml_special_characters_in_toast_payload() {
        let xml = build_toast_xml("Build <ok> & done", "Exit '0' \"main\"", "bg-1");
        assert!(xml.contains("Build &lt;ok&gt; &amp; done"));
        assert!(xml.contains("Exit &apos;0&apos; &quot;main&quot;"));
        assert!(xml.contains(r#"launch="session=bg-1""#));
    }
}
