use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use qterminal_core::{
    ConfigService, ConfigStoragePort, DesktopNotificationPort, ExplorerService,
    ExternalAppEventSink, PowerManagementService, PresetService, SystemService, TerminalManager,
    TerminalNotificationCallback,
};
use qterminal_infra::{
    DaemonPipeTransport, DirChangedCallback, DisconnectCallback, ElevatedPipeTransport, FsAdapter,
    GitCliAdapter, IconCacheAdapter, JsonStorageAdapter, LocalConPtyTransport,
    NotificationClickCallback, ProcessManagerAdapter, SessionsChangedCallback,
    ShellDiscoveryAdapter, ShellInitAdapter, WatcherAdapter, WinClipboardAdapter,
    WinKnownFoldersAdapter, WinNotificationAdapter, WinOleDragAdapter, WinPowerManagementAdapter,
    WinThumbnailAdapter, WindowsRuntimeInfoAdapter,
};
use qterminal_protocol::{ExternalAppStatusChangedEvent, SleepPreventionStateDto};

pub type ExternalAppStatusCallback = Arc<dyn Fn(ExternalAppStatusChangedEvent) + Send + Sync>;
pub type SleepPreventionChangedCallback = Arc<dyn Fn(SleepPreventionStateDto) + Send + Sync>;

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
    pub power_service: Arc<PowerManagementService>,
    pub desktop_notifications: Arc<dyn DesktopNotificationPort>,
    pub explorer_service: Arc<ExplorerService>,
    pub terminal_manager: Arc<TerminalManager>,
    pub config_service: Arc<ConfigService>,
    pub preset_service: Arc<PresetService>,
    pub allow_elevated_close: AtomicBool,
}

impl AppState {
    #[allow(clippy::too_many_arguments)]
    pub fn bootstrap(
        on_dir_changed: DirChangedCallback,
        on_helper_disconnected: DisconnectCallback,
        on_external_app_status: ExternalAppStatusCallback,
        on_terminal_sessions_changed: SessionsChangedCallback,
        on_terminal_notification: TerminalNotificationCallback,
        on_notification_clicked: NotificationClickCallback,
        on_sleep_prevention_changed: SleepPreventionChangedCallback,
    ) -> Self {
        let runtime_info = Arc::new(WindowsRuntimeInfoAdapter::new());
        let storage = Arc::new(JsonStorageAdapter::resolve_default());
        let data_dir = PathBuf::from(storage.data_dir());
        let config_service = Arc::new(
            ConfigService::new(storage.clone())
                .with_known_folders(Arc::new(WinKnownFoldersAdapter::new())),
        );
        let power_service = Arc::new(PowerManagementService::new(Arc::new(
            WinPowerManagementAdapter::new(),
        )));
        let desktop_notifications: Arc<dyn DesktopNotificationPort> =
            Arc::new(WinNotificationAdapter::new(Some(on_notification_clicked)));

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
            .with_thumbnail_port(Arc::new(WinThumbnailAdapter::new()))
            .with_external_drag(Arc::new(WinOleDragAdapter::new()))
            .with_git_port(Arc::new(GitCliAdapter::new())),
        );

        let power_for_sessions = Arc::clone(&power_service);
        let sleep_emit_for_sessions = Arc::clone(&on_sleep_prevention_changed);
        let sessions_cb: SessionsChangedCallback = Arc::new(move |sessions| {
            let exited_ids: Vec<String> = sessions
                .iter()
                .filter(|s| s.status == qterminal_protocol::TerminalSessionStatus::Exited)
                .map(|s| s.session_id.clone())
                .collect();
            if !exited_ids.is_empty() {
                if let Some(next_state) = power_for_sessions.release_sessions(&exited_ids) {
                    sleep_emit_for_sessions(next_state);
                }
            }
            on_terminal_sessions_changed(sessions);
        });

        let power_for_elevated = Arc::clone(&power_service);
        let sleep_emit_for_elevated = Arc::clone(&on_sleep_prevention_changed);
        let helper_cb: DisconnectCallback = Arc::new(move |reason, affected_session_ids| {
            if let Some(next_state) = power_for_elevated.release_sessions(&affected_session_ids) {
                sleep_emit_for_elevated(next_state);
            }
            on_helper_disconnected(reason, affected_session_ids);
        });

        let power_for_close = Arc::clone(&power_service);
        let sleep_emit_for_close = Arc::clone(&on_sleep_prevention_changed);
        let on_session_closed = Arc::new(move |session_id: &str| {
            if let Some(next_state) = power_for_close.release_session(session_id) {
                sleep_emit_for_close(next_state);
            }
        });

        let daemon_transport = Arc::new(
            DaemonPipeTransport::new(data_dir, Some(sessions_cb))
                .with_notification_callback(Arc::clone(&on_terminal_notification)),
        );
        let elevated_transport = Arc::new(ElevatedPipeTransport::new(Some(helper_cb)));
        let terminal_manager = Arc::new(
            TerminalManager::new(
                Arc::new(ShellDiscoveryAdapter::new()),
                Arc::new(LocalConPtyTransport::new()),
            )
            .with_persistent_transport(daemon_transport)
            .with_elevated_transport(elevated_transport)
            .with_shell_init(Arc::new(ShellInitAdapter::resolve_default()))
            .with_notification_callback(on_terminal_notification)
            .with_session_closed_callback(on_session_closed),
        );

        if let Ok(bundle) = config_service.load_all() {
            terminal_manager.set_custom_profiles(bundle.settings.custom_shell_profiles);
        }

        Self {
            system_service: SystemService::new(runtime_info),
            power_service,
            desktop_notifications,
            explorer_service,
            terminal_manager,
            config_service,
            preset_service,
            allow_elevated_close: AtomicBool::new(false),
        }
    }
}
