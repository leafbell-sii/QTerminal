#![allow(unsafe_code)]

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use qterminal_core::ExternalDragPort;
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, ExternalDragEffect, ExternalDragResult,
};
use windows::core::{implement, BOOL, HRESULT, PCWSTR};
use windows::Win32::Foundation::{
    DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, S_OK,
};
use windows::Win32::System::Com::IDataObject;
use windows::Win32::System::Ole::{
    DoDragDrop, IDropSource, IDropSource_Impl, OleInitialize, OleUninitialize, DROPEFFECT,
    DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::{
    BHID_DataObject, ILCreateFromPathW, ILFree, SHCreateShellItemArrayFromIDLists,
};

use super::error_map::{encode_wide, expand_env_vars};

#[implement(IDropSource)]
struct ShellDropSource;

impl IDropSource_Impl for ShellDropSource_Impl {
    fn QueryContinueDrag(
        &self,
        fescapepressed: BOOL,
        grfkeystate: MODIFIERKEYS_FLAGS,
    ) -> HRESULT {
        if fescapepressed.as_bool() {
            DRAGDROP_S_CANCEL
        } else if (grfkeystate.0 & MK_LBUTTON.0) == 0 {
            DRAGDROP_S_DROP
        } else {
            S_OK
        }
    }

    fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> HRESULT {
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}

struct OleInitGuard {
    initialized: bool,
}

impl OleInitGuard {
    fn acquire() -> Self {
        #[allow(unsafe_code)]
        let initialized = unsafe { OleInitialize(None).is_ok() };
        Self { initialized }
    }
}

impl Drop for OleInitGuard {
    fn drop(&mut self) {
        if self.initialized {
            #[allow(unsafe_code)]
            unsafe {
                OleUninitialize();
            }
        }
    }
}

struct PidlListGuard {
    pidls: Vec<*const ITEMIDLIST>,
}

impl PidlListGuard {
    fn from_paths(paths: &[String]) -> Self {
        let mut pidls = Vec::with_capacity(paths.len());
        for raw in paths {
            let expanded = expand_env_vars(raw.trim()).replace('/', "\\");
            let pb = PathBuf::from(&expanded);
            if !pb.exists() {
                continue;
            }
            let wide = encode_wide(&expanded);
            #[allow(unsafe_code)]
            let pidl = unsafe { ILCreateFromPathW(PCWSTR(wide.as_ptr())) };
            if !pidl.is_null() {
                pidls.push(pidl as *const ITEMIDLIST);
            }
        }
        Self { pidls }
    }
}

impl Drop for PidlListGuard {
    fn drop(&mut self) {
        for pidl in self.pidls.drain(..) {
            #[allow(unsafe_code)]
            unsafe {
                ILFree(Some(pidl));
            }
        }
    }
}

fn map_drop_outcome(hr: HRESULT, effect: DROPEFFECT) -> ExternalDragEffect {
    if hr == DRAGDROP_S_CANCEL {
        return ExternalDragEffect::Cancelled;
    }
    if hr == DRAGDROP_S_DROP {
        if (effect.0 & DROPEFFECT_MOVE.0) != 0 {
            return ExternalDragEffect::Move;
        }
        if (effect.0 & DROPEFFECT_COPY.0) != 0 {
            return ExternalDragEffect::Copy;
        }
        if (effect.0 & DROPEFFECT_LINK.0) != 0 {
            return ExternalDragEffect::Link;
        }
    }
    ExternalDragEffect::None
}

#[derive(Debug, Default)]
pub struct WinOleDragAdapter {
    active: AtomicBool,
}

impl WinOleDragAdapter {
    pub fn new() -> Self {
        Self {
            active: AtomicBool::new(false),
        }
    }
}

struct ActiveFlagReset<'a>(&'a AtomicBool);

impl Drop for ActiveFlagReset<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl ExternalDragPort for WinOleDragAdapter {
    fn start_drag(&self, paths: &[String]) -> AppResult<ExternalDragResult> {
        if paths.is_empty() {
            return Ok(ExternalDragResult {
                effect: ExternalDragEffect::Cancelled,
            });
        }
        if self
            .active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Ok(ExternalDragResult {
                effect: ExternalDragEffect::Cancelled,
            });
        }
        let _reset = ActiveFlagReset(&self.active);

        let _ole = OleInitGuard::acquire();
        let pidls = PidlListGuard::from_paths(paths);
        if pidls.pidls.is_empty() {
            return Ok(ExternalDragResult {
                effect: ExternalDragEffect::Cancelled,
            });
        }

        #[allow(unsafe_code)]
        let data_object: IDataObject = unsafe {
            let item_array =
                SHCreateShellItemArrayFromIDLists(&pidls.pidls).map_err(|e| {
                    AppError::new(AppErrorCode::IoError, "error.ioError")
                        .with_detail(format!("SHCreateShellItemArrayFromIDLists failed: {e}"))
                })?;
            item_array
                .BindToHandler(None, &BHID_DataObject)
                .map_err(|e| {
                    AppError::new(AppErrorCode::IoError, "error.ioError")
                        .with_detail(format!("IShellItemArray::BindToHandler failed: {e}"))
                })?
        };

        let drop_source: IDropSource = ShellDropSource.into();
        let allowed = DROPEFFECT(DROPEFFECT_COPY.0 | DROPEFFECT_MOVE.0 | DROPEFFECT_LINK.0);
        let mut final_effect = DROPEFFECT_NONE;

        #[allow(unsafe_code)]
        let hr = unsafe { DoDragDrop(&data_object, &drop_source, allowed, &mut final_effect) };

        Ok(ExternalDragResult {
            effect: map_drop_outcome(hr, final_effect),
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn empty_or_missing_paths_cancel_without_entering_modal_loop() {
        let adapter = WinOleDragAdapter::new();
        let empty = adapter.start_drag(&[]).unwrap();
        assert_eq!(empty.effect, ExternalDragEffect::Cancelled);

        let missing = adapter
            .start_drag(&[r"C:\__qterminal_nonexistent_path_12345__.txt".to_string()])
            .unwrap();
        assert_eq!(missing.effect, ExternalDragEffect::Cancelled);
    }

    #[test]
    fn maps_ole_drop_outcomes_accurately() {
        assert_eq!(
            map_drop_outcome(DRAGDROP_S_CANCEL, DROPEFFECT_NONE),
            ExternalDragEffect::Cancelled
        );
        assert_eq!(
            map_drop_outcome(DRAGDROP_S_DROP, DROPEFFECT_COPY),
            ExternalDragEffect::Copy
        );
        assert_eq!(
            map_drop_outcome(DRAGDROP_S_DROP, DROPEFFECT_MOVE),
            ExternalDragEffect::Move
        );
        assert_eq!(
            map_drop_outcome(DRAGDROP_S_DROP, DROPEFFECT_LINK),
            ExternalDragEffect::Link
        );
        assert_eq!(
            map_drop_outcome(DRAGDROP_S_DROP, DROPEFFECT_NONE),
            ExternalDragEffect::None
        );
    }
}
