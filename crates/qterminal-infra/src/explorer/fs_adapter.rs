use std::fs;
use std::os::windows::fs::MetadataExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Instant, UNIX_EPOCH};

use qterminal_core::{generate_conflict_free_name, FileSystemPort};
use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, BatchOpFailure, BatchOpResult, ConflictPolicy,
    CreateItemResult, DirListing, DriveInfo, DriveType, EntryKind, FileEntry, RenameItemResult,
};
use windows::core::PCWSTR;
use windows::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use super::error_map::{encode_wide, expand_env_vars, map_io_error};

const FILE_ATTRIBUTE_READONLY: u32 = 0x1;
const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
const FILE_ATTRIBUTE_SYSTEM: u32 = 0x4;
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_FIXED: u32 = 3;
const DRIVE_REMOTE: u32 = 4;
const DRIVE_CDROM: u32 = 5;
const DRIVE_RAMDISK: u32 = 6;

const INDIVIDUAL_ICON_EXTENSIONS: &[&str] = &["exe", "lnk", "ico"];

#[derive(Debug, Default)]
pub struct FsAdapter;

impl FsAdapter {
    pub fn new() -> Self {
        Self
    }

    fn resolve_path(raw: &str) -> PathBuf {
        let expanded = expand_env_vars(raw.trim());
        let normalized = expanded.replace('/', "\\");
        if normalized.len() == 2 && normalized.ends_with(':') {
            PathBuf::from(format!("{normalized}\\"))
        } else {
            PathBuf::from(normalized)
        }
    }

    fn extract_extension(name: &str, kind: EntryKind) -> String {
        if kind == EntryKind::Directory {
            return String::new();
        }
        match name.rfind('.') {
            Some(idx) if idx > 0 && idx + 1 < name.len() => name[idx + 1..].to_ascii_lowercase(),
            _ => String::new(),
        }
    }

    fn build_icon_key(kind: EntryKind, ext: &str, full_path: &str) -> String {
        if kind == EntryKind::Directory {
            return "dir".to_string();
        }
        if INDIVIDUAL_ICON_EXTENSIONS.contains(&ext) {
            return format!("file:{full_path}");
        }
        format!("ext:{ext}")
    }

    fn copy_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
        let meta = fs::symlink_metadata(src)?;
        if meta.is_dir() {
            fs::create_dir_all(dst)?;
            for entry_res in fs::read_dir(src)? {
                let entry = entry_res?;
                let child_src = entry.path();
                let child_dst = dst.join(entry.file_name());
                Self::copy_recursive(&child_src, &child_dst)?;
            }
            Ok(())
        } else {
            fs::copy(src, dst)?;
            Ok(())
        }
    }

    fn remove_existing(path: &Path) -> std::io::Result<()> {
        let meta = fs::symlink_metadata(path)?;
        if meta.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        }
    }

    fn resolve_destination(
        src: &Path,
        dest_dir: &Path,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<Option<PathBuf>> {
        let file_name = src
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| {
                AppError::new(AppErrorCode::InvalidPath, "error.invalidPath")
                    .with_param("path", src.display().to_string())
            })?;

        let initial_dst = dest_dir.join(file_name);
        if !initial_dst.exists() {
            return Ok(Some(initial_dst));
        }

        match conflict_policy {
            ConflictPolicy::Skip => Ok(None),
            ConflictPolicy::Overwrite => Ok(Some(initial_dst)),
            ConflictPolicy::Rename => {
                let is_dir = src.is_dir();
                let unique_name =
                    generate_conflict_free_name(file_name, is_dir, |cand| dest_dir.join(cand).exists());
                Ok(Some(dest_dir.join(unique_name)))
            }
        }
    }
}

impl FileSystemPort for FsAdapter {
    fn list_dir(&self, path: &str, include_hidden: bool) -> AppResult<DirListing> {
        let started = Instant::now();
        let dir_path = Self::resolve_path(path);
        let dir_str = dir_path.to_string_lossy().to_string();

        let read_dir = fs::read_dir(&dir_path).map_err(|e| map_io_error(&e, &dir_str))?;
        let mut entries = Vec::new();

        for item in read_dir {
            let Ok(entry) = item else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let attrs = meta.file_attributes();
            let is_hidden = (attrs & FILE_ATTRIBUTE_HIDDEN) != 0;
            let is_system = (attrs & FILE_ATTRIBUTE_SYSTEM) != 0;
            if !include_hidden && (is_hidden || is_system) {
                continue;
            }

            let is_read_only = (attrs & FILE_ATTRIBUTE_READONLY) != 0;
            let is_dir = (attrs & FILE_ATTRIBUTE_DIRECTORY) != 0;
            let is_reparse = (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
            let kind = if is_dir {
                EntryKind::Directory
            } else if is_reparse {
                EntryKind::Symlink
            } else {
                EntryKind::File
            };

            let name = entry.file_name().to_string_lossy().to_string();
            let entry_path = entry.path().to_string_lossy().to_string();
            let extension = Self::extract_extension(&name, kind);
            let icon_key = Self::build_icon_key(kind, &extension, &entry_path);
            let size_bytes = if is_dir { 0 } else { meta.len() };
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            entries.push(FileEntry {
                name,
                path: entry_path,
                extension,
                kind,
                size_bytes,
                modified_ms,
                is_hidden,
                is_read_only,
                is_system,
                icon_key,
            });
        }

        let parent_path = dir_path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .filter(|p| !p.is_empty());

        Ok(DirListing {
            path: dir_str,
            parent_path,
            entries,
            read_time_ms: started.elapsed().as_millis() as u64,
        })
    }

    fn list_drives(&self) -> AppResult<Vec<DriveInfo>> {
        #[allow(unsafe_code)]
        let mask = unsafe { GetLogicalDrives() };
        let mut drives = Vec::new();

        for bit in 0..26u32 {
            if (mask & (1 << bit)) == 0 {
                continue;
            }
            let letter = (b'A' + bit as u8) as char;
            let root = format!("{letter}:\\");
            let wide_root = encode_wide(&root);

            #[allow(unsafe_code)]
            let raw_type = unsafe { GetDriveTypeW(PCWSTR(wide_root.as_ptr())) };
            let drive_type = match raw_type {
                DRIVE_FIXED => DriveType::Fixed,
                DRIVE_REMOVABLE => DriveType::Removable,
                DRIVE_REMOTE => DriveType::Network,
                DRIVE_CDROM => DriveType::Cdrom,
                DRIVE_RAMDISK => DriveType::Ramdisk,
                _ => DriveType::Unknown,
            };

            let mut volume_buf = [0u16; 261];
            #[allow(unsafe_code)]
            let has_label = unsafe {
                GetVolumeInformationW(
                    PCWSTR(wide_root.as_ptr()),
                    Some(&mut volume_buf),
                    None,
                    None,
                    None,
                    None,
                )
                .is_ok()
            };
            let label = if has_label {
                let len = volume_buf
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(volume_buf.len());
                String::from_utf16_lossy(&volume_buf[..len])
            } else {
                String::new()
            };

            let mut total_bytes = 0u64;
            let mut free_bytes = 0u64;
            #[allow(unsafe_code)]
            let _ = unsafe {
                GetDiskFreeSpaceExW(
                    PCWSTR(wide_root.as_ptr()),
                    None,
                    Some(&mut total_bytes),
                    Some(&mut free_bytes),
                )
            };

            drives.push(DriveInfo {
                root_path: root,
                label,
                drive_type,
                total_bytes,
                free_bytes,
            });
        }

        Ok(drives)
    }

    fn copy_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult> {
        let dest_root = Self::resolve_path(dest_dir);
        let mut result = BatchOpResult::default();

        for src_str in sources {
            let src = Self::resolve_path(src_str);
            let dst = match Self::resolve_destination(&src, &dest_root, conflict_policy) {
                Ok(Some(d)) => d,
                Ok(None) => continue,
                Err(error) => {
                    result.failed.push(BatchOpFailure {
                        path: src_str.clone(),
                        error,
                    });
                    continue;
                }
            };

            if conflict_policy == ConflictPolicy::Overwrite && dst.exists() {
                if let Err(e) = Self::remove_existing(&dst) {
                    result.failed.push(BatchOpFailure {
                        path: src_str.clone(),
                        error: map_io_error(&e, src_str),
                    });
                    continue;
                }
            }

            match Self::copy_recursive(&src, &dst) {
                Ok(()) => result.succeeded.push(dst.to_string_lossy().to_string()),
                Err(e) => result.failed.push(BatchOpFailure {
                    path: src_str.clone(),
                    error: map_io_error(&e, src_str),
                }),
            }
        }

        Ok(result)
    }

    fn move_items(
        &self,
        sources: &[String],
        dest_dir: &str,
        conflict_policy: ConflictPolicy,
    ) -> AppResult<BatchOpResult> {
        let dest_root = Self::resolve_path(dest_dir);
        let mut result = BatchOpResult::default();

        for src_str in sources {
            let src = Self::resolve_path(src_str);
            let dst = match Self::resolve_destination(&src, &dest_root, conflict_policy) {
                Ok(Some(d)) => d,
                Ok(None) => continue,
                Err(error) => {
                    result.failed.push(BatchOpFailure {
                        path: src_str.clone(),
                        error,
                    });
                    continue;
                }
            };

            if src.eq(&dst) {
                result.succeeded.push(dst.to_string_lossy().to_string());
                continue;
            }

            if conflict_policy == ConflictPolicy::Overwrite && dst.exists() {
                if let Err(e) = Self::remove_existing(&dst) {
                    result.failed.push(BatchOpFailure {
                        path: src_str.clone(),
                        error: map_io_error(&e, src_str),
                    });
                    continue;
                }
            }

            match fs::rename(&src, &dst) {
                Ok(()) => result.succeeded.push(dst.to_string_lossy().to_string()),
                Err(_) => {
                    // Cross-volume fallback: recursive copy followed by source removal.
                    match Self::copy_recursive(&src, &dst).and_then(|()| Self::remove_existing(&src))
                    {
                        Ok(()) => result.succeeded.push(dst.to_string_lossy().to_string()),
                        Err(e) => result.failed.push(BatchOpFailure {
                            path: src_str.clone(),
                            error: map_io_error(&e, src_str),
                        }),
                    }
                }
            }
        }

        Ok(result)
    }

    fn rename_item(&self, from: &str, new_name: &str) -> AppResult<RenameItemResult> {
        let from_path = Self::resolve_path(from);
        let parent = from_path.parent().ok_or_else(|| {
            AppError::new(AppErrorCode::InvalidPath, "error.invalidPath").with_param("path", from)
        })?;
        let to_path = parent.join(new_name);
        if to_path.exists() && !from_path.to_string_lossy().eq_ignore_ascii_case(&to_path.to_string_lossy()) {
            return Err(
                AppError::new(AppErrorCode::AlreadyExists, "error.alreadyExists")
                    .with_param("path", to_path.to_string_lossy().to_string()),
            );
        }

        fs::rename(&from_path, &to_path).map_err(|e| map_io_error(&e, from))?;
        Ok(RenameItemResult {
            new_path: to_path.to_string_lossy().to_string(),
        })
    }

    fn create_dir(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
        let target = Self::resolve_path(parent).join(name);
        let target_str = target.to_string_lossy().to_string();
        fs::create_dir(&target).map_err(|e| map_io_error(&e, &target_str))?;
        Ok(CreateItemResult {
            created_path: target_str,
        })
    }

    fn create_file(&self, parent: &str, name: &str) -> AppResult<CreateItemResult> {
        let target = Self::resolve_path(parent).join(name);
        let target_str = target.to_string_lossy().to_string();
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .map_err(|e| map_io_error(&e, &target_str))?;
        Ok(CreateItemResult {
            created_path: target_str,
        })
    }

    fn delete_items(&self, targets: &[String], permanent: bool) -> AppResult<BatchOpResult> {
        let mut result = BatchOpResult::default();
        for target_str in targets {
            let target = Self::resolve_path(target_str);
            if permanent {
                match Self::remove_existing(&target) {
                    Ok(()) => result.succeeded.push(target_str.clone()),
                    Err(e) => result.failed.push(BatchOpFailure {
                        path: target_str.clone(),
                        error: map_io_error(&e, target_str),
                    }),
                }
            } else {
                match trash::delete(&target) {
                    Ok(()) => result.succeeded.push(target_str.clone()),
                    Err(e) => result.failed.push(BatchOpFailure {
                        path: target_str.clone(),
                        error: AppError::new(AppErrorCode::IoError, "error.ioError")
                            .with_param("path", target_str)
                            .with_detail(e.to_string()),
                    }),
                }
            }
        }
        Ok(result)
    }

    fn open_default(&self, path: &str) -> AppResult<()> {
        let resolved = Self::resolve_path(path);
        let wide_verb = encode_wide("open");
        let wide_file = encode_wide(&resolved.to_string_lossy());

        #[allow(unsafe_code)]
        let hinst = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(wide_verb.as_ptr()),
                PCWSTR(wide_file.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };

        if (hinst.0 as isize) <= 32 {
            return Err(
                AppError::new(AppErrorCode::IoError, "error.ioError")
                    .with_param("path", path)
                    .with_detail(format!("ShellExecuteW failed with code {}", hinst.0 as isize)),
            );
        }
        Ok(())
    }

    fn reveal_in_os(&self, path: &str) -> AppResult<()> {
        let resolved = Self::resolve_path(path);
        let arg = format!("/select,\"{}\"", resolved.to_string_lossy());
        Command::new("explorer.exe")
            .raw_arg(arg)
            .spawn()
            .map_err(|e| map_io_error(&e, path))?;
        Ok(())
    }

    fn path_exists(&self, path: &str) -> bool {
        Self::resolve_path(path).exists()
    }
}
