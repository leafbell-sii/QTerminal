use std::sync::Arc;

use qterminal_core::{ExplorerService, SystemService, TerminalManager};
use qterminal_infra::{
    DirChangedCallback, DisconnectCallback, ElevatedPipeTransport, FsAdapter, IconCacheAdapter,
    LocalConPtyTransport, ShellDiscoveryAdapter, ShellInitAdapter, WatcherAdapter,
    WinClipboardAdapter, WindowsRuntimeInfoAdapter,
};

pub struct AppState {
    pub system_service: SystemService,
    pub explorer_service: Arc<ExplorerService>,
    pub terminal_manager: Arc<TerminalManager>,
}

impl AppState {
    pub fn bootstrap(
        on_dir_changed: DirChangedCallback,
        on_helper_disconnected: DisconnectCallback,
    ) -> Self {
        let runtime_info = Arc::new(WindowsRuntimeInfoAdapter::new());
        let explorer_service = Arc::new(ExplorerService::new(
            Arc::new(FsAdapter::new()),
            Arc::new(WinClipboardAdapter::new()),
            Arc::new(WatcherAdapter::new(on_dir_changed)),
            Arc::new(IconCacheAdapter::new()),
        ));
        let elevated_transport = Arc::new(ElevatedPipeTransport::new(Some(on_helper_disconnected)));
        let terminal_manager = Arc::new(
            TerminalManager::new(
                Arc::new(ShellDiscoveryAdapter::new()),
                Arc::new(LocalConPtyTransport::new()),
            )
            .with_elevated_transport(elevated_transport)
            .with_shell_init(Arc::new(ShellInitAdapter::resolve_default())),
        );
        Self {
            system_service: SystemService::new(runtime_info),
            explorer_service,
            terminal_manager,
        }
    }
}
