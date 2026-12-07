use qterminal_core::RuntimeInfoPort;

#[derive(Debug, Default)]
pub struct WindowsRuntimeInfoAdapter;

impl WindowsRuntimeInfoAdapter {
    pub fn new() -> Self {
        Self
    }
}

impl RuntimeInfoPort for WindowsRuntimeInfoAdapter {
    fn app_version(&self) -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }

    fn platform(&self) -> String {
        format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
    }

    fn is_debug_build(&self) -> bool {
        cfg!(debug_assertions)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_info_adapter_reports_current_platform() {
        let adapter = WindowsRuntimeInfoAdapter::new();
        assert!(!adapter.app_version().is_empty());
        assert!(adapter.platform().contains(std::env::consts::ARCH));
    }
}
