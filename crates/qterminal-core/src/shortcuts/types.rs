use crate::commands::{CommandId, CommandInvocation};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum ShortcutContext {
    Modal,
    Global,
    Input,
    Terminal,
    Explorer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedShortcut {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub meta: bool,
    /// Physical ScanCode name (e.g. `"Backquote"`, `"Digit1"`, `"KeyL"`, `"ArrowUp"`).
    pub code: String,
    /// Canonical string representation (e.g. `"Control+Alt+Digit1"`).
    pub canonical: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct KeyEventLike {
    pub code: String,
    pub ctrl_key: bool,
    pub alt_key: bool,
    pub shift_key: bool,
    pub meta_key: bool,
    pub is_composing: bool,
    pub key_code: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeybindingEntry {
    pub id: String,
    pub shortcut: String,
    pub context: ShortcutContext,
    pub command_id: CommandId,
    pub invocation: CommandInvocation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShortcutNoMatchReason {
    ImeProtected,
    ModifierOnly,
    TerminalPassthrough,
    NoMatch,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShortcutMatchResult {
    Matched {
        binding: KeybindingEntry,
        normalized: NormalizedShortcut,
    },
    NotMatched {
        reason: ShortcutNoMatchReason,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShortcutConflictKind {
    DuplicateInContext,
    ShadowsTerminalSignal,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShortcutConflict {
    pub kind: ShortcutConflictKind,
    pub canonical_shortcut: String,
    pub context: ShortcutContext,
    pub binding_ids: Vec<String>,
}
