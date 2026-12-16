# 02. 데이터 계약, 인-프로세스 서비스 API 및 JSON 스키마

> **단일 진실 원천**: `qterminal-protocol`의 Rust 타입을 `qterminal-core`, `qterminal-infra`, `qterminal-term-ui`, `qterminal-app`이 직접 공유합니다. (WebView IPC, `ts-rs`, Base64/HTTP 프로토콜은 제거되었습니다.)

---

## 1. 에러 계약 (`AppError`)

`crates/qterminal-protocol/src/error.rs`에 정의된 `AppError { code: AppErrorCode, message: String, details: Option<BTreeMap<String, String>>, retryable: bool }` 및 `AppResult<T>`를 전 계층이 공유합니다.
* 주요 코드: `NotFound`, `PermissionDenied`, `AlreadyExists`, `InvalidPath`, `InvalidArgument`, `IoError`, `ShellNotFound`, `PtySpawnFailed`, `ElevatedDenied`, `ElevatedDisconnected`, `DaemonUnavailable`, `ProcessLaunchFailed`, `SchemaMigrationFailed`, `Internal`.

---

## 2. 인-프로세스 서비스 계약 (`AppState` → `qterminal-app` Controller)

`qterminal-app`은 Tauri 커맨드 없이 `Arc<Service>` 메서드를 백그라운드 워커 또는 비동기 태스크로 직접 호출합니다.

| 서비스 (`qterminal-core`) | 주요 메서드 & 역할 | UI 통지 이벤트 (`invoke_from_event_loop`) |
| :--- | :--- | :--- |
| **`ExplorerService`** | `list_dir`, `get_git_status`, `list_drives`, `watch_dir`/`unwatch_dir`, `copy_items`, `move_items`, `rename_item`, `create_dir`, `create_file`, `delete_items`, `open_default`, `reveal_in_os`, `clipboard_set`/`get`, `read_file_preview`, `write_text_file`, `start_external_drag`, `get_icon_png`, `get_thumbnail_png` | `FsDirChangedEvent` |
| **`TerminalManager`** | `list_profiles`, `spawn`, `list_sessions`, `attach`, `detach`, `popout_wt`, `update_binding`, `write`, `resize`, `kill`, `kill_all`, `sync_cd`, `format_drop_paths`, `has_active_elevated_sessions` | `PtyStreamEvent` (직접 `TerminalPool`로 전달), `TerminalSessionsChangedEvent`, `TerminalNotificationEvent`, `ElevatedHelperDisconnectedEvent` |
| **`ConfigService`** | `load_all`, `save_settings`, `save_keybindings`, `save_file_colors`, `save_session`, `load_window_state`/`save_window_state` | — |
| **`PresetService`** | `list`, `get`, `save`, `delete`, `apply_external_apps`, `list_tracked_processes`, `stop_external_app` | `ExternalAppStatusChangedEvent` |
| **`PowerManagementService`** | `set_session_prevent_sleep`, `get_state`, `release_session`/`release_all` | `SleepPreventionStateDto` |
| **`DesktopNotificationPort`** | `notify(DesktopNotificationRequest)` | 클릭 시 `session_id` 포커스 콜백 |
| **`SystemService`** | `health() -> AppHealthDto` | — |

---

## 3. Slint UI 모델 계약 (`qterminal-app/ui/`)

Slint는 중첩 재귀 모델을 피하고 평탄화된 `VecModel<T>`로 바인딩합니다.
* **`PaneSlotModel`**: `pane_id`, `x`, `y`, `width`, `height`, `visible`, `focused`, `kind` (`normal` | `session_list`), `view_mode` (`explorer` | `terminal`), `sync_locked`, `title`, `is_elevated`, `prevent_sleep`, `terminal_image: image`
* **`SplitterSlotModel`**: `node_id`, `x`, `y`, `width`, `height`, `vertical: bool`
* **`FileRowModel`**: `name`, `path`, `is_dir`, `size_text`, `mtime_text`, `ext_color: color`, `icon: image`, `selected`, `pinned`, `git_badge`, `git_color: color`, `git_ignored`
* **`WorkspaceTabModel` / `PaneTabModel`**: `id`, `title`, `active`, `has_running_terminal`, `has_notification`

---

## 4. 영속 JSON 스키마 및 하위 호환 계약 (v0.2.1 무손실 호환)

저장 위치: 기본 `%APPDATA%\QTerminal\`, 실행 파일 옆에 `portable.flag` 존재 시 `.\data\`.
모든 파일은 `schemaVersion`을 포함하며 `qterminal-core::schema`의 순수 마이그레이션 파이프라인을 통과합니다.

| 파일 | 스키마 상수 | 핵심 필드 (`qterminal-protocol`) |
| :--- | :--- | :--- |
| `settings.json` | `SETTINGS_SCHEMA_VERSION` | `theme`, `density`, `locale`, `font`, `explorer`(숨김/보기/정렬/핀/즐겨찾기 트리/폴더별 선호도), `terminal`(기본 쉘/커스텀 프로필/스크롤백/OSC 동기화/알림), `startup` |
| `keybindings.json` | `KEYBINDINGS_SCHEMA_VERSION` | `overrides: BTreeMap<String, String>` (`PhysicalKey::Code` 문자열 조합) |
| `file-colors.json` | `FILE_COLORS_SCHEMA_VERSION` | `rules: Vec<FileColorRule>` (확장자·글롭 패턴별 다크/라이트 색상) |
| `session.json` | `SESSION_SCHEMA_VERSION` | `workspaces: Vec<WorkspaceSessionDto>`, `active_workspace_id`, 각 워크스페이스의 `LayoutNodeDto` 및 탭/경로/모드/터미널 세션 바인딩 |
| `window-state.json` | `WINDOW_STATE_SCHEMA_VERSION` | `WindowBounds` (`x, y, width, height, maximized`) |
| `presets/<id>.json` | `PRESET_SCHEMA_VERSION` | `Preset` (레이아웃 트리, 패널/탭/시작명령, `external_apps: Vec<ExternalAppConfig>`) |

---

## 5. 사이드카 Wire 프로토콜 (변경 없음)
* **UAC Helper** (`crates/qterminal-protocol/src/helper_wire.rs`): 길이 접두(4-byte LE) JSON 프레임, `HELPER_PROTOCOL_VERSION`, ACL 보호 Named Pipe.
* **Persistent PTY Daemon** (`crates/qterminal-protocol/src/daemon_wire.rs`): `DAEMON_PROTOCOL_VERSION` (v3), 세션 목록·부착·256KB 스크롤백 리플레이·`wt.exe --attach-console` 지원.
