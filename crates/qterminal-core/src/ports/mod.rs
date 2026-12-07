pub mod explorer;

pub use explorer::{ClipboardPort, FileSystemPort, IconPort, WatcherPort};

pub trait RuntimeInfoPort: Send + Sync {
    fn app_version(&self) -> String;
    fn platform(&self) -> String;
    fn is_debug_build(&self) -> bool;
}
