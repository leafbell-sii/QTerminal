# 02. 데이터 계약, IPC 프로토콜 및 설정 스키마

> **단일 진실 원천 (SSOT)**: 모든 IPC 요청/응답 DTO와 에러 타입은 `crates/qterminal-protocol`에 정의하며 `#[derive(Serialize, Deserialize, TS)]` (`ts-rs`)로 `src/contracts/generated/`에 TypeScript 타입을 자동 생성합니다.
>
> **직렬화 규칙**: 모든 Rust 구조체는 `#[serde(rename_all = "camelCase")]`, Enum은 `#[serde(tag = "type", rename_all = "camelCase")]` (Tagged Union)을 사용합니다.

---

## 1. 통합 에러 계약 (`AppError`)

백엔드의 모든 Tauri Command는 `Result<T, AppError>`를 반환합니다. 문자열 에러(`Result<T, String>`) 반환을 금지합니다.

```ts
export type AppErrorCode =
  | 'NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'ALREADY_EXISTS'
  | 'INVALID_PATH'
  | 'INVALID_ARGUMENT'
  | 'IO_ERROR'
  | 'CLIPBOARD_ERROR'
  | 'PTY_SPAWN_FAILED'
  | 'PTY_NOT_FOUND'
  | 'UAC_CANCELLED'
  | 'ELEVATED_HELPER_UNAVAILABLE'
  | 'EXTERNAL_APP_LAUNCH_FAILED'
  | 'SCHEMA_VALIDATION_FAILED'
  | 'INTERNAL_ERROR';

export interface AppError {
  code: AppErrorCode;
  /** 프론트엔드 i18n 번역 키 (예: "error.uacCancelled") */
  messageKey: string;
  /** i18n 보간 파라미터 (예: { path: "C:\\foo" }) */
  params?: Record<string, string>;
  /** 디버깅/로그용 원본 OS/기술 메시지 */
  detail?: string;
}
```

---

## 2. Tauri IPC Command 계약

### 2.1 파일 탐색기 (`explorer_*`)

| Command | Request DTO | Response DTO | 비고 |
| :--- | :--- | :--- | :--- |
| `explorer_list_dir` | `{ path: string; includeHidden: boolean }` | `DirListing` | 비동기 워커 스레드 실행 (UI 블로킹 금지) |
| `explorer_list_drives` | `void` | `DriveInfo[]` | 드라이브 문자, 볼륨 라벨, 타입, 용량 |
| `explorer_watch_dir` | `{ watchId: string; path: string }` | `void` | 기존 `watchId`가 있으면 즉시 해제 후 재등록 |
| `explorer_unwatch_dir` | `{ watchId: string }` | `void` | 폴더 핸들 즉시 반환 |
| `explorer_copy_items` | `{ sources: string[]; destDir: string; conflictPolicy: ConflictPolicy }` | `BatchOpResult` | `skip \| overwrite \| rename` |
| `explorer_move_items` | `{ sources: string[]; destDir: string; conflictPolicy: ConflictPolicy }` | `BatchOpResult` | 동일 볼륨 즉시 이동, 타 볼륨 복사+삭제 |
| `explorer_rename_item` | `{ from: string; newName: string }` | `{ newPath: string }` | Windows 금지 문자 검증 |
| `explorer_create_dir` | `{ parent: string; name: string }` | `{ createdPath: string }` | |
| `explorer_create_file` | `{ parent: string; name: string }` | `{ createdPath: string }` | 0바이트 파일 생성 |
| `explorer_delete_items` | `{ targets: string[]; permanent: boolean }` | `BatchOpResult` | `permanent=false` 시 Windows 휴지통 |
| `explorer_open_default` | `{ path: string }` | `void` | `ShellExecuteW("open")` |
| `explorer_reveal_in_os` | `{ path: string }` | `void` | `explorer.exe /select,"<path>"` |
| `explorer_clipboard_set` | `{ paths: string[]; effect: 'copy' \| 'cut' }` | `void` | Win32 `CF_HDROP` + `Preferred DropEffect` |
| `explorer_clipboard_get` | `void` | `ClipboardFiles \| null` | 외부 탐색기에서 복사한 파일 읽기 |

#### 핵심 탐색기 DTO

```ts
export type EntryKind = 'directory' | 'file' | 'symlink';

export interface FileEntry {
  name: string;
  path: string;
  extension: string;        // 소문자, 점 제외 (예: "ts", 폴더는 "")
  kind: EntryKind;
  sizeBytes: number;        // 폴더는 0
  modifiedMs: number;       // Unix epoch ms
  isHidden: boolean;
  isReadOnly: boolean;
  isSystem: boolean;
  iconKey: string;          // qt-icon:// 조회 키 (예: "dir", "ext:rs", "exe:<hash>")
}

export interface DirListing {
  path: string;             // 정규화된 절대 경로
  parentPath: string | null;
  entries: FileEntry[];
  readTimeMs: number;
}

export interface DriveInfo {
  rootPath: string;         // 예: "C:\\"
  label: string;
  driveType: 'fixed' | 'removable' | 'network' | 'cdrom' | 'ramdisk' | 'unknown';
  totalBytes: number;
  freeBytes: number;
}

export type ConflictPolicy = 'skip' | 'overwrite' | 'rename';

export interface BatchOpResult {
  succeeded: string[];
  failed: Array<{ path: string; error: AppError }>;
}
```

### 2.2 터미널 & 쉘 (`shell_*`, `terminal_*`)

| Command | Request DTO | Response DTO | 비고 |
| :--- | :--- | :--- | :--- |
| `shell_list_profiles` | `void` | `ShellProfile[]` | 자동 탐지 + 사용자 커스텀 병합 |
| `terminal_spawn` | `TerminalSpawnRequest` + `onEvent: Channel<PtyStreamEvent>` | `{ sessionId: string; pid: number; elevated: boolean }` | Tauri v2 `Channel`로 출력 스트리밍 |
| `terminal_write` | `{ sessionIds: string[]; data: string }` | `void` | 단건 및 Broadcast 다건 전송 통합 |
| `terminal_resize` | `{ sessionId: string; cols: number; rows: number }` | `void` | |
| `terminal_kill` | `{ sessionId: string }` | `void` | 자식 프로세스 트리 안전 종료 |
| `terminal_sync_cd` | `{ sessionId: string; targetWinPath: string; force?: boolean }` | `{ applied: boolean; reason?: 'busy_foreground' \| 'unsupported' }` | 탐색기→터미널 동기화 (OSC 133 idle 확인) |
| `terminal_format_drop_paths` | `{ sessionId: string; winPaths: string[] }` | `{ escapedText: string }` | 쉘 종류별 안전 이스케이프 문자열 반환 |

```ts
export type ShellKind =
  | 'pwsh'
  | 'windows_powershell'
  | 'cmd'
  | 'git_bash'
  | 'wsl'
  | 'custom';

export interface ShellProfile {
  id: string;
  name: string;
  kind: ShellKind;
  executable: string;
  args: string[];
  wslDistro?: string;
  env: Record<string, string>;
  defaultElevated: boolean;
  autoDiscovered: boolean;
}

export interface TerminalSpawnRequest {
  shellProfileId: string;
  cwd: string;
  cols: number;
  rows: number;
  elevated: boolean;
  enableOscSync: boolean;
  extraEnv?: Record<string, string>;
  startupCommand?: string;
  startupCommandWaitForPrompt?: boolean;
}

/** Tauri v2 Channel<PtyStreamEvent> — 고빈도 출력은 전역 emit 금지, 전용 Channel 사용 */
export type PtyStreamEvent =
  | { type: 'output'; dataBase64: string }           // 16ms 배치 코얼레싱된 원시 UTF-8 바이트
  | { type: 'cwdChanged'; winPath: string; source: 'osc99' | 'osc7' | 'fallback' }
  | { type: 'promptState'; state: 'idle' | 'executing' }
  | { type: 'exited'; exitCode: number | null };
```

### 2.3 프리셋 · 외부 프로그램 · 설정 (`preset_*`, `external_app_*`, `settings_*`)

| Command | Request DTO | Response DTO | 비고 |
| :--- | :--- | :--- | :--- |
| `preset_list` | `void` | `PresetSummary[]` | |
| `preset_get` | `{ id: string }` | `Preset` | 스키마 마이그레이션 후 반환 |
| `preset_save` | `{ preset: Preset }` | `void` | `presets/<id>.json` 원자적 저장 |
| `preset_delete` | `{ id: string }` | `void` | |
| `preset_apply_external_apps` | `{ prevPresetId: string \| null; nextPreset: Preset; templateVars: Record<string, string> }` | `ExternalAppApplyReport` | 이전 앱 정책 처리 + 새 앱 실행 |
| `external_app_list_tracked` | `void` | `TrackedProcessDto[]` | 현재 추적 중인 외부 프로그램 상태 |
| `external_app_stop` | `{ pid: number; force: boolean }` | `void` | |
| `settings_load_all` | `void` | `AllConfigBundle` | `settings`, `keybindings`, `fileColors`, `session`, `dataDir`, `isPortable` |
| `settings_save` | `{ settings: AppSettings }` | `void` | 원자적 저장 |
| `keybindings_save` | `{ overrides: KeybindingOverridesFile }` | `void` | |
| `file_colors_save` | `{ config: FileColorConfig }` | `void` | |
| `session_save` | `{ session: SessionState }` | `void` | 디바운스(500ms) 자동 저장 |

### 2.4 전역 백엔드 이벤트 (저빈도 상태 통지)

* `fs:dir-changed` → `{ watchId: string; path: string }` (100ms 디바운스 후 발생)
* `external-app:status-changed` → `{ presetId: string; appId: string; pid: number; running: boolean }`
* `elevated-helper:disconnected` → `{ reason: string; affectedSessionIds: string[] }`

### 2.5 커스텀 아이콘 URI 프로토콜 (`qt-icon://`)

대량 파일 아이콘을 JSON/base64 IPC로 전송하지 않고, Tauri 커스텀 프로토콜로 브라우저 캐시를 활용합니다.

* URL 형식: `qt-icon://localhost/icon?key=<urlEncodedIconKey>&size=16`
* 응답: `Content-Type: image/png`, `Cache-Control: public, max-age=86400`
* 백엔드 `IconCacheAdapter`가 확장자/키별 LRU 캐시(최대 512개)를 메모리에 보관합니다.

---

## 3. Elevated Helper Named Pipe 와이어 프로토콜

본체(`qterminal-infra`)와 상승 헬퍼(`qterminal-elevated-helper.exe`) 간 통신은 로컬 Named Pipe(`\\.\pipe\qterminal-elevated-<csprng-hex>`)를 사용합니다.

* **프레이밍**: `[4바이트 Little-Endian u32 길이][UTF-8 JSON 페이로드]` (단일 프레임 최대 1MB).
* **보안 핸드셰이크**: 본체(Named Pipe 서버)는 연결 수락 직후 `GetNamedPipeClientProcessId` + `OpenProcessToken`으로 클라이언트 프로세스의 동일 사용자 SID, `TokenElevation == true`, 실행 파일 경로(`qterminal-elevated-helper.exe`)를 검증하고, 첫 프레임 `AuthHello { protocolVersion, parentPid }`가 일치하지 않으면 즉시 연결을 종료합니다.

```rust
// crates/qterminal-protocol/src/helper_wire.rs
#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HelperRequest {
    AuthHello { protocol_version: u32, parent_pid: u32 },
    Spawn { request_id: u64, spec: HelperSpawnSpec },
    Write { session_id: u64, data_base64: String },
    Resize { session_id: u64, cols: u16, rows: u16 },
    Kill { session_id: u64 },
    Ping,
    Shutdown,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HelperResponse {
    AuthAck { ok: bool },
    Spawned { request_id: u64, session_id: u64, pid: u32 },
    SpawnFailed { request_id: u64, error: AppError },
    Output { session_id: u64, data_base64: String },
    Exited { session_id: u64, exit_code: Option<i32> },
    Pong,
}
```

---

## 4. 영속 JSON 파일 저장 구조 및 스키마

### 4.1 데이터 디렉토리 해석 규칙 (Portable 지원)

1. 실행 파일(`QTerminal.exe`)과 같은 디렉토리에 `portable` (또는 `portable.flag`) 파일이 존재하면 → `<exe_dir>/data/` 사용 (`isPortable = true`).
2. 존재하지 않으면 → `%APPDATA%\QTerminal\` 사용 (`isPortable = false`).

```text
<DATA_DIR>/
├── settings.json         # 전역 설정 + 커스텀 쉘 프로필
├── keybindings.json      # 사용자 커스텀 단축키 오버라이드
├── file-colors.json      # 파일 확장자/종류별 색상 규칙
├── session.json          # 마지막 종료 시 레이아웃/탭/경로 자동 스냅샷
└── presets/
    ├── <preset-id-1>.json
    └── <preset-id-2>.json
```

* **원자적 쓰기(Atomic Write)**: 모든 JSON 저장은 `<file>.tmp.<pid>`에 기록 + `sync_all()` 후 `rename`으로 교체하여 전원 차단/크래시 시 파일 손상을 방지합니다.
* **마이그레이션 파이프라인**: 모든 파일은 최상위 `schemaVersion: number`를 가집니다. 로드 시 `currentVersion`보다 낮으면 `qterminal-core::schema::migrate()`가 원본을 `.bak.v<N>`으로 백업한 뒤 순수 함수 체인으로 업그레이드합니다.

### 4.2 `settings.json` (`schemaVersion: 2`)

```json
{
  "schemaVersion": 2,
  "locale": "ko",
  "theme": "dark",
  "uiDensity": "compact",
  "font": {
    "uiFamily": "Segoe UI Variable, Malgun Gothic, sans-serif",
    "uiSizePx": 13,
    "terminalFamily": "Cascadia Mono, D2Coding, Consolas, monospace",
    "terminalSizePx": 13,
    "terminalLineHeight": 1.2
  },
  "explorer": {
    "showHiddenFiles": false,
    "defaultSortField": "name",
    "defaultSortOrder": "asc",
    "foldersFirst": true,
    "enableFileColorCoding": true,
    "favorites": [
      { "type": "bookmark", "id": "fav-desktop", "label": "Desktop", "path": "%USERPROFILE%\\Desktop" },
      { "type": "bookmark", "id": "fav-downloads", "label": "Downloads", "path": "%USERPROFILE%\\Downloads" },
      {
        "type": "folder",
        "id": "fld-work",
        "name": "Work",
        "children": []
      }
    ],
    "prioritizePinnedItems": true,
    "pinnedItemsByDir": {}
  },
  "terminal": {
    "defaultShellProfileId": "auto:pwsh",
    "keepAliveOnSwitchDefault": true,
    "scrollbackLines": 5000,
    "enableOscCwdSync": true,
    "confirmBeforeRunUntrustedStartupCmd": true,
    "cursorStyle": "block",
    "cursorBlink": true
  },
  "startup": {
    "restoreLastSession": true,
    "defaultPresetId": null
  },
  "customShellProfiles": []
}
```

### 4.3 `presets/<id>.json` (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "id": "fullstack-dev",
  "name": "풀스택 개발 환경",
  "description": "프론트/백엔드 탐색기 + 빌드 터미널 + VS Code",
  "updatedAtIso": "2026-12-07T12:00:00Z",
  "trustedStartupCommands": true,
  "layout": {
    "type": "split",
    "id": "root",
    "direction": "vertical",
    "ratio": 0.55,
    "first": {
      "type": "split",
      "id": "top",
      "direction": "horizontal",
      "ratio": 0.5,
      "first": { "type": "leaf", "paneId": "pane-1" },
      "second": { "type": "leaf", "paneId": "pane-2" }
    },
    "second": { "type": "leaf", "paneId": "pane-3" }
  },
  "panes": {
    "pane-1": {
      "activeTabId": "tab-1",
      "tabs": [
        {
          "id": "tab-1",
          "activeView": "explorer",
          "path": "C:\\Workspace\\frontend",
          "shellProfileId": "auto:pwsh",
          "elevated": false,
          "syncLocked": false,
          "keepAliveOnSwitch": true,
          "startupCommand": null,
          "startupCommandWaitForPrompt": true
        }
      ]
    },
    "pane-2": {
      "activeTabId": "tab-2",
      "tabs": [
        {
          "id": "tab-2",
          "activeView": "explorer",
          "path": "C:\\Workspace\\backend",
          "shellProfileId": "auto:pwsh",
          "elevated": false,
          "syncLocked": false,
          "keepAliveOnSwitch": true,
          "startupCommand": null,
          "startupCommandWaitForPrompt": true
        }
      ]
    },
    "pane-3": {
      "activeTabId": "tab-3",
      "tabs": [
        {
          "id": "tab-3",
          "activeView": "terminal",
          "path": "C:\\Workspace\\frontend",
          "shellProfileId": "auto:pwsh",
          "elevated": false,
          "syncLocked": false,
          "keepAliveOnSwitch": true,
          "startupCommand": "pnpm dev",
          "startupCommandWaitForPrompt": true
        }
      ]
    }
  },
  "externalApps": [
    {
      "id": "app-vscode",
      "name": "VS Code",
      "executable": "C:\\Users\\user\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
      "args": ["${pane-1.path}"],
      "cwd": "${pane-1.path}",
      "duplicatePolicy": "skip_if_running",
      "onPresetSwitch": "keep",
      "enabled": true
    }
  ]
}
```

* **템플릿 변수 치환**: `externalApps[].args` 및 `cwd`는 `${<paneId>.path}`와 Windows 환경변수(`%USERPROFILE%` 등)를 프리셋 적용 시 동적으로 치환합니다.

### 4.4 `file-colors.json` (`schemaVersion: 1`)

규칙은 배열 위에서 아래로 평가하며 첫 일치 규칙을 적용합니다.

```json
{
  "schemaVersion": 1,
  "rules": [
    { "id": "dir", "label": "폴더", "entryKind": "directory", "extensions": [], "color": "#61AFEF", "bold": true, "enabled": true },
    { "id": "exec", "label": "실행/스크립트", "entryKind": "file", "extensions": ["exe", "msi", "bat", "cmd", "ps1", "sh"], "color": "#98C379", "bold": false, "enabled": true },
    { "id": "archive", "label": "압축 파일", "entryKind": "file", "extensions": ["zip", "7z", "rar", "tar", "gz", "xz"], "color": "#E06C75", "bold": false, "enabled": true },
    { "id": "code", "label": "소스 코드", "entryKind": "file", "extensions": ["ts", "tsx", "js", "jsx", "rs", "py", "go", "c", "cpp", "h", "cs", "java"], "color": "#E5C07B", "bold": false, "enabled": true },
    { "id": "config", "label": "설정/데이터", "entryKind": "file", "extensions": ["json", "toml", "yaml", "yml", "xml", "ini", "env"], "color": "#C678DD", "bold": false, "enabled": true },
    { "id": "media", "label": "이미지/미디어", "entryKind": "file", "extensions": ["png", "jpg", "jpeg", "gif", "webp", "svg", "mp4", "mp3", "wav"], "color": "#56B6C2", "bold": false, "enabled": true },
    { "id": "doc", "label": "문서", "entryKind": "file", "extensions": ["md", "txt", "pdf", "docx", "xlsx"], "color": "#ABB2BF", "bold": false, "enabled": true }
  ]
}
```

### 4.5 `keybindings.json` (`schemaVersion: 1`)

기본 단축키에서 사용자가 변경한 항목만 차분(Override)으로 저장합니다.

```json
{
  "schemaVersion": 1,
  "overrides": {
    "pane.toggleMode": "Control+Backquote"
  }
}
```

### 4.6 `session.json` (`schemaVersion: 2`)

창 상태 및 모든 워크스페이스 세션 탭(`workspaces[]`) 스냅샷을 500ms 디바운스로 자동 저장합니다 (`settings.startup.restoreLastSession == true`일 때 복원, v1 단일 세션은 자동 마이그레이션).

```json
{
  "schemaVersion": 2,
  "activeWorkspaceId": "ws-1",
  "workspaces": [
    {
      "id": "ws-1",
      "name": "세션 1",
      "activePresetId": "fullstack-dev",
      "activePaneId": "pane-1",
      "zoomedPaneId": null,
      "layout": { "type": "leaf", "paneId": "pane-1" },
      "panes": {}
    }
  ],
  "window": { "width": 1440, "height": 900, "x": 120, "y": 80, "maximized": false }
}
```
