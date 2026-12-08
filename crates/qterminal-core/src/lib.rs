pub mod explorer;
pub mod ports;
pub mod preset;
pub mod schema;
pub mod services;
pub mod terminal;

pub use explorer::{
    default_file_color_config, generate_conflict_free_name, natural_cmp, normalize_win_path_key,
    path_is_same_or_descendant, sort_entries, validate_windows_filename, FileColorMatcher,
    MatchedFileColor, SortField, SortOrder,
};
pub use ports::{
    ClipboardPort, ConfigStoragePort, ExternalAppEventSink, ExternalAppLaunchSpec,
    ExternalDragPort, ExternalProcessPort, FileSystemPort, GracefulCloseResult, IconPort,
    PtyEventSink, PtySessionHandle, PtyTransportPort, RuntimeInfoPort, ShellDiscoveryPort,
    WatcherPort,
};
pub use preset::{expand_template, validate_preset_id};
pub use schema::{MigrationOutcome, SchemaMigrator};
pub use services::{ConfigService, ExplorerService, PresetService, SystemService, TerminalManager};
pub use terminal::{build_spawn_command, SpawnCommandSpec, Utf8ChunkBuffer};
