pub mod conflicts;
pub mod defaults;
pub mod matcher;
pub mod overrides;
pub mod parser;
pub mod types;

pub use conflicts::detect_shortcut_conflicts;
pub use defaults::default_keybindings;
pub use matcher::resolve_keybinding;
pub use overrides::{apply_keybinding_overrides, record_shortcut_from_key_event};
pub use parser::{
    format_canonical_shortcut, is_ime_protected_event, is_modifier_only_code,
    is_terminal_reserved_signal, normalize_key_event, parse_shortcut, TERMINAL_RESERVED_SIGNALS,
};
pub use types::{
    KeyEventLike, KeybindingEntry, NormalizedShortcut, ShortcutConflict, ShortcutConflictKind,
    ShortcutContext, ShortcutMatchResult, ShortcutNoMatchReason,
};
