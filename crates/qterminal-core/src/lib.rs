pub mod commands;
pub mod explorer;
pub mod explorer_ui;
pub mod layout;
pub mod ports;
pub mod preset;
pub mod schema;
pub mod services;
pub mod shortcuts;
pub mod terminal;
pub mod terminal_ui;
pub mod window;
pub mod workspace;

pub use explorer::{
    default_file_color_config, generate_conflict_free_name, natural_cmp, normalize_win_path_key,
    parse_git_status_porcelain_v1_z, path_is_same_or_descendant, sort_entries,
    validate_windows_filename, FileColorMatcher, MatchedFileColor, SortField, SortOrder,
};
pub use ports::{
    AttachedPtySession, ClipboardPort, ConfigStoragePort, DesktopNotificationPort,
    ExternalAppEventSink, ExternalAppLaunchSpec, ExternalDragPort, ExternalProcessPort,
    FileSystemPort, GitStatusPort, GracefulCloseResult, IconPort, KnownFoldersPort,
    PersistentPtyTransportPort, PersistentSpawnMeta, PowerManagementPort, PtyEventSink,
    PtySessionHandle, PtyTransportPort, RuntimeInfoPort, ShellDiscoveryPort, ThumbnailPort,
    WatcherPort,
};
pub use preset::{expand_template, validate_preset_id};
pub use schema::{MigrationOutcome, SchemaMigrator};
pub use services::{
    ConfigService, ExplorerService, PowerManagementService, PresetService, SessionClosedCallback,
    SystemService, TerminalManager, TerminalNotificationCallback,
};
pub use terminal::{
    build_spawn_command, extract_command_title, normalize_osc_title, DetectedNotification,
    OscEvent, OscStreamParser, OutputRingBuffer, SpawnCommandSpec, TerminalActivityTracker,
    TerminalTitleTracker, Utf8ChunkBuffer, DEFAULT_RING_BUFFER_BYTES,
};
pub use window::{
    is_valid_normal_bounds, resolve_window_placement, MonitorWorkArea, ResolvedWindowPlacement,
};
