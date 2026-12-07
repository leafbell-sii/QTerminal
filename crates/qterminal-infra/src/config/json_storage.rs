use std::fs::{self, File};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use qterminal_core::ConfigStoragePort;
use qterminal_protocol::{AppError, AppErrorCode, AppResult};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

pub struct JsonStorageAdapter {
    root_dir: PathBuf,
    is_portable: bool,
}

impl JsonStorageAdapter {
    /// Resolves data directory according to spec 4.1:
    /// 1. `<exe_dir>/portable` or `<exe_dir>/portable.flag` exists -> `<exe_dir>/data/` (`is_portable = true`)
    /// 2. Otherwise -> `%APPDATA%\QTerminal\` (`is_portable = false`)
    pub fn resolve_default() -> Self {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| PathBuf::from("."));
        let appdata_dir = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| exe_dir.clone());
        Self::resolve_from_dirs(&exe_dir, &appdata_dir)
    }

    pub fn resolve_from_dirs(exe_dir: &Path, appdata_dir: &Path) -> Self {
        let has_portable =
            exe_dir.join("portable").exists() || exe_dir.join("portable.flag").exists();
        if has_portable {
            Self {
                root_dir: exe_dir.join("data"),
                is_portable: true,
            }
        } else {
            Self {
                root_dir: appdata_dir.join("QTerminal"),
                is_portable: false,
            }
        }
    }

    pub fn with_root(root_dir: PathBuf, is_portable: bool) -> Self {
        Self {
            root_dir,
            is_portable,
        }
    }

    fn resolve_relative(&self, relative_path: &str) -> AppResult<PathBuf> {
        let rel = Path::new(relative_path);
        for component in rel.components() {
            match component {
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(AppError::new(
                        AppErrorCode::InvalidPath,
                        "error.invalidPath",
                    )
                    .with_param("path", relative_path));
                }
                Component::Normal(_) | Component::CurDir => {}
            }
        }
        Ok(self.root_dir.join(rel))
    }
}

impl ConfigStoragePort for JsonStorageAdapter {
    fn data_dir(&self) -> String {
        self.root_dir.to_string_lossy().into_owned()
    }

    fn is_portable(&self) -> bool {
        self.is_portable
    }

    fn read_raw(&self, relative_path: &str) -> AppResult<Option<String>> {
        let path = self.resolve_relative(relative_path)?;
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(&path).map_err(|err| {
            AppError::new(AppErrorCode::IoError, "error.configReadFailed")
                .with_param("path", path.to_string_lossy().into_owned())
                .with_detail(err.to_string())
        })?;
        Ok(Some(raw))
    }

    fn write_atomic(&self, relative_path: &str, content: &str) -> AppResult<()> {
        let target = self.resolve_relative(relative_path)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| {
                AppError::new(AppErrorCode::IoError, "error.configWriteFailed")
                    .with_param("path", target.to_string_lossy().into_owned())
                    .with_detail(err.to_string())
            })?;
        }

        let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let file_name = target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("config.json");
        let tmp_path = target.with_file_name(format!("{file_name}.tmp.{pid}.{seq}"));

        let write_result = (|| -> std::io::Result<()> {
            let mut file = File::create(&tmp_path)?;
            file.write_all(content.as_bytes())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&tmp_path, &target)?;
            Ok(())
        })();

        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(AppError::new(AppErrorCode::IoError, "error.configWriteFailed")
                .with_param("path", target.to_string_lossy().into_owned())
                .with_detail(err.to_string()));
        }

        Ok(())
    }

    fn backup_version(&self, relative_path: &str, from_version: u32, raw: &str) -> AppResult<()> {
        let backup_rel = format!("{relative_path}.bak.v{from_version}");
        self.write_atomic(&backup_rel, raw)
    }

    fn delete_file(&self, relative_path: &str) -> AppResult<()> {
        let target = self.resolve_relative(relative_path)?;
        if !target.exists() {
            return Ok(());
        }
        fs::remove_file(&target).map_err(|err| {
            AppError::new(AppErrorCode::IoError, "error.configDeleteFailed")
                .with_param("path", target.to_string_lossy().into_owned())
                .with_detail(err.to_string())
        })
    }

    fn list_preset_ids(&self) -> AppResult<Vec<String>> {
        let presets_dir = self.root_dir.join("presets");
        if !presets_dir.exists() {
            return Ok(Vec::new());
        }
        let entries = fs::read_dir(&presets_dir).map_err(|err| {
            AppError::new(AppErrorCode::IoError, "error.configReadFailed")
                .with_param("path", presets_dir.to_string_lossy().into_owned())
                .with_detail(err.to_string())
        })?;
        let mut ids = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("json"))
            {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    ids.push(stem.to_string());
                }
            }
        }
        ids.sort();
        Ok(ids)
    }
}
