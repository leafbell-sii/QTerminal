use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{FileColorConfig, KnownFoldersDto, LayoutNodeDto, PresetPaneDto, ShellProfile};

pub const SETTINGS_SCHEMA_VERSION: u32 = 2;
pub const KEYBINDINGS_SCHEMA_VERSION: u32 = 1;
pub const FILE_COLORS_SCHEMA_VERSION: u32 = 2;
pub const SESSION_SCHEMA_VERSION: u32 = 2;
pub const WINDOW_STATE_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LocaleCode {
    #[default]
    Ko,
    En,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UiDensity {
    #[default]
    Compact,
    Comfortable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SortField {
    Name,
    Size,
    Type,
    Modified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SortOrder {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ExplorerViewMode {
    #[default]
    Details,
    MediumIcons,
    LargeIcons,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DirSortPreference {
    pub field: SortField,
    pub order: SortOrder,
    #[ts(type = "number")]
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DirViewModePreference {
    pub mode: ExplorerViewMode,
    #[ts(type = "number")]
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CursorStyle {
    Block,
    Bar,
    Underline,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FontSettings {
    pub ui_family: String,
    pub ui_size_px: u32,
    pub terminal_family: String,
    pub terminal_size_px: u32,
    pub terminal_line_height: f64,
}

impl Default for FontSettings {
    fn default() -> Self {
        Self {
            ui_family: "Segoe UI Variable, Malgun Gothic, sans-serif".to_string(),
            ui_size_px: 13,
            terminal_family: "Cascadia Mono, D2Coding, Consolas, monospace".to_string(),
            terminal_size_px: 13,
            terminal_line_height: 1.2,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum FavoriteNode {
    Folder {
        id: String,
        name: String,
        #[serde(default)]
        children: Vec<FavoriteNode>,
    },
    Bookmark {
        id: String,
        label: String,
        path: String,
    },
}

fn default_true() -> bool {
    true
}

fn default_scale_factor_x1000() -> u32 {
    1000
}

fn default_notify_min_duration_secs() -> u32 {
    5
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExplorerSettings {
    pub show_hidden_files: bool,
    pub default_sort_field: SortField,
    pub default_sort_order: SortOrder,
    pub folders_first: bool,
    pub enable_file_color_coding: bool,
    #[serde(default)]
    pub favorites: Vec<FavoriteNode>,
    #[serde(default = "default_true")]
    pub prioritize_pinned_items: bool,
    #[serde(default)]
    #[ts(type = "Record<string, string[]>")]
    pub pinned_items_by_dir: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub sort_by_dir: BTreeMap<String, DirSortPreference>,
    #[serde(default)]
    pub default_view_mode: ExplorerViewMode,
    #[serde(default)]
    pub view_mode_by_dir: BTreeMap<String, DirViewModePreference>,
}

impl Default for ExplorerSettings {
    fn default() -> Self {
        Self {
            show_hidden_files: false,
            default_sort_field: SortField::Name,
            default_sort_order: SortOrder::Asc,
            folders_first: true,
            enable_file_color_coding: true,
            favorites: vec![
                FavoriteNode::Bookmark {
                    id: "fav-desktop".to_string(),
                    label: "Desktop".to_string(),
                    path: r"%USERPROFILE%\Desktop".to_string(),
                },
                FavoriteNode::Bookmark {
                    id: "fav-downloads".to_string(),
                    label: "Downloads".to_string(),
                    path: r"%USERPROFILE%\Downloads".to_string(),
                },
            ],
            prioritize_pinned_items: true,
            pinned_items_by_dir: BTreeMap::new(),
            sort_by_dir: BTreeMap::new(),
            default_view_mode: ExplorerViewMode::Details,
            view_mode_by_dir: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TerminalSettings {
    pub default_shell_profile_id: String,
    pub keep_alive_on_switch_default: bool,
    pub scrollback_lines: u32,
    pub enable_osc_cwd_sync: bool,
    pub confirm_before_run_untrusted_startup_cmd: bool,
    pub cursor_style: CursorStyle,
    pub cursor_blink: bool,
    #[serde(default = "default_true")]
    pub notify_on_command_complete: bool,
    #[serde(default = "default_notify_min_duration_secs")]
    pub notify_min_duration_secs: u32,
    #[serde(default = "default_true")]
    pub notify_on_bell_and_osc: bool,
    #[serde(default = "default_true")]
    pub notify_desktop_toast: bool,
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            default_shell_profile_id: "auto:pwsh".to_string(),
            keep_alive_on_switch_default: true,
            scrollback_lines: 5000,
            enable_osc_cwd_sync: true,
            confirm_before_run_untrusted_startup_cmd: true,
            cursor_style: CursorStyle::Block,
            cursor_blink: true,
            notify_on_command_complete: true,
            notify_min_duration_secs: 5,
            notify_on_bell_and_osc: true,
            notify_desktop_toast: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StartupSettings {
    pub restore_last_session: bool,
    #[serde(default)]
    pub default_preset_id: Option<String>,
}

impl Default for StartupSettings {
    fn default() -> Self {
        Self {
            restore_last_session: true,
            default_preset_id: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppSettings {
    pub schema_version: u32,
    #[serde(default)]
    pub locale: LocaleCode,
    #[serde(default)]
    pub theme: ThemeMode,
    #[serde(default)]
    pub ui_density: UiDensity,
    #[serde(default)]
    pub font: FontSettings,
    #[serde(default)]
    pub explorer: ExplorerSettings,
    #[serde(default)]
    pub terminal: TerminalSettings,
    #[serde(default)]
    pub startup: StartupSettings,
    #[serde(default)]
    pub custom_shell_profiles: Vec<ShellProfile>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            locale: LocaleCode::Ko,
            theme: ThemeMode::Dark,
            ui_density: UiDensity::Compact,
            font: FontSettings::default(),
            explorer: ExplorerSettings::default(),
            terminal: TerminalSettings::default(),
            startup: StartupSettings::default(),
            custom_shell_profiles: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct KeybindingOverridesFile {
    pub schema_version: u32,
    #[serde(default)]
    #[ts(type = "Record<string, string>")]
    pub overrides: BTreeMap<String, String>,
}

impl Default for KeybindingOverridesFile {
    fn default() -> Self {
        Self {
            schema_version: KEYBINDINGS_SCHEMA_VERSION,
            overrides: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WindowStateFile {
    pub schema_version: u32,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
    #[serde(default = "default_scale_factor_x1000")]
    pub scale_factor_x1000: u32,
}

impl Default for WindowStateFile {
    fn default() -> Self {
        Self {
            schema_version: WINDOW_STATE_SCHEMA_VERSION,
            x: 120,
            y: 80,
            width: 1440,
            height: 900,
            maximized: false,
            scale_factor_x1000: 1000,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WindowBounds {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub maximized: bool,
}

impl Default for WindowBounds {
    fn default() -> Self {
        Self {
            width: 1440,
            height: 900,
            x: 120,
            y: 80,
            maximized: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WorkspaceSessionDto {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub active_preset_id: Option<String>,
    pub active_pane_id: String,
    #[serde(default)]
    pub zoomed_pane_id: Option<String>,
    pub layout: LayoutNodeDto,
    pub panes: BTreeMap<String, PresetPaneDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SessionState {
    pub schema_version: u32,
    pub active_workspace_id: String,
    #[serde(default)]
    pub workspaces: Vec<WorkspaceSessionDto>,
    #[serde(default)]
    pub window: WindowBounds,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AllConfigBundle {
    pub settings: AppSettings,
    pub keybindings: KeybindingOverridesFile,
    pub file_colors: FileColorConfig,
    pub session: Option<SessionState>,
    pub data_dir: String,
    pub is_portable: bool,
    #[serde(default)]
    pub known_folders: KnownFoldersDto,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_settings_default_matches_spec_v2() {
        let settings = AppSettings::default();
        let json = serde_json::to_value(&settings).unwrap();
        assert_eq!(json["schemaVersion"], 2);
        assert_eq!(json["locale"], "ko");
        assert_eq!(json["theme"], "dark");
        assert_eq!(json["uiDensity"], "compact");
        assert_eq!(json["terminal"]["scrollbackLines"], 5000);
        assert_eq!(json["startup"]["restoreLastSession"], true);
        assert_eq!(json["explorer"]["favorites"][0]["type"], "bookmark");
        assert_eq!(json["explorer"]["favorites"][0]["label"], "Desktop");
        assert_eq!(json["explorer"]["prioritizePinnedItems"], true);
        assert_eq!(json["explorer"]["pinnedItemsByDir"], serde_json::json!({}));
    }

    #[test]
    fn explorer_settings_backward_compatible_without_pinned_fields() {
        let legacy_v2 = serde_json::json!({
            "showHiddenFiles": true,
            "defaultSortField": "name",
            "defaultSortOrder": "asc",
            "foldersFirst": true,
            "enableFileColorCoding": true,
            "favorites": []
        });
        let parsed: ExplorerSettings = serde_json::from_value(legacy_v2).unwrap();
        assert!(parsed.prioritize_pinned_items);
        assert!(parsed.pinned_items_by_dir.is_empty());
    }

    #[test]
    fn favorite_node_serializes_as_camel_case_tagged_union() {
        let folder = FavoriteNode::Folder {
            id: "f-1".to_string(),
            name: "Work".to_string(),
            children: vec![FavoriteNode::Bookmark {
                id: "b-1".to_string(),
                label: "Repo".to_string(),
                path: r"C:\Workspace\repo".to_string(),
            }],
        };
        let json = serde_json::to_value(&folder).unwrap();
        assert_eq!(json["type"], "folder");
        assert_eq!(json["name"], "Work");
        assert_eq!(json["children"][0]["type"], "bookmark");
        assert_eq!(json["children"][0]["label"], "Repo");
    }

    #[test]
    fn window_state_file_roundtrips_with_default_scale_factor() {
        let legacy = serde_json::json!({
            "schemaVersion": 1,
            "x": 100,
            "y": 50,
            "width": 1200,
            "height": 800,
            "maximized": true
        });
        let parsed: WindowStateFile = serde_json::from_value(legacy).unwrap();
        assert_eq!(parsed.schema_version, WINDOW_STATE_SCHEMA_VERSION);
        assert_eq!(parsed.width, 1200);
        assert_eq!(parsed.height, 800);
        assert!(parsed.maximized);
        assert_eq!(parsed.scale_factor_x1000, 1000);
    }
}
