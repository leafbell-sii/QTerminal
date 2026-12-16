pub mod config;
pub mod explorer;
pub mod system;
pub mod terminal;

pub use config::{
    ConfigStoragePort, ExternalAppEventSink, ExternalAppLaunchSpec, ExternalProcessPort,
    GracefulCloseResult,
};
pub use explorer::{
    ClipboardPort, ExternalDragPort, FileSystemPort, GitStatusPort, IconPort, KnownFoldersPort,
    ThumbnailPort, WatcherPort,
};
pub use system::{DesktopNotificationPort, PowerManagementPort};
pub use terminal::{
    AttachedPtySession, PersistentPtyTransportPort, PersistentSpawnMeta, PtyEventSink,
    PtySessionHandle, PtyTransportPort, ShellDiscoveryPort, ShellInitPort,
};

pub trait RuntimeInfoPort: Send + Sync {
    fn app_version(&self) -> String;
    fn platform(&self) -> String;
    fn is_debug_build(&self) -> bool;
}
