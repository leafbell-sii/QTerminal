pub mod config_service;
pub mod explorer_service;
pub mod power_service;
pub mod preset_service;
pub mod terminal_service;

pub use config_service::ConfigService;
pub use explorer_service::ExplorerService;
pub use power_service::PowerManagementService;
pub use preset_service::PresetService;
pub use terminal_service::{SessionClosedCallback, TerminalManager, TerminalNotificationCallback};

use std::sync::Arc;

use qterminal_protocol::{AppHealthDto, AppResult, HELPER_PROTOCOL_VERSION};

use crate::ports::RuntimeInfoPort;

pub struct SystemService {
    runtime_info: Arc<dyn RuntimeInfoPort>,
}

impl SystemService {
    pub fn new(runtime_info: Arc<dyn RuntimeInfoPort>) -> Self {
        Self { runtime_info }
    }

    pub fn health(&self) -> AppResult<AppHealthDto> {
        Ok(AppHealthDto {
            app_version: self.runtime_info.app_version(),
            protocol_version: HELPER_PROTOCOL_VERSION,
            platform: self.runtime_info.platform(),
            debug_build: self.runtime_info.is_debug_build(),
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    struct FakeRuntimeInfo;

    impl RuntimeInfoPort for FakeRuntimeInfo {
        fn app_version(&self) -> String {
            "0.1.0-test".to_string()
        }

        fn platform(&self) -> String {
            "windows-x86_64".to_string()
        }

        fn is_debug_build(&self) -> bool {
            true
        }
    }

    #[test]
    fn system_service_reports_health_from_port() {
        let svc = SystemService::new(Arc::new(FakeRuntimeInfo));
        let health = svc.health().unwrap();
        assert_eq!(health.app_version, "0.1.0-test");
        assert_eq!(health.protocol_version, HELPER_PROTOCOL_VERSION);
        assert_eq!(health.platform, "windows-x86_64");
        assert!(health.debug_build);
    }
}
