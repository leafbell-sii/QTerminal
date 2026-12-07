use std::sync::Arc;

use qterminal_core::{ExplorerService, SystemService};
use qterminal_infra::{
    DirChangedCallback, FsAdapter, IconCacheAdapter, WatcherAdapter, WinClipboardAdapter,
    WindowsRuntimeInfoAdapter,
};

pub struct AppState {
    pub system_service: SystemService,
    pub explorer_service: Arc<ExplorerService>,
}

impl AppState {
    pub fn bootstrap(on_dir_changed: DirChangedCallback) -> Self {
        let runtime_info = Arc::new(WindowsRuntimeInfoAdapter::new());
        let explorer_service = Arc::new(ExplorerService::new(
            Arc::new(FsAdapter::new()),
            Arc::new(WinClipboardAdapter::new()),
            Arc::new(WatcherAdapter::new(on_dir_changed)),
            Arc::new(IconCacheAdapter::new()),
        ));
        Self {
            system_service: SystemService::new(runtime_info),
            explorer_service,
        }
    }
}
