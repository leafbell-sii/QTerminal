pub mod daemon_wire;
pub mod error;
pub mod explorer;
pub mod helper_wire;
pub mod preset;
pub mod settings;
pub mod system;
pub mod terminal;

pub use daemon_wire::{
    DaemonMetadataFile, DaemonRequest, DaemonResponse, DaemonSpawnSpec, DAEMON_PROTOCOL_VERSION,
};
pub use error::{AppError, AppErrorCode, AppResult};
pub use explorer::{
    BatchOpFailure, BatchOpResult, ClipboardFileEffect, ClipboardFiles, ConflictPolicy,
    CreateItemResult, DirListing, DriveInfo, DriveType, EntryKind, ExternalDragEffect,
    ExternalDragResult, FileColorConfig, FileColorRule, FileContentDto, FileEntry, FilePreviewKind,
    FsDirChangedEvent, GitDirStatusDto, GitFileStatus, GitStatusEntry, KnownFoldersDto,
    RenameItemResult, WriteFileResult,
};
pub use helper_wire::{
    read_frame, write_frame, HelperRequest, HelperResponse, HelperSpawnSpec,
    HELPER_MAX_FRAME_BYTES, HELPER_PROTOCOL_VERSION,
};
pub use preset::{
    DuplicatePolicy, ExternalAppActionOutcome, ExternalAppActionStatus, ExternalAppApplyReport,
    ExternalAppConfig, ExternalAppStatusChangedEvent, LayoutNodeDto, OnPresetSwitchPolicy,
    PaneKindDto, PaneViewModeDto, Preset, PresetPaneDto, PresetSummary, PresetTabDto,
    SplitDirectionDto, TrackedProcessDto, PRESET_SCHEMA_VERSION,
};
pub use settings::{
    AllConfigBundle, AppSettings, CursorStyle, DirSortPreference, DirViewModePreference,
    ExplorerSettings, ExplorerViewMode, FavoriteNode, FontSettings, KeybindingOverridesFile,
    LocaleCode, SessionState, SortField, SortOrder, StartupSettings, TerminalSettings, ThemeMode,
    UiDensity, WindowBounds, WindowStateFile, WorkspaceSessionDto, FILE_COLORS_SCHEMA_VERSION,
    KEYBINDINGS_SCHEMA_VERSION, SESSION_SCHEMA_VERSION, SETTINGS_SCHEMA_VERSION,
    WINDOW_STATE_SCHEMA_VERSION,
};
pub use system::{AppHealthDto, DesktopNotificationRequest, SleepPreventionStateDto};
pub use terminal::{
    BackgroundTerminalDto, CwdChangeSource, ElevatedHelperDisconnectedEvent, PromptState,
    PtyStreamEvent, ShellKind, ShellProfile, SyncCdReason, TerminalAttachResponse,
    TerminalFormatDropPathsResponse, TerminalNotificationEvent, TerminalNotificationKind,
    TerminalSessionStatus, TerminalSessionsChangedEvent, TerminalSpawnRequest,
    TerminalSpawnResponse, TerminalSyncCdResponse,
};
