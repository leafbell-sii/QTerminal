use qterminal_protocol::SplitDirectionDto;

use crate::commands::{CommandId, CommandInvocation, CycleDirection};
use crate::layout::FocusDirection;

use super::types::{KeybindingEntry, ShortcutContext};

fn entry(
    id: &str,
    shortcut: &str,
    context: ShortcutContext,
    invocation: CommandInvocation,
) -> KeybindingEntry {
    KeybindingEntry {
        id: id.to_string(),
        shortcut: shortcut.to_string(),
        context,
        command_id: invocation.command_id(),
        invocation,
    }
}

/// Default keybindings using physical ScanCode names for 100% Korean IME-independent matching.
pub fn default_keybindings() -> Vec<KeybindingEntry> {
    let mut list = vec![
        // Modal context (highest priority)
        entry(
            "modal.close",
            "Escape",
            ShortcutContext::Modal,
            CommandInvocation::ModalClose,
        ),
        // Global context
        entry(
            "pane.toggleMode",
            "Control+Backquote",
            ShortcutContext::Global,
            CommandInvocation::PaneToggleMode { pane_id: None },
        ),
        entry(
            "pane.focusIndex.1",
            "Control+Alt+Digit1",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusIndex { index: 1 },
        ),
        entry(
            "pane.focusIndex.2",
            "Control+Alt+Digit2",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusIndex { index: 2 },
        ),
        entry(
            "pane.focusIndex.3",
            "Control+Alt+Digit3",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusIndex { index: 3 },
        ),
        entry(
            "pane.focusIndex.4",
            "Control+Alt+Digit4",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusIndex { index: 4 },
        ),
        entry(
            "pane.focusDirection.up",
            "Alt+ArrowUp",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusDirection {
                direction: FocusDirection::Up,
            },
        ),
        entry(
            "pane.focusDirection.down",
            "Alt+ArrowDown",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusDirection {
                direction: FocusDirection::Down,
            },
        ),
        entry(
            "pane.focusDirection.left",
            "Alt+ArrowLeft",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusDirection {
                direction: FocusDirection::Left,
            },
        ),
        entry(
            "pane.focusDirection.right",
            "Alt+ArrowRight",
            ShortcutContext::Global,
            CommandInvocation::PaneFocusDirection {
                direction: FocusDirection::Right,
            },
        ),
        entry(
            "pane.toggleZoom",
            "Control+Shift+Enter",
            ShortcutContext::Global,
            CommandInvocation::PaneToggleZoom { pane_id: None },
        ),
        entry(
            "pane.split.horizontal",
            "Control+Alt+Backslash",
            ShortcutContext::Global,
            CommandInvocation::PaneSplit {
                pane_id: None,
                direction: SplitDirectionDto::Horizontal,
            },
        ),
        entry(
            "pane.split.vertical",
            "Control+Alt+Minus",
            ShortcutContext::Global,
            CommandInvocation::PaneSplit {
                pane_id: None,
                direction: SplitDirectionDto::Vertical,
            },
        ),
        entry(
            "pane.close",
            "Control+Alt+KeyX",
            ShortcutContext::Global,
            CommandInvocation::PaneClose { pane_id: None },
        ),
        entry(
            "tab.new",
            "Control+KeyT",
            ShortcutContext::Global,
            CommandInvocation::TabNew {
                pane_id: None,
                initial_view: None,
            },
        ),
        entry(
            "tab.close",
            "Control+Shift+KeyW",
            ShortcutContext::Global,
            CommandInvocation::TabClose {
                pane_id: None,
                tab_id: None,
            },
        ),
        entry(
            "workspace.new",
            "Control+Shift+KeyT",
            ShortcutContext::Global,
            CommandInvocation::WorkspaceNew {
                name: None,
                template: None,
            },
        ),
        entry(
            "workspace.close",
            "Control+Alt+KeyW",
            ShortcutContext::Global,
            CommandInvocation::WorkspaceClose { workspace_id: None },
        ),
        entry(
            "workspace.cycle.prev",
            "Control+PageUp",
            ShortcutContext::Global,
            CommandInvocation::WorkspaceCycle {
                direction: CycleDirection::Prev,
            },
        ),
        entry(
            "workspace.cycle.next",
            "Control+PageDown",
            ShortcutContext::Global,
            CommandInvocation::WorkspaceCycle {
                direction: CycleDirection::Next,
            },
        ),
    ];

    for index in 1..=9 {
        list.push(entry(
            &format!("workspace.focusIndex.{index}"),
            &format!("Alt+Digit{index}"),
            ShortcutContext::Global,
            CommandInvocation::WorkspaceFocusIndex { index },
        ));
    }

    list.extend([
        entry(
            "tab.cycle.next",
            "Control+Tab",
            ShortcutContext::Global,
            CommandInvocation::TabCycle {
                pane_id: None,
                direction: CycleDirection::Next,
            },
        ),
        entry(
            "tab.cycle.prev",
            "Control+Shift+Tab",
            ShortcutContext::Global,
            CommandInvocation::TabCycle {
                pane_id: None,
                direction: CycleDirection::Prev,
            },
        ),
        entry(
            "sync.toggleLock",
            "Control+Shift+KeyL",
            ShortcutContext::Global,
            CommandInvocation::SyncToggleLock { pane_id: None },
        ),
        entry(
            "terminal.toggleBroadcast",
            "Control+Shift+KeyB",
            ShortcutContext::Global,
            CommandInvocation::TerminalToggleBroadcast,
        ),
        entry(
            "terminal.openShellMenu",
            "Control+Shift+KeyS",
            ShortcutContext::Global,
            CommandInvocation::TerminalOpenShellMenu { pane_id: None },
        ),
        entry(
            "terminal.killActive",
            "Control+Shift+KeyK",
            ShortcutContext::Global,
            CommandInvocation::TerminalKillActive { pane_id: None },
        ),
        entry(
            "terminal.openBackgroundManager",
            "Control+Shift+KeyM",
            ShortcutContext::Global,
            CommandInvocation::TerminalOpenBackgroundManager,
        ),
        entry(
            "preset.openPalette",
            "Control+Shift+KeyP",
            ShortcutContext::Global,
            CommandInvocation::PresetOpenPalette,
        ),
        // Terminal-specific
        entry(
            "terminal.copy",
            "Control+Shift+KeyC",
            ShortcutContext::Terminal,
            CommandInvocation::TerminalCopy { pane_id: None },
        ),
        entry(
            "terminal.paste",
            "Control+Shift+KeyV",
            ShortcutContext::Terminal,
            CommandInvocation::TerminalPaste { pane_id: None },
        ),
        // Explorer-specific
        entry(
            "explorer.openFilter",
            "Control+Alt+KeyF",
            ShortcutContext::Explorer,
            CommandInvocation::ExplorerOpenFilter { pane_id: None },
        ),
    ]);

    debug_assert!(list.iter().all(|b| b.command_id == b.invocation.command_id()));
    let _ = CommandId::PaneToggleMode;
    list
}
