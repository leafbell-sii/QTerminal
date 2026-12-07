pub mod explorer;
pub mod ports;
pub mod services;
pub mod terminal;

pub use explorer::{
    default_file_color_config, generate_conflict_free_name, natural_cmp, normalize_win_path_key,
    path_is_same_or_descendant, sort_entries, validate_windows_filename, FileColorMatcher,
    MatchedFileColor, SortField, SortOrder,
};
pub use ports::{
    ClipboardPort, FileSystemPort, IconPort, PtyEventSink, PtySessionHandle, PtyTransportPort,
    RuntimeInfoPort, ShellDiscoveryPort, WatcherPort,
};
pub use services::{ExplorerService, SystemService, TerminalManager};
pub use terminal::{build_spawn_command, SpawnCommandSpec, Utf8ChunkBuffer};
