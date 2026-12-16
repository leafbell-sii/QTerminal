use std::sync::Arc;

use qterminal_protocol::{
    AppResult, BackgroundTerminalDto, PtyStreamEvent, ShellKind, ShellProfile,
};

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

#[derive(Debug, Clone)]
pub struct PersistentSpawnMeta {
    pub shell_profile_id: String,
    pub shell_kind: ShellKind,
    pub wsl_distro: Option<String>,
    pub enable_osc_sync: bool,
    pub pane_id: Option<String>,
    pub tab_id: Option<String>,
}

pub struct AttachedPtySession {
    pub handle: Arc<dyn PtySessionHandle>,
    pub info: BackgroundTerminalDto,
}

/// Transport backed by the persistent `qterminal-pty-daemon` process so sessions
/// survive QTerminal UI exit/restart and can be listed, attached, detached, or killed.
pub trait PersistentPtyTransportPort: Send + Sync {
    fn spawn_persistent(
        &self,
        spec: SpawnCommandSpec,
        meta: PersistentSpawnMeta,
        on_event: PtyEventSink,
    ) -> AppResult<AttachedPtySession>;

    fn list_sessions(&self) -> AppResult<Vec<BackgroundTerminalDto>>;

    fn attach(
        &self,
        session_id: &str,
        on_event: PtyEventSink,
    ) -> AppResult<AttachedPtySession>;

    fn detach(&self, session_id: &str) -> AppResult<()>;

    fn update_binding(
        &self,
        session_id: &str,
        pane_id: Option<&str>,
        tab_id: Option<&str>,
    ) -> AppResult<()>;

    fn kill_session(&self, session_id: &str) -> AppResult<()>;

    fn kill_all_sessions(&self) -> AppResult<u32>;

    fn popout_to_windows_terminal(
        &self,
        _session_id: &str,
        _title: Option<&str>,
    ) -> AppResult<()> {
        Err(qterminal_protocol::AppError::new(
            qterminal_protocol::AppErrorCode::InternalError,
            "error.internalError",
        )
        .with_detail("Windows Terminal popout is not supported by this transport"))
    }
}

pub trait ShellDiscoveryPort: Send + Sync {
    fn discover_shells(&self) -> Vec<ShellProfile>;
}

/// Provides paths to non-invasive, read-only shell init scripts for OSC CWD/prompt sync.
pub trait ShellInitPort: Send + Sync {
    fn ensure_init_script(&self, kind: ShellKind) -> Option<String>;
}
