use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use qterminal_core::shortcuts::KeyEventLike;
use slint::winit_030::winit::event::{ElementState, Ime, WindowEvent};
use slint::winit_030::winit::keyboard::{KeyCode, ModifiersState, PhysicalKey};
use slint::winit_030::{EventResult, WinitWindowAccessor};

use crate::platform::window_state::WindowStateTracker;

#[derive(Debug, Clone)]
pub enum WinitInputEvent {
    KeyDown {
        event: KeyEventLike,
        text: Option<String>,
    },
    ImePreedit(String),
    ImeCommit(String),
    DroppedFile(PathBuf),
    MaximizedChanged(bool),
}

#[derive(Debug, Default)]
struct BridgeState {
    modifiers: ModifiersState,
    is_composing: bool,
    restored_once: bool,
    last_maximized: bool,
}

/// Attaches a winit 0.30 window event hook to capture hardware ScanCodes (`PhysicalKey::Code`),
/// printable key text, Korean IME composition/commit, and window bounds persistence.
/// Return `true` from `on_input` when handled to prevent further propagation.
pub fn attach_winit_input_bridge<F>(
    window: &slint::Window,
    tracker: Arc<WindowStateTracker>,
    on_input: F,
) where
    F: Fn(WinitInputEvent) -> bool + 'static,
{
    let state = Rc::new(RefCell::new(BridgeState::default()));
    window.on_winit_window_event(move |win, event| {
        let should_restore = {
            let mut st = state.borrow_mut();
            if !st.restored_once {
                st.restored_once = true;
                true
            } else {
                false
            }
        };
        if should_restore {
            let mut restored_max = false;
            let _ = win.with_winit_window(|w| {
                restored_max = tracker.restore_on_winit_window(w);
            });
            state.borrow_mut().last_maximized = restored_max;
            let _ = on_input(WinitInputEvent::MaximizedChanged(restored_max));
        }
        let _ = win.with_winit_window(|w| {
            tracker.handle_winit_event(w, event);
        });
        if matches!(event, WindowEvent::Resized(_) | WindowEvent::Moved(_)) {
            let mut now_max = None;
            let _ = win.with_winit_window(|w| {
                now_max = Some(w.is_maximized());
            });
            if let Some(max) = now_max {
                let mut st = state.borrow_mut();
                if st.last_maximized != max {
                    st.last_maximized = max;
                    drop(st);
                    let _ = on_input(WinitInputEvent::MaximizedChanged(max));
                }
            }
        }
        let mut st = state.borrow_mut();
        match event {
            WindowEvent::ModifiersChanged(mods) => {
                st.modifiers = mods.state();
                EventResult::Propagate
            }
            WindowEvent::DroppedFile(path) => {
                let p = path.clone();
                drop(st);
                if on_input(WinitInputEvent::DroppedFile(p)) {
                    return EventResult::PreventDefault;
                }
                EventResult::Propagate
            }
            WindowEvent::Ime(ime) => {
                match ime {
                    Ime::Preedit(text, _) => {
                        st.is_composing = !text.is_empty();
                        let pre = text.clone();
                        drop(st);
                        let _ = on_input(WinitInputEvent::ImePreedit(pre));
                        EventResult::Propagate
                    }
                    Ime::Commit(text) => {
                        st.is_composing = false;
                        let committed = text.clone();
                        drop(st);
                        let _ = on_input(WinitInputEvent::ImePreedit(String::new()));
                        if on_input(WinitInputEvent::ImeCommit(committed)) {
                            return EventResult::PreventDefault;
                        }
                        EventResult::Propagate
                    }
                    Ime::Disabled => {
                        st.is_composing = false;
                        drop(st);
                        let _ = on_input(WinitInputEvent::ImePreedit(String::new()));
                        EventResult::Propagate
                    }
                    Ime::Enabled => EventResult::Propagate,
                }
            }
            WindowEvent::KeyboardInput {
                event: key_ev,
                is_synthetic: false,
                ..
            } if key_ev.state == ElementState::Pressed => {
                if let PhysicalKey::Code(code) = key_ev.physical_key {
                    if let Some(code_name) = keycode_to_scancode_name(code) {
                        let like = KeyEventLike {
                            code: code_name.to_string(),
                            ctrl_key: st.modifiers.control_key(),
                            alt_key: st.modifiers.alt_key(),
                            shift_key: st.modifiers.shift_key(),
                            meta_key: st.modifiers.super_key(),
                            is_composing: st.is_composing,
                            key_code: None,
                        };
                        let text = key_ev.text.as_ref().map(|t| t.to_string());
                        drop(st);
                        if on_input(WinitInputEvent::KeyDown { event: like, text }) {
                            return EventResult::PreventDefault;
                        }
                    }
                }
                EventResult::Propagate
            }
            _ => EventResult::Propagate,
        }
    });
}

pub fn start_window_drag(window: &slint::Window) {
    let _ = window.with_winit_window(|w| {
        let _ = w.drag_window();
    });
}

pub fn toggle_window_maximize(window: &slint::Window) -> bool {
    let mut now_max = false;
    let _ = window.with_winit_window(|w| {
        let next = !w.is_maximized();
        w.set_maximized(next);
        now_max = next;
    });
    now_max
}

pub fn minimize_window(window: &slint::Window) {
    let _ = window.with_winit_window(|w| {
        w.set_minimized(true);
    });
}

pub fn flush_window_state(window: &slint::Window, tracker: &WindowStateTracker) {
    let _ = window.with_winit_window(|w| {
        tracker.flush_sync(w);
    });
}

/// Maps `winit::keyboard::KeyCode` to W3C `KeyboardEvent.code` names used by `qterminal-core`.
pub fn keycode_to_scancode_name(code: KeyCode) -> Option<&'static str> {
    let name = match code {
        KeyCode::Backquote => "Backquote",
        KeyCode::Backslash => "Backslash",
        KeyCode::BracketLeft => "BracketLeft",
        KeyCode::BracketRight => "BracketRight",
        KeyCode::Minus => "Minus",
        KeyCode::Equal => "Equal",
        KeyCode::Enter => "Enter",
        KeyCode::NumpadEnter => "NumpadEnter",
        KeyCode::Escape => "Escape",
        KeyCode::Tab => "Tab",
        KeyCode::Space => "Space",
        KeyCode::Backspace => "Backspace",
        KeyCode::Insert => "Insert",
        KeyCode::Delete => "Delete",
        KeyCode::PageUp => "PageUp",
        KeyCode::PageDown => "PageDown",
        KeyCode::Home => "Home",
        KeyCode::End => "End",
        KeyCode::ArrowUp => "ArrowUp",
        KeyCode::ArrowDown => "ArrowDown",
        KeyCode::ArrowLeft => "ArrowLeft",
        KeyCode::ArrowRight => "ArrowRight",
        KeyCode::Lang1 => "Lang1",
        KeyCode::Lang2 => "Lang2",
        KeyCode::KanaMode => "KanaMode",
        KeyCode::Convert => "Convert",
        KeyCode::NonConvert => "NonConvert",
        KeyCode::Digit0 => "Digit0",
        KeyCode::Digit1 => "Digit1",
        KeyCode::Digit2 => "Digit2",
        KeyCode::Digit3 => "Digit3",
        KeyCode::Digit4 => "Digit4",
        KeyCode::Digit5 => "Digit5",
        KeyCode::Digit6 => "Digit6",
        KeyCode::Digit7 => "Digit7",
        KeyCode::Digit8 => "Digit8",
        KeyCode::Digit9 => "Digit9",
        KeyCode::KeyA => "KeyA",
        KeyCode::KeyB => "KeyB",
        KeyCode::KeyC => "KeyC",
        KeyCode::KeyD => "KeyD",
        KeyCode::KeyE => "KeyE",
        KeyCode::KeyF => "KeyF",
        KeyCode::KeyG => "KeyG",
        KeyCode::KeyH => "KeyH",
        KeyCode::KeyI => "KeyI",
        KeyCode::KeyJ => "KeyJ",
        KeyCode::KeyK => "KeyK",
        KeyCode::KeyL => "KeyL",
        KeyCode::KeyM => "KeyM",
        KeyCode::KeyN => "KeyN",
        KeyCode::KeyO => "KeyO",
        KeyCode::KeyP => "KeyP",
        KeyCode::KeyQ => "KeyQ",
        KeyCode::KeyR => "KeyR",
        KeyCode::KeyS => "KeyS",
        KeyCode::KeyT => "KeyT",
        KeyCode::KeyU => "KeyU",
        KeyCode::KeyV => "KeyV",
        KeyCode::KeyW => "KeyW",
        KeyCode::KeyX => "KeyX",
        KeyCode::KeyY => "KeyY",
        KeyCode::KeyZ => "KeyZ",
        KeyCode::F1 => "F1",
        KeyCode::F2 => "F2",
        KeyCode::F3 => "F3",
        KeyCode::F4 => "F4",
        KeyCode::F5 => "F5",
        KeyCode::F6 => "F6",
        KeyCode::F7 => "F7",
        KeyCode::F8 => "F8",
        KeyCode::F9 => "F9",
        KeyCode::F10 => "F10",
        KeyCode::F11 => "F11",
        KeyCode::F12 => "F12",
        KeyCode::ControlLeft => "ControlLeft",
        KeyCode::ControlRight => "ControlRight",
        KeyCode::ShiftLeft => "ShiftLeft",
        KeyCode::ShiftRight => "ShiftRight",
        KeyCode::AltLeft => "AltLeft",
        KeyCode::AltRight => "AltRight",
        KeyCode::SuperLeft => "MetaLeft",
        KeyCode::SuperRight => "MetaRight",
        _ => return None,
    };
    Some(name)
}
