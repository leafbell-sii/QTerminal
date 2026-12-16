pub mod daemon_wire;
pub mod error;
pub mod explorer;
pub mod helper_wire;
pub mod preset;
pub mod settings;
pub mod system;
pub mod terminal;

pub use daemon_wire::{
    DaemonMetadataFile, DaemonRequest, DaemonResponse, DaemonSpawnSpec, DAEMON_PROTOCOL_VERSION,
};
pub use error::{AppError, AppErrorCode, AppResult};
pub use explorer::{
    BatchOpFailure, BatchOpResult, ClipboardFileEffect, ClipboardFiles, ConflictPolicy,
    CreateItemResult, DirListing, DriveInfo, DriveType, EntryKind, ExternalDragEffect,
    ExternalDragResult, FileColorConfig, FileColorRule, FileContentDto, FileEntry, FilePreviewKind,
    FsDirChangedEvent, GitDirStatusDto, GitFileStatus, GitStatusEntry, KnownFoldersDto,
    RenameItemResult, WriteFileResult,
};
pub use helper_wire::{
    read_frame, write_frame, HelperRequest, HelperResponse, HelperSpawnSpec,
    HELPER_MAX_FRAME_BYTES, HELPER_PROTOCOL_VERSION,
};
pub use preset::{
    DuplicatePolicy, ExternalAppActionOutcome, ExternalAppActionStatus, ExternalAppApplyReport,
    ExternalAppConfig, ExternalAppStatusChangedEvent, LayoutNodeDto, OnPresetSwitchPolicy,
    PaneKindDto, PaneViewModeDto, Preset, PresetPaneDto, PresetSummary, PresetTabDto,
    SplitDirectionDto, TrackedProcessDto, PRESET_SCHEMA_VERSION,
};
pub use settings::{
    AllConfigBundle, AppSettings, CursorStyle, DirSortPreference, DirViewModePreference,
    ExplorerSettings, ExplorerViewMode, FavoriteNode, FontSettings, KeybindingOverridesFile,
    LocaleCode, SessionState, SortField, SortOrder, StartupSettings, TerminalSettings, ThemeMode,
    UiDensity, WindowBounds, WindowStateFile, WorkspaceSessionDto, FILE_COLORS_SCHEMA_VERSION,
    KEYBINDINGS_SCHEMA_VERSION, SESSION_SCHEMA_VERSION, SETTINGS_SCHEMA_VERSION,
    WINDOW_STATE_SCHEMA_VERSION,
};
pub use system::{AppHealthDto, DesktopNotificationRequest, SleepPreventionStateDto};
pub use terminal::{
    BackgroundTerminalDto, CwdChangeSource, ElevatedHelperDisconnectedEvent, PromptState,
    PtyStreamEvent, ShellKind, ShellProfile, SyncCdReason, TerminalAttachResponse,
    TerminalFormatDropPathsResponse, TerminalNotificationEvent, TerminalNotificationKind,
    TerminalSessionStatus, TerminalSessionsChangedEvent, TerminalSpawnRequest,
    TerminalSpawnResponse, TerminalSyncCdResponse,
};

#[cfg(test)]
mod contract_export {
    use std::fs;
    use std::path::PathBuf;

    use ts_rs::TS;

    use crate::{
        AllConfigBundle, AppError, AppErrorCode, AppHealthDto, AppSettings, BackgroundTerminalDto,
        BatchOpFailure, BatchOpResult, ClipboardFileEffect, ClipboardFiles, ConflictPolicy,
        CreateItemResult, CursorStyle, CwdChangeSource, DesktopNotificationRequest, DirListing,
        DirSortPreference, DirViewModePreference, DriveInfo, DriveType, DuplicatePolicy,
        ElevatedHelperDisconnectedEvent, EntryKind, ExplorerSettings, ExplorerViewMode,
        ExternalAppActionOutcome, ExternalAppActionStatus, ExternalAppApplyReport,
        ExternalAppConfig, ExternalAppStatusChangedEvent, ExternalDragEffect, ExternalDragResult,
        FavoriteNode, FileColorConfig, FileColorRule, FileContentDto, FileEntry, FilePreviewKind,
        FontSettings, FsDirChangedEvent, GitDirStatusDto, GitFileStatus, GitStatusEntry,
        KeybindingOverridesFile, KnownFoldersDto, LayoutNodeDto,
        LocaleCode,
        OnPresetSwitchPolicy, PaneKindDto, PaneViewModeDto, Preset, PresetPaneDto, PresetSummary,
        PresetTabDto,
        PromptState, PtyStreamEvent, RenameItemResult, SessionState, ShellKind, ShellProfile,
        SleepPreventionStateDto, SortField, SortOrder, SplitDirectionDto, StartupSettings,
        SyncCdReason, TerminalAttachResponse, TerminalFormatDropPathsResponse,
        TerminalNotificationEvent, TerminalNotificationKind, TerminalSessionStatus,
        TerminalSessionsChangedEvent, TerminalSettings, TerminalSpawnRequest,
        TerminalSpawnResponse, TerminalSyncCdResponse, ThemeMode, TrackedProcessDto, UiDensity,
        WindowBounds, WindowStateFile, WorkspaceSessionDto, WriteFileResult,
    };

    fn export_dir() -> PathBuf {
        std::env::var_os("TS_RS_EXPORT_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("../../src/contracts/generated"))
    }

    #[test]
    fn export_bindings_index() {
        let out_dir = export_dir();
        fs::create_dir_all(&out_dir).expect("failed to create generated contracts directory");

        AppErrorCode::export_all_to(&out_dir).expect("export AppErrorCode");
        AppError::export_all_to(&out_dir).expect("export AppError");
        AppHealthDto::export_all_to(&out_dir).expect("export AppHealthDto");
        SleepPreventionStateDto::export_all_to(&out_dir).expect("export SleepPreventionStateDto");
        DesktopNotificationRequest::export_all_to(&out_dir)
            .expect("export DesktopNotificationRequest");
        EntryKind::export_all_to(&out_dir).expect("export EntryKind");
        FileEntry::export_all_to(&out_dir).expect("export FileEntry");
        DirListing::export_all_to(&out_dir).expect("export DirListing");
        DriveType::export_all_to(&out_dir).expect("export DriveType");
        DriveInfo::export_all_to(&out_dir).expect("export DriveInfo");
        ConflictPolicy::export_all_to(&out_dir).expect("export ConflictPolicy");
        BatchOpFailure::export_all_to(&out_dir).expect("export BatchOpFailure");
        BatchOpResult::export_all_to(&out_dir).expect("export BatchOpResult");
        ClipboardFileEffect::export_all_to(&out_dir).expect("export ClipboardFileEffect");
        ClipboardFiles::export_all_to(&out_dir).expect("export ClipboardFiles");
        RenameItemResult::export_all_to(&out_dir).expect("export RenameItemResult");
        CreateItemResult::export_all_to(&out_dir).expect("export CreateItemResult");
        FsDirChangedEvent::export_all_to(&out_dir).expect("export FsDirChangedEvent");
        KnownFoldersDto::export_all_to(&out_dir).expect("export KnownFoldersDto");
        FileColorRule::export_all_to(&out_dir).expect("export FileColorRule");
        FileColorConfig::export_all_to(&out_dir).expect("export FileColorConfig");
        FilePreviewKind::export_all_to(&out_dir).expect("export FilePreviewKind");
        FileContentDto::export_all_to(&out_dir).expect("export FileContentDto");
        ExternalDragEffect::export_all_to(&out_dir).expect("export ExternalDragEffect");
        ExternalDragResult::export_all_to(&out_dir).expect("export ExternalDragResult");
        WriteFileResult::export_all_to(&out_dir).expect("export WriteFileResult");
        GitFileStatus::export_all_to(&out_dir).expect("export GitFileStatus");
        GitStatusEntry::export_all_to(&out_dir).expect("export GitStatusEntry");
        GitDirStatusDto::export_all_to(&out_dir).expect("export GitDirStatusDto");
        ShellKind::export_all_to(&out_dir).expect("export ShellKind");
        ShellProfile::export_all_to(&out_dir).expect("export ShellProfile");
        TerminalSpawnRequest::export_all_to(&out_dir).expect("export TerminalSpawnRequest");
        TerminalSpawnResponse::export_all_to(&out_dir).expect("export TerminalSpawnResponse");
        CwdChangeSource::export_all_to(&out_dir).expect("export CwdChangeSource");
        PromptState::export_all_to(&out_dir).expect("export PromptState");
        PtyStreamEvent::export_all_to(&out_dir).expect("export PtyStreamEvent");
        SyncCdReason::export_all_to(&out_dir).expect("export SyncCdReason");
        TerminalSyncCdResponse::export_all_to(&out_dir).expect("export TerminalSyncCdResponse");
        TerminalFormatDropPathsResponse::export_all_to(&out_dir)
            .expect("export TerminalFormatDropPathsResponse");
        ElevatedHelperDisconnectedEvent::export_all_to(&out_dir)
            .expect("export ElevatedHelperDisconnectedEvent");
        TerminalSessionStatus::export_all_to(&out_dir).expect("export TerminalSessionStatus");
        BackgroundTerminalDto::export_all_to(&out_dir).expect("export BackgroundTerminalDto");
        TerminalAttachResponse::export_all_to(&out_dir).expect("export TerminalAttachResponse");
        TerminalSessionsChangedEvent::export_all_to(&out_dir)
            .expect("export TerminalSessionsChangedEvent");
        TerminalNotificationKind::export_all_to(&out_dir)
            .expect("export TerminalNotificationKind");
        TerminalNotificationEvent::export_all_to(&out_dir)
            .expect("export TerminalNotificationEvent");
        SplitDirectionDto::export_all_to(&out_dir).expect("export SplitDirectionDto");
        PaneKindDto::export_all_to(&out_dir).expect("export PaneKindDto");
        PaneViewModeDto::export_all_to(&out_dir).expect("export PaneViewModeDto");
        LayoutNodeDto::export_all_to(&out_dir).expect("export LayoutNodeDto");
        PresetTabDto::export_all_to(&out_dir).expect("export PresetTabDto");
        PresetPaneDto::export_all_to(&out_dir).expect("export PresetPaneDto");
        DuplicatePolicy::export_all_to(&out_dir).expect("export DuplicatePolicy");
        OnPresetSwitchPolicy::export_all_to(&out_dir).expect("export OnPresetSwitchPolicy");
        ExternalAppConfig::export_all_to(&out_dir).expect("export ExternalAppConfig");
        Preset::export_all_to(&out_dir).expect("export Preset");
        PresetSummary::export_all_to(&out_dir).expect("export PresetSummary");
        TrackedProcessDto::export_all_to(&out_dir).expect("export TrackedProcessDto");
        ExternalAppActionStatus::export_all_to(&out_dir).expect("export ExternalAppActionStatus");
        ExternalAppActionOutcome::export_all_to(&out_dir)
            .expect("export ExternalAppActionOutcome");
        ExternalAppApplyReport::export_all_to(&out_dir).expect("export ExternalAppApplyReport");
        ExternalAppStatusChangedEvent::export_all_to(&out_dir)
            .expect("export ExternalAppStatusChangedEvent");
        LocaleCode::export_all_to(&out_dir).expect("export LocaleCode");
        ThemeMode::export_all_to(&out_dir).expect("export ThemeMode");
        UiDensity::export_all_to(&out_dir).expect("export UiDensity");
        SortField::export_all_to(&out_dir).expect("export SortField");
        SortOrder::export_all_to(&out_dir).expect("export SortOrder");
        ExplorerViewMode::export_all_to(&out_dir).expect("export ExplorerViewMode");
        DirSortPreference::export_all_to(&out_dir).expect("export DirSortPreference");
        DirViewModePreference::export_all_to(&out_dir).expect("export DirViewModePreference");
        CursorStyle::export_all_to(&out_dir).expect("export CursorStyle");
        FontSettings::export_all_to(&out_dir).expect("export FontSettings");
        FavoriteNode::export_all_to(&out_dir).expect("export FavoriteNode");
        ExplorerSettings::export_all_to(&out_dir).expect("export ExplorerSettings");
        TerminalSettings::export_all_to(&out_dir).expect("export TerminalSettings");
        StartupSettings::export_all_to(&out_dir).expect("export StartupSettings");
        AppSettings::export_all_to(&out_dir).expect("export AppSettings");
        KeybindingOverridesFile::export_all_to(&out_dir).expect("export KeybindingOverridesFile");
        WindowBounds::export_all_to(&out_dir).expect("export WindowBounds");
        WindowStateFile::export_all_to(&out_dir).expect("export WindowStateFile");
        WorkspaceSessionDto::export_all_to(&out_dir).expect("export WorkspaceSessionDto");
        SessionState::export_all_to(&out_dir).expect("export SessionState");
        AllConfigBundle::export_all_to(&out_dir).expect("export AllConfigBundle");

        let index_content = "\
// This file was auto-generated by `cargo test -p qterminal-protocol export_bindings`.
// Do not edit this file manually.
export type { AllConfigBundle } from './AllConfigBundle';
export type { AppError } from './AppError';
export type { AppErrorCode } from './AppErrorCode';
export type { AppHealthDto } from './AppHealthDto';
export type { AppSettings } from './AppSettings';
export type { BackgroundTerminalDto } from './BackgroundTerminalDto';
export type { BatchOpFailure } from './BatchOpFailure';
export type { BatchOpResult } from './BatchOpResult';
export type { ClipboardFileEffect } from './ClipboardFileEffect';
export type { ClipboardFiles } from './ClipboardFiles';
export type { ConflictPolicy } from './ConflictPolicy';
export type { CreateItemResult } from './CreateItemResult';
export type { CursorStyle } from './CursorStyle';
export type { CwdChangeSource } from './CwdChangeSource';
export type { DesktopNotificationRequest } from './DesktopNotificationRequest';
export type { DirListing } from './DirListing';
export type { DirSortPreference } from './DirSortPreference';
export type { DirViewModePreference } from './DirViewModePreference';
export type { DriveInfo } from './DriveInfo';
export type { DriveType } from './DriveType';
export type { DuplicatePolicy } from './DuplicatePolicy';
export type { ElevatedHelperDisconnectedEvent } from './ElevatedHelperDisconnectedEvent';
export type { EntryKind } from './EntryKind';
export type { ExplorerSettings } from './ExplorerSettings';
export type { ExplorerViewMode } from './ExplorerViewMode';
export type { ExternalAppActionOutcome } from './ExternalAppActionOutcome';
export type { ExternalAppActionStatus } from './ExternalAppActionStatus';
export type { ExternalAppApplyReport } from './ExternalAppApplyReport';
export type { ExternalAppConfig } from './ExternalAppConfig';
export type { ExternalAppStatusChangedEvent } from './ExternalAppStatusChangedEvent';
export type { ExternalDragEffect } from './ExternalDragEffect';
export type { ExternalDragResult } from './ExternalDragResult';
export type { FavoriteNode } from './FavoriteNode';
export type { FileColorConfig } from './FileColorConfig';
export type { FileColorRule } from './FileColorRule';
export type { FileContentDto } from './FileContentDto';
export type { FileEntry } from './FileEntry';
export type { FilePreviewKind } from './FilePreviewKind';
export type { FontSettings } from './FontSettings';
export type { FsDirChangedEvent } from './FsDirChangedEvent';
export type { GitDirStatusDto } from './GitDirStatusDto';
export type { GitFileStatus } from './GitFileStatus';
export type { GitStatusEntry } from './GitStatusEntry';
export type { KeybindingOverridesFile } from './KeybindingOverridesFile';
export type { KnownFoldersDto } from './KnownFoldersDto';
export type { LayoutNodeDto } from './LayoutNodeDto';
export type { LocaleCode } from './LocaleCode';
export type { OnPresetSwitchPolicy } from './OnPresetSwitchPolicy';
export type { PaneKindDto } from './PaneKindDto';
export type { PaneViewModeDto } from './PaneViewModeDto';
export type { Preset } from './Preset';
export type { PresetPaneDto } from './PresetPaneDto';
export type { PresetSummary } from './PresetSummary';
export type { PresetTabDto } from './PresetTabDto';
export type { PromptState } from './PromptState';
export type { PtyStreamEvent } from './PtyStreamEvent';
export type { RenameItemResult } from './RenameItemResult';
export type { SessionState } from './SessionState';
export type { ShellKind } from './ShellKind';
export type { ShellProfile } from './ShellProfile';
export type { SleepPreventionStateDto } from './SleepPreventionStateDto';
export type { SortField } from './SortField';
export type { SortOrder } from './SortOrder';
export type { SplitDirectionDto } from './SplitDirectionDto';
export type { StartupSettings } from './StartupSettings';
export type { SyncCdReason } from './SyncCdReason';
export type { TerminalAttachResponse } from './TerminalAttachResponse';
export type { TerminalFormatDropPathsResponse } from './TerminalFormatDropPathsResponse';
export type { TerminalNotificationEvent } from './TerminalNotificationEvent';
export type { TerminalNotificationKind } from './TerminalNotificationKind';
export type { TerminalSessionStatus } from './TerminalSessionStatus';
export type { TerminalSessionsChangedEvent } from './TerminalSessionsChangedEvent';
export type { TerminalSettings } from './TerminalSettings';
export type { TerminalSpawnRequest } from './TerminalSpawnRequest';
export type { TerminalSpawnResponse } from './TerminalSpawnResponse';
export type { TerminalSyncCdResponse } from './TerminalSyncCdResponse';
export type { ThemeMode } from './ThemeMode';
export type { TrackedProcessDto } from './TrackedProcessDto';
export type { UiDensity } from './UiDensity';
export type { WindowBounds } from './WindowBounds';
export type { WindowStateFile } from './WindowStateFile';
export type { WorkspaceSessionDto } from './WorkspaceSessionDto';
export type { WriteFileResult } from './WriteFileResult';
";
        fs::write(out_dir.join("index.ts"), index_content)
            .expect("failed to write generated contracts index.ts");
    }
}
