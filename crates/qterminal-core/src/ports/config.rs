use qterminal_protocol::{
    AppResult, DuplicatePolicy, ExternalAppStatusChangedEvent, OnPresetSwitchPolicy,
    TrackedProcessDto,
};

pub trait ConfigStoragePort: Send + Sync {
    fn data_dir(&self) -> String;
    fn is_portable(&self) -> bool;
    fn read_raw(&self, relative_path: &str) -> AppResult<Option<String>>;
    fn write_atomic(&self, relative_path: &str, content: &str) -> AppResult<()>;
    fn backup_version(&self, relative_path: &str, from_version: u32, raw: &str) -> AppResult<()>;
    fn delete_file(&self, relative_path: &str) -> AppResult<()>;
    fn list_preset_ids(&self) -> AppResult<Vec<String>>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExternalAppLaunchSpec {
    pub preset_id: String,
    pub app_id: String,
    pub app_name: String,
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub duplicate_policy: DuplicatePolicy,
    pub on_preset_switch: OnPresetSwitchPolicy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GracefulCloseResult {
    Closed,
    TimedOut,
    AlreadyExited,
}

pub trait ExternalAppEventSink: Send + Sync {
    fn emit_status_changed(&self, event: ExternalAppStatusChangedEvent);
}

pub trait ExternalProcessPort: Send + Sync {
    fn is_executable_running(&self, executable: &str) -> bool;
    fn launch(&self, spec: ExternalAppLaunchSpec) -> AppResult<TrackedProcessDto>;
    fn list_tracked(&self) -> Vec<TrackedProcessDto>;
    fn untrack(&self, pid: u32);
    fn close_graceful(&self, pid: u32, timeout_ms: u64) -> AppResult<GracefulCloseResult>;
    fn terminate(&self, pid: u32) -> AppResult<()>;
}
