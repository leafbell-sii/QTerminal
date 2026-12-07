use std::sync::Arc;

use qterminal_core::SystemService;
use qterminal_infra::WindowsRuntimeInfoAdapter;

pub struct AppState {
    pub system_service: SystemService,
}

impl AppState {
    pub fn bootstrap() -> Self {
        let runtime_info = Arc::new(WindowsRuntimeInfoAdapter::new());
        Self {
            system_service: SystemService::new(runtime_info),
        }
    }
}
