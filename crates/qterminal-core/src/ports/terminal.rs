use std::sync::Arc;

use qterminal_protocol::{AppResult, PtyStreamEvent, ShellKind, ShellProfile};

use crate::terminal::SpawnCommandSpec;

pub type PtyEventSink = Arc<dyn Fn(PtyStreamEvent) + Send + Sync>;

pub trait PtySessionHandle: Send + Sync {
    fn pid(&self) -> u32;
    fn write(&self, data: &[u8]) -> AppResult<()>;
    fn resize(&self, cols: u16, rows: u16) -> AppResult<()>;
    fn kill(&self) -> AppResult<()>;
}

pub trait PtyTransportPort: Send + Sync {
    fn spawn(
        &self,
        spec: SpawnCommandSpec,
        on_event: PtyEventSink,
    ) -> AppResult<Arc<dyn PtySessionHandle>>;
}

pub trait ShellDiscoveryPort: Send + Sync {
    fn discover_shells(&self) -> Vec<ShellProfile>;
}

/// Provides paths to non-invasive, read-only shell init scripts for OSC CWD/prompt sync.
pub trait ShellInitPort: Send + Sync {
    fn ensure_init_script(&self, kind: ShellKind) -> Option<String>;
}
