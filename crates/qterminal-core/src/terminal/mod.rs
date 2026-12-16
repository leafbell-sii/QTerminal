pub mod activity_tracker;
pub mod command_builder;
pub mod osc_parser;
pub mod path_escape;
pub mod ring_buffer;
pub mod title_tracker;
pub mod utf8_chunker;
pub mod wsl_path;

pub use activity_tracker::{DetectedNotification, TerminalActivityTracker};
pub use command_builder::{build_spawn_command, build_spawn_command_with_init, SpawnCommandSpec};
pub use osc_parser::{OscEvent, OscStreamParser};
pub use path_escape::PathEscapeEngine;
pub use ring_buffer::{OutputRingBuffer, DEFAULT_RING_BUFFER_BYTES};
pub use title_tracker::{extract_command_title, normalize_osc_title, TerminalTitleTracker};
pub use utf8_chunker::Utf8ChunkBuffer;
pub use wsl_path::WslPathTranslator;
