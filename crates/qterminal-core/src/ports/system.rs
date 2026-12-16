use qterminal_protocol::{AppResult, DesktopNotificationRequest};

pub trait PowerManagementPort: Send + Sync {
    fn acquire_system_awake(&self, reason: &str) -> AppResult<()>;
    fn release_system_awake(&self) -> AppResult<()>;
}

pub trait DesktopNotificationPort: Send + Sync {
    fn show_toast(&self, request: &DesktopNotificationRequest) -> AppResult<()>;
    fn flash_taskbar_window(&self, hwnd_raw: isize) -> AppResult<()>;
}
