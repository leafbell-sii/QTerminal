use std::sync::{Arc, Mutex};

use qterminal_protocol::{
    AllConfigBundle, AppError, AppErrorCode, AppResult, AppSettings, FileColorConfig,
    KeybindingOverridesFile, SessionState, WindowStateFile, FILE_COLORS_SCHEMA_VERSION, KEYBINDINGS_SCHEMA_VERSION, SESSION_SCHEMA_VERSION,
    SETTINGS_SCHEMA_VERSION, WINDOW_STATE_SCHEMA_VERSION,
};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::explorer::default_file_color_config;
use crate::ports::{ConfigStoragePort, KnownFoldersPort};
use crate::schema::SchemaMigrator;

const SETTINGS_FILE: &str = "settings.json";
const KEYBINDINGS_FILE: &str = "keybindings.json";
const FILE_COLORS_FILE: &str = "file-colors.json";
const SESSION_FILE: &str = "session.json";
const WINDOW_STATE_FILE: &str = "window-state.json";

pub struct ConfigService {
    storage: Arc<dyn ConfigStoragePort>,
    known_folders: Option<Arc<dyn KnownFoldersPort>>,
    window_state_lock: Mutex<()>,
}

impl ConfigService {
    pub fn new(storage: Arc<dyn ConfigStoragePort>) -> Self {
        Self {
            storage,
            known_folders: None,
            window_state_lock: Mutex::new(()),
        }
    }

    pub fn with_known_folders(mut self, known_folders: Arc<dyn KnownFoldersPort>) -> Self {
        self.known_folders = Some(known_folders);
        self
    }

    pub fn load_all(&self) -> AppResult<AllConfigBundle> {
        let settings = self.load_settings()?;
        let keybindings = self.load_or_default(
            KEYBINDINGS_FILE,
            KEYBINDINGS_SCHEMA_VERSION,
            KeybindingOverridesFile::default,
        )?;
        let file_colors = self.load_file_colors()?;
        let session = self.load_session()?;

        let known_folders = self
            .known_folders
            .as_ref()
            .map(|p| p.get_known_folders())
            .unwrap_or_default();

        Ok(AllConfigBundle {
            settings,
            keybindings,
            file_colors,
            session,
            data_dir: self.storage.data_dir(),
            is_portable: self.storage.is_portable(),
            known_folders,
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

    pub fn load_window_state(&self) -> AppResult<Option<WindowStateFile>> {
        let _guard = self.window_state_lock.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("window_state_lock poisoned")
        })?;
        self.load_optional(WINDOW_STATE_FILE, WINDOW_STATE_SCHEMA_VERSION)
    }

    pub fn save_window_state(&self, mut state: WindowStateFile) -> AppResult<()> {
        let _guard = self.window_state_lock.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("window_state_lock poisoned")
        })?;
        state.schema_version = WINDOW_STATE_SCHEMA_VERSION;
        self.write_json(WINDOW_STATE_FILE, &state)
    }

    fn load_settings(&self) -> AppResult<AppSettings> {
        let Some(raw) = self.storage.read_raw(SETTINGS_FILE)? else {
            return Ok(AppSettings::default());
        };
        let migrator =
            SchemaMigrator::new(SETTINGS_SCHEMA_VERSION).with_step(1, migrate_settings_v1_to_v2);
        let outcome = migrator.migrate_str::<AppSettings>(&raw)?;
        if let Some(from_version) = outcome.migrated_from {
            self.storage
                .backup_version(SETTINGS_FILE, from_version, &raw)?;
            self.write_json(SETTINGS_FILE, &outcome.value)?;
        }
        Ok(outcome.value)
    }

    fn load_session(&self) -> AppResult<Option<SessionState>> {
        let Some(raw) = self.storage.read_raw(SESSION_FILE)? else {
            return Ok(None);
        };
        let migrator =
            SchemaMigrator::new(SESSION_SCHEMA_VERSION).with_step(1, migrate_session_v1_to_v2);
        let outcome = migrator.migrate_str::<SessionState>(&raw)?;
        if let Some(from_version) = outcome.migrated_from {
            self.storage
                .backup_version(SESSION_FILE, from_version, &raw)?;
            self.write_json(SESSION_FILE, &outcome.value)?;
        }
        Ok(Some(outcome.value))
    }

    fn load_file_colors(&self) -> AppResult<FileColorConfig> {
        let Some(raw) = self.storage.read_raw(FILE_COLORS_FILE)? else {
            return Ok(default_file_color_config());
        };
        let migrator =
            SchemaMigrator::new(FILE_COLORS_SCHEMA_VERSION).with_step(1, migrate_file_colors_v1_to_v2);
        let outcome = migrator.migrate_str::<FileColorConfig>(&raw)?;
        if let Some(from_version) = outcome.migrated_from {
            self.storage
                .backup_version(FILE_COLORS_FILE, from_version, &raw)?;
            self.write_json(FILE_COLORS_FILE, &outcome.value)?;
        }
        Ok(outcome.value)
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

fn migrate_settings_v1_to_v2(value: &mut serde_json::Value) -> AppResult<()> {
    let Some(explorer) = value.get_mut("explorer").and_then(|v| v.as_object_mut()) else {
        return Ok(());
    };
    let Some(favorites) = explorer.get_mut("favorites").and_then(|v| v.as_array_mut()) else {
        return Ok(());
    };

    let upgraded: Vec<serde_json::Value> = favorites
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            if item.get("type").is_some() {
                return Some(item.clone());
            }
            let path = item.get("path")?.as_str()?;
            let label = item
                .get("label")
                .and_then(|v| v.as_str())
                .unwrap_or(path);
            Some(serde_json::json!({
                "type": "bookmark",
                "id": format!("fav-migrated-{idx}"),
                "label": label,
                "path": path,
            }))
        })
        .collect();

    *favorites = upgraded;
    Ok(())
}

fn migrate_session_v1_to_v2(value: &mut serde_json::Value) -> AppResult<()> {
    let Some(obj) = value.as_object_mut() else {
        return Ok(());
    };
    if obj.contains_key("workspaces") {
        return Ok(());
    }

    let active_preset_id = obj.remove("activePresetId").unwrap_or(serde_json::Value::Null);
    let active_pane_id = obj
        .remove("activePaneId")
        .unwrap_or_else(|| serde_json::Value::String("pane-1".to_string()));
    let zoomed_pane_id = obj.remove("zoomedPaneId").unwrap_or(serde_json::Value::Null);
    let layout = obj
        .remove("layout")
        .unwrap_or_else(|| serde_json::json!({ "type": "leaf", "paneId": "pane-1" }));
    let panes = obj
        .remove("panes")
        .unwrap_or_else(|| serde_json::json!({}));

    let ws = serde_json::json!({
        "id": "ws-1",
        "name": "세션 1",
        "activePresetId": active_preset_id,
        "activePaneId": active_pane_id,
        "zoomedPaneId": zoomed_pane_id,
        "layout": layout,
        "panes": panes,
    });

    obj.insert(
        "activeWorkspaceId".to_string(),
        serde_json::Value::String("ws-1".to_string()),
    );
    obj.insert("workspaces".to_string(), serde_json::Value::Array(vec![ws]));
    Ok(())
}

fn migrate_file_colors_v1_to_v2(value: &mut serde_json::Value) -> AppResult<()> {
    const LEGACY_IDS: &[&str] = &["dir", "exec", "archive", "code", "config", "media", "doc"];
    let is_legacy_default = value
        .get("rules")
        .and_then(|r| r.as_array())
        .map(|arr| {
            arr.len() == LEGACY_IDS.len()
                && arr
                    .iter()
                    .zip(LEGACY_IDS.iter())
                    .all(|(item, expected)| item.get("id").and_then(|v| v.as_str()) == Some(*expected))
        })
        .unwrap_or(false);

    if is_legacy_default {
        let upgraded = serde_json::to_value(default_file_color_config()).map_err(|err| {
            AppError::new(AppErrorCode::InternalError, "error.configSerializeFailed")
                .with_detail(err.to_string())
        })?;
        *value = upgraded;
    }
    Ok(())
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

    #[test]
    fn migrates_legacy_v1_default_file_colors_to_v2_palette() {
        let storage = Arc::new(MemoryStorage::default());
        let legacy = serde_json::json!({
            "schemaVersion": 1,
            "rules": [
                {"id":"dir","label":"폴더","entryKind":"directory","extensions":[],"color":"#61AFEF","bold":true,"enabled":true},
                {"id":"exec","label":"실행","entryKind":"file","extensions":["exe"],"color":"#98C379","bold":false,"enabled":true},
                {"id":"archive","label":"압축","entryKind":"file","extensions":["zip"],"color":"#E06C75","bold":false,"enabled":true},
                {"id":"code","label":"코드","entryKind":"file","extensions":["rs"],"color":"#E5C07B","bold":false,"enabled":true},
                {"id":"config","label":"설정","entryKind":"file","extensions":["json"],"color":"#C678DD","bold":false,"enabled":true},
                {"id":"media","label":"미디어","entryKind":"file","extensions":["png"],"color":"#56B6C2","bold":false,"enabled":true},
                {"id":"doc","label":"문서","entryKind":"file","extensions":["txt"],"color":"#ABB2BF","bold":false,"enabled":true}
            ]
        });
        storage
            .write_atomic(FILE_COLORS_FILE, &legacy.to_string())
            .unwrap();

        let service = ConfigService::new(storage.clone());
        let bundle = service.load_all().unwrap();
        assert_eq!(bundle.file_colors.schema_version, 2);
        assert!(bundle.file_colors.rules.iter().any(|r| r.id == "c_cpp"));
        assert!(bundle.file_colors.rules.iter().any(|r| r.id == "text"));
        assert_eq!(
            *storage.backups.lock().unwrap(),
            vec![(FILE_COLORS_FILE.to_string(), 1)]
        );
    }

    #[test]
    fn preserves_custom_v1_file_colors_during_v2_migration() {
        let storage = Arc::new(MemoryStorage::default());
        let custom = serde_json::json!({
            "schemaVersion": 1,
            "rules": [
                {"id":"my-custom","label":"Custom","entryKind":"file","extensions":["foo"],"color":"#FF00FF","bold":true,"enabled":true}
            ]
        });
        storage
            .write_atomic(FILE_COLORS_FILE, &custom.to_string())
            .unwrap();

        let service = ConfigService::new(storage);
        let bundle = service.load_all().unwrap();
        assert_eq!(bundle.file_colors.schema_version, 2);
        assert_eq!(bundle.file_colors.rules.len(), 1);
        assert_eq!(bundle.file_colors.rules[0].id, "my-custom");
    }

    #[test]
    fn migrates_v1_flat_favorites_to_v2_tree_nodes() {
        let storage = Arc::new(MemoryStorage::default());
        let legacy = serde_json::json!({
            "schemaVersion": 1,
            "locale": "ko",
            "explorer": {
                "showHiddenFiles": false,
                "defaultSortField": "name",
                "defaultSortOrder": "asc",
                "foldersFirst": true,
                "enableFileColorCoding": true,
                "favorites": [
                    { "label": "Desktop", "path": "C:\\Users\\me\\Desktop" },
                    { "label": "Work", "path": "D:\\Work" }
                ]
            }
        });
        storage
            .write_atomic(SETTINGS_FILE, &legacy.to_string())
            .unwrap();

        let service = ConfigService::new(storage.clone());
        let bundle = service.load_all().unwrap();
        assert_eq!(bundle.settings.schema_version, 2);
        assert_eq!(bundle.settings.explorer.favorites.len(), 2);
        assert!(matches!(
            &bundle.settings.explorer.favorites[0],
            qterminal_protocol::FavoriteNode::Bookmark { label, path, .. }
                if label == "Desktop" && path == r"C:\Users\me\Desktop"
        ));
        assert!(matches!(
            &bundle.settings.explorer.favorites[1],
            qterminal_protocol::FavoriteNode::Bookmark { label, path, .. }
                if label == "Work" && path == r"D:\Work"
        ));
        assert_eq!(
            *storage.backups.lock().unwrap(),
            vec![(SETTINGS_FILE.to_string(), 1)]
        );
    }

    #[test]
    fn migrates_v1_session_to_v2_workspace_list() {
        let storage = Arc::new(MemoryStorage::default());
        let legacy = serde_json::json!({
            "schemaVersion": 1,
            "activePresetId": "dev",
            "activePaneId": "pane-2",
            "zoomedPaneId": null,
            "window": { "width": 1440, "height": 900, "x": 10, "y": 20, "maximized": false },
            "layout": { "type": "leaf", "paneId": "pane-2" },
            "panes": {}
        });
        storage
            .write_atomic(SESSION_FILE, &legacy.to_string())
            .unwrap();

        let service = ConfigService::new(storage.clone());
        let bundle = service.load_all().unwrap();
        let session = bundle.session.expect("session migrated");
        assert_eq!(session.schema_version, 2);
        assert_eq!(session.active_workspace_id, "ws-1");
        assert_eq!(session.workspaces.len(), 1);
        assert_eq!(session.workspaces[0].id, "ws-1");
        assert_eq!(session.workspaces[0].active_pane_id, "pane-2");
        assert_eq!(session.workspaces[0].active_preset_id.as_deref(), Some("dev"));
        assert_eq!(
            *storage.backups.lock().unwrap(),
            vec![(SESSION_FILE.to_string(), 1)]
        );
    }

    #[test]
    fn saves_and_loads_window_state_independently_of_session() {
        let storage = Arc::new(MemoryStorage::default());
        let service = ConfigService::new(storage);
        assert!(service.load_window_state().unwrap().is_none());

        let state = WindowStateFile {
            schema_version: 0,
            x: 180,
            y: 90,
            width: 1024,
            height: 680,
            maximized: true,
            scale_factor_x1000: 1250,
        };
        service.save_window_state(state).unwrap();

        let loaded = service.load_window_state().unwrap().expect("window state");
        assert_eq!(loaded.schema_version, WINDOW_STATE_SCHEMA_VERSION);
        assert_eq!(loaded.x, 180);
        assert_eq!(loaded.y, 90);
        assert_eq!(loaded.width, 1024);
        assert_eq!(loaded.height, 680);
        assert!(loaded.maximized);
        assert_eq!(loaded.scale_factor_x1000, 1250);
    }
}
