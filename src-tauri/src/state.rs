use std::sync::Arc;

use qterminal_core::{
    ConfigService, ExplorerService, ExternalAppEventSink, PresetService, SystemService,
    TerminalManager,
};
use qterminal_infra::{
    DirChangedCallback, DisconnectCallback, ElevatedPipeTransport, FsAdapter, IconCacheAdapter,
    JsonStorageAdapter, LocalConPtyTransport, ProcessManagerAdapter, ShellDiscoveryAdapter,
    ShellInitAdapter, WatcherAdapter, WinClipboardAdapter, WinOleDragAdapter,
    WindowsRuntimeInfoAdapter,
};
use qterminal_protocol::ExternalAppStatusChangedEvent;

pub type ExternalAppStatusCallback = Arc<dyn Fn(ExternalAppStatusChangedEvent) + Send + Sync>;

struct CallbackExternalAppSink {
    cb: ExternalAppStatusCallback,
}

impl ExternalAppEventSink for CallbackExternalAppSink {
    fn emit_status_changed(&self, event: ExternalAppStatusChangedEvent) {
        (self.cb)(event);
    }
}

pub struct AppState {
    pub system_service: SystemService,
    pub explorer_service: Arc<ExplorerService>,
    pub terminal_manager: Arc<TerminalManager>,
    pub config_service: Arc<ConfigService>,
    pub preset_service: Arc<PresetService>,
}

impl AppState {
    pub fn bootstrap(
        on_dir_changed: DirChangedCallback,
        on_helper_disconnected: DisconnectCallback,
        on_external_app_status: ExternalAppStatusCallback,
    ) -> Self {
        let runtime_info = Arc::new(WindowsRuntimeInfoAdapter::new());
        let storage = Arc::new(JsonStorageAdapter::resolve_default());
        let config_service = Arc::new(ConfigService::new(storage.clone()));
        let process_manager = Arc::new(ProcessManagerAdapter::new(Arc::new(
            CallbackExternalAppSink {
                cb: on_external_app_status,
            },
        )));
        let preset_service = Arc::new(PresetService::new(storage, process_manager));

        let explorer_service = Arc::new(
            ExplorerService::new(
                Arc::new(FsAdapter::new()),
                Arc::new(WinClipboardAdapter::new()),
                Arc::new(WatcherAdapter::new(on_dir_changed)),
                Arc::new(IconCacheAdapter::new()),
            )
            .with_external_drag(Arc::new(WinOleDragAdapter::new())),
        );
        let elevated_transport = Arc::new(ElevatedPipeTransport::new(Some(on_helper_disconnected)));
        let terminal_manager = Arc::new(
            TerminalManager::new(
                Arc::new(ShellDiscoveryAdapter::new()),
                Arc::new(LocalConPtyTransport::new()),
            )
            .with_elevated_transport(elevated_transport)
            .with_shell_init(Arc::new(ShellInitAdapter::resolve_default())),
        );

        if let Ok(bundle) = config_service.load_all() {
            terminal_manager.set_custom_profiles(bundle.settings.custom_shell_profiles);
        }

        Self {
            system_service: SystemService::new(runtime_info),
            explorer_service,
            terminal_manager,
            config_service,
            preset_service,
        }
    }
}
