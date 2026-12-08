pub mod config;
pub mod explorer;
pub mod terminal;

pub use config::{
    ConfigStoragePort, ExternalAppEventSink, ExternalAppLaunchSpec, ExternalProcessPort,
    GracefulCloseResult,
};
pub use explorer::{ClipboardPort, ExternalDragPort, FileSystemPort, IconPort, WatcherPort};
pub use terminal::{
    PtyEventSink, PtySessionHandle, PtyTransportPort, ShellDiscoveryPort, ShellInitPort,
};

pub trait RuntimeInfoPort: Send + Sync {
    fn app_version(&self) -> String;
    fn platform(&self) -> String;
    fn is_debug_build(&self) -> bool;
}
