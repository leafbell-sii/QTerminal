#![allow(unsafe_code)]

use std::path::PathBuf;

use qterminal_core::KnownFoldersPort;
use qterminal_protocol::KnownFoldersDto;
use windows::core::GUID;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, SHGetKnownFolderPath, KF_FLAG_DEFAULT,
};

#[derive(Default)]
pub struct WinKnownFoldersAdapter;

impl WinKnownFoldersAdapter {
    pub fn new() -> Self {
        Self
    }
}

impl KnownFoldersPort for WinKnownFoldersAdapter {
    fn get_known_folders(&self) -> KnownFoldersDto {
        let downloads = query_known_folder(&FOLDERID_Downloads).or_else(|| {
            std::env::var_os("USERPROFILE").map(|home| {
                PathBuf::from(home)
                    .join("Downloads")
                    .to_string_lossy()
                    .into_owned()
            })
        });
        let desktop = query_known_folder(&FOLDERID_Desktop);
        let documents = query_known_folder(&FOLDERID_Documents);
        KnownFoldersDto {
            downloads,
            desktop,
            documents,
        }
    }
}

fn query_known_folder(folder_id: &GUID) -> Option<String> {
    // SAFETY: `SHGetKnownFolderPath` allocates a wide string with CoTaskMemAlloc on success,
    // which we convert and immediately free with `CoTaskMemFree`.
    unsafe {
        let pwstr = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None).ok()?;
        let path = pwstr.to_string().ok();
        CoTaskMemFree(Some(pwstr.0 as *const _));
        path.filter(|s| !s.trim().is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_windows_downloads_folder() {
        let adapter = WinKnownFoldersAdapter::new();
        let folders = adapter.get_known_folders();
        let downloads = folders.downloads.expect("Downloads folder should resolve on Windows");
        assert!(!downloads.trim().is_empty());
    }
}
