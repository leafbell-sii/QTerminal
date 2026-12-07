use std::sync::Arc;

use qterminal_protocol::{
    AllConfigBundle, AppError, AppErrorCode, AppResult, AppSettings, FileColorConfig,
    KeybindingOverridesFile, SessionState, FILE_COLORS_SCHEMA_VERSION, KEYBINDINGS_SCHEMA_VERSION,
    SESSION_SCHEMA_VERSION, SETTINGS_SCHEMA_VERSION,
};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::explorer::default_file_color_config;
use crate::ports::ConfigStoragePort;
use crate::schema::SchemaMigrator;

const SETTINGS_FILE: &str = "settings.json";
const KEYBINDINGS_FILE: &str = "keybindings.json";
const FILE_COLORS_FILE: &str = "file-colors.json";
const SESSION_FILE: &str = "session.json";

pub struct ConfigService {
    storage: Arc<dyn ConfigStoragePort>,
}

impl ConfigService {
    pub fn new(storage: Arc<dyn ConfigStoragePort>) -> Self {
        Self { storage }
    }

    pub fn load_all(&self) -> AppResult<AllConfigBundle> {
        let settings = self.load_or_default(
            SETTINGS_FILE,
            SETTINGS_SCHEMA_VERSION,
            AppSettings::default,
        )?;
        let keybindings = self.load_or_default(
            KEYBINDINGS_FILE,
            KEYBINDINGS_SCHEMA_VERSION,
            KeybindingOverridesFile::default,
        )?;
        let file_colors = self.load_or_default(
            FILE_COLORS_FILE,
            FILE_COLORS_SCHEMA_VERSION,
            default_file_color_config,
        )?;
        let session = self.load_optional::<SessionState>(SESSION_FILE, SESSION_SCHEMA_VERSION)?;

        Ok(AllConfigBundle {
            settings,
            keybindings,
            file_colors,
            session,
            data_dir: self.storage.data_dir(),
            is_portable: self.storage.is_portable(),
        })
    }

    pub fn save_settings(&self, mut settings: AppSettings) -> AppResult<()> {
        settings.schema_version = SETTINGS_SCHEMA_VERSION;
        self.write_json(SETTINGS_FILE, &settings)
    }

    pub fn save_keybindings(&self, mut overrides: KeybindingOverridesFile) -> AppResult<()> {
        overrides.schema_version = KEYBINDINGS_SCHEMA_VERSION;
        self.write_json(KEYBINDINGS_FILE, &overrides)
    }

    pub fn save_file_colors(&self, mut config: FileColorConfig) -> AppResult<()> {
        config.schema_version = FILE_COLORS_SCHEMA_VERSION;
        self.write_json(FILE_COLORS_FILE, &config)
    }

    pub fn save_session(&self, mut session: SessionState) -> AppResult<()> {
        session.schema_version = SESSION_SCHEMA_VERSION;
        self.write_json(SESSION_FILE, &session)
    }

    fn load_or_default<T, F>(
        &self,
        relative_path: &str,
        target_version: u32,
        default_fn: F,
    ) -> AppResult<T>
    where
        T: DeserializeOwned + Serialize,
        F: FnOnce() -> T,
    {
        match self.load_optional::<T>(relative_path, target_version)? {
            Some(value) => Ok(value),
            None => Ok(default_fn()),
        }
    }

    fn load_optional<T>(
        &self,
        relative_path: &str,
        target_version: u32,
    ) -> AppResult<Option<T>>
    where
        T: DeserializeOwned + Serialize,
    {
        let Some(raw) = self.storage.read_raw(relative_path)? else {
            return Ok(None);
        };
        let migrator = SchemaMigrator::new(target_version);
        let outcome = migrator.migrate_str::<T>(&raw)?;
        if let Some(from_version) = outcome.migrated_from {
            self.storage
                .backup_version(relative_path, from_version, &raw)?;
            self.write_json(relative_path, &outcome.value)?;
        }
        Ok(Some(outcome.value))
    }

    fn write_json<T: Serialize>(&self, relative_path: &str, value: &T) -> AppResult<()> {
        let json = serde_json::to_string_pretty(value).map_err(|err| {
            AppError::new(AppErrorCode::InternalError, "error.configSerializeFailed")
                .with_detail(err.to_string())
        })?;
        self.storage.write_atomic(relative_path, &json)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    use super::*;

    #[derive(Default)]
    struct MemoryStorage {
        files: Mutex<BTreeMap<String, String>>,
        backups: Mutex<Vec<(String, u32)>>,
    }

    impl ConfigStoragePort for MemoryStorage {
        fn data_dir(&self) -> String {
            r"C:\MemoryData".to_string()
        }

        fn is_portable(&self) -> bool {
            true
        }

        fn read_raw(&self, relative_path: &str) -> AppResult<Option<String>> {
            Ok(self.files.lock().unwrap().get(relative_path).cloned())
        }

        fn write_atomic(&self, relative_path: &str, content: &str) -> AppResult<()> {
            self.files
                .lock()
                .unwrap()
                .insert(relative_path.to_string(), content.to_string());
            Ok(())
        }

        fn backup_version(&self, relative_path: &str, from_version: u32, _raw: &str) -> AppResult<()> {
            self.backups
                .lock()
                .unwrap()
                .push((relative_path.to_string(), from_version));
            Ok(())
        }

        fn delete_file(&self, relative_path: &str) -> AppResult<()> {
            self.files.lock().unwrap().remove(relative_path);
            Ok(())
        }

        fn list_preset_ids(&self) -> AppResult<Vec<String>> {
            Ok(Vec::new())
        }
    }

    #[test]
    fn load_all_returns_defaults_when_storage_is_empty() {
        let storage = Arc::new(MemoryStorage::default());
        let service = ConfigService::new(storage);
        let bundle = service.load_all().unwrap();
        assert!(bundle.is_portable);
        assert_eq!(bundle.settings.schema_version, SETTINGS_SCHEMA_VERSION);
        assert!(bundle.session.is_none());
        assert!(!bundle.file_colors.rules.is_empty());
    }

    #[test]
    fn migrates_legacy_keybindings_and_creates_backup() {
        let storage = Arc::new(MemoryStorage::default());
        storage
            .write_atomic(KEYBINDINGS_FILE, r#"{"overrides":{"pane.toggleMode":"Control+Backquote"}}"#)
            .unwrap();
        let service = ConfigService::new(storage.clone());
        let bundle = service.load_all().unwrap();
        assert_eq!(bundle.keybindings.schema_version, 1);
        assert_eq!(
            bundle
                .keybindings
                .overrides
                .get("pane.toggleMode")
                .map(String::as_str),
            Some("Control+Backquote")
        );
        assert_eq!(
            *storage.backups.lock().unwrap(),
            vec![(KEYBINDINGS_FILE.to_string(), 0)]
        );
    }
}
