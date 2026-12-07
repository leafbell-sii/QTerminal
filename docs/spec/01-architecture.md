# 01. 모듈러 아키텍처 및 리팩터링 경계

> **핵심 목표**: 특정 기능이나 외부 라이브러리를 교체·확장할 때 변경 반경(Blast Radius)을 단일 크레이트 또는 단일 피처 디렉토리로 국한하고, 계층 위반을 문서가 아닌 **컴파일러와 린터로 강제**합니다.

---

## 1. 전체 시스템 토폴로지

```mermaid
flowchart TB
  subgraph FE["Frontend (React + TypeScript + xterm.js)"]
    UI["src/features/* (UI 슬라이스)"]
    CMD["src/app/commandBus (Command Registry)"]
    STORE["src/stores/* (Zustand Bounded Stores)"]
    DOM["src/domain/* (순수 TS 도메인 로직)"]
    PORT_FE["src/contracts/ (ts-rs 생성 DTO + BackendApi Port)"]
    ADAPT_FE["src/adapters/tauri/ (Tauri IPC/Channel 어댑터)"]
  end

  subgraph BE["Rust Cargo Workspace"]
    TAURI["src-tauri (Composition Root / 얇은 IPC 파사드)"]
    CORE["qterminal-core (순수 도메인 + Ports/Traits)"]
    INFRA["qterminal-infra (Win32 / ConPTY / FS / Pipe 어댑터)"]
    PROTO["qterminal-protocol (공유 DTO / Wire Frame / AppError)"]
    HELPER["qterminal-elevated-helper (독립 UAC 상승 ConPTY 프로세스)"]
  end

  UI --> CMD
  UI --> STORE
  CMD --> STORE
  CMD --> PORT_FE
  STORE --> DOM
  STORE --> PORT_FE
  ADAPT_FE -.implements.-> PORT_FE

  ADAPT_FE <-->|"Tauri Invoke / Channel / qt-icon://"| TAURI
  TAURI --> CORE
  TAURI --> INFRA
  INFRA -.implements.-> CORE
  CORE --> PROTO
  INFRA --> PROTO
  TAURI --> PROTO
  INFRA <-->|"ACL 보호 Named Pipe (길이접두 JSON)"| HELPER
  HELPER --> PROTO
```

---

## 2. 백엔드 아키텍처 (Rust Cargo Workspace — Hexagonal)

백엔드는 루트 `Cargo.toml` 기반 **5개 크레이트 워크스페이스**로 구성합니다. 의존성 방향은 단방향 비순환(DAG)이며 Cargo 자체가 역참조를 컴파일 에러로 차단합니다.

### 2.1 크레이트별 책임 및 허용 의존성

| 크레이트 | 책임 | 허용 내부 의존성 | 금지 의존성 (컴파일 차단) |
| :--- | :--- | :--- | :--- |
| **`qterminal-protocol`** | IPC DTO, Tauri Channel 이벤트, Named Pipe 와이어 프레임, `AppError`, `#[derive(TS)]` 타입 내보내기 | 없음 | `tauri`, `windows`, `portable-pty`, `notify`, 비즈니스 로직 |
| **`qterminal-core`** | 순수 도메인 서비스, Port Trait 정의, OSC 파서, 쉘 경로 이스케이프, WSL 경로 변환, 확장자 색상 매처, 프리셋 템플릿 치환, 스키마 마이그레이션 | `qterminal-protocol` | `tauri`, `windows`, `portable-pty`, `notify`, 파일 I/O 직접 호출 |
| **`qterminal-infra`** | `qterminal-core` Port의 Windows 실제 구현체 (`FsAdapter`, `WinClipboardAdapter`, `TrashAdapter`, `WatcherAdapter`, `IconCacheAdapter`, `LocalConPtyTransport`, `ElevatedPipeTransport`, `ShellDiscoveryAdapter`, `ProcessManagerAdapter`, `JsonStorageAdapter`) | `qterminal-core`, `qterminal-protocol` | `tauri` |
| **`qterminal-elevated-helper`** | UAC 상승 권한으로 실행되는 초경량 독립 바이너리. Named Pipe 서버 + ACL 검증 + ConPTY 생성 + 부모 PID 워치독 | `qterminal-protocol` | `tauri`, `qterminal-core`, UI 관련 일체 |
| **`src-tauri`** | Composition Root(의존성 주입 조립), 얇은 `#[tauri::command]` 래퍼, `Channel` 스트림 연결, `qt-icon://` 커스텀 프로토콜, 창/트레이 초기화 | `qterminal-core`, `qterminal-infra`, `qterminal-protocol` | 도메인 분기/알고리즘 직접 작성 금지 (핸들러당 최대 25줄 권장) |

### 2.2 백엔드 핵심 Port (Trait) 명세

모든 외부 세계(OS, 파일시스템, PTY, 프로세스, 저장소)는 `qterminal-core/src/ports/`에 정의된 Trait을 통해서만 접근합니다. 이를 통해 단위 테스트에서 Mock 주입과 추후 구현체 교체가 자유롭습니다.

```rust
// crates/qterminal-core/src/ports/mod.rs (개념적 인터페이스 계약)

pub trait FileSystemPort: Send + Sync {
    fn list_dir(&self, path: &Path, include_hidden: bool) -> AppResult<Vec<FileEntry>>;
    fn copy_items(&self, sources: &[PathBuf], dest_dir: &Path, policy: ConflictPolicy) -> AppResult<BatchOpResult>;
    fn move_items(&self, sources: &[PathBuf], dest_dir: &Path, policy: ConflictPolicy) -> AppResult<BatchOpResult>;
    fn rename_item(&self, from: &Path, new_name: &str) -> AppResult<PathBuf>;
    fn create_dir(&self, parent: &Path, name: &str) -> AppResult<PathBuf>;
    fn create_file(&self, parent: &Path, name: &str) -> AppResult<PathBuf>;
    fn delete_items(&self, targets: &[PathBuf], permanent: bool) -> AppResult<BatchOpResult>;
    fn open_default(&self, path: &Path) -> AppResult<()>;
    fn reveal_in_explorer(&self, path: &Path) -> AppResult<()>;
    fn list_drives(&self) -> AppResult<Vec<DriveInfo>>;
}

pub trait ClipboardPort: Send + Sync {
    fn set_files(&self, paths: &[PathBuf], effect: ClipboardFileEffect) -> AppResult<()>;
    fn get_files(&self) -> AppResult<Option<ClipboardFiles>>;
}

pub trait WatcherPort: Send + Sync {
    fn watch(&self, watch_id: WatchId, path: &Path, on_event: Box<dyn Fn(FsWatchEvent) + Send + Sync>) -> AppResult<()>;
    fn unwatch(&self, watch_id: WatchId) -> AppResult<()>;
}

pub trait IconPort: Send + Sync {
    fn get_icon_png(&self, key: &IconLookupKey) -> AppResult<Vec<u8>>;
}

/// 일반 ConPTY와 UAC Elevated Named Pipe가 완전히 동일한 Trait을 구현
pub trait PtyTransport: Send + Sync {
    fn spawn(&self, spec: PtySpawnSpec, on_output: Box<dyn Fn(PtyRawChunk) + Send + Sync>) -> AppResult<PtyHandleId>;
    fn write(&self, handle: PtyHandleId, data: &[u8]) -> AppResult<()>;
    fn resize(&self, handle: PtyHandleId, cols: u16, rows: u16) -> AppResult<()>;
    fn kill(&self, handle: PtyHandleId) -> AppResult<()>;
    fn query_cwd_fallback(&self, handle: PtyHandleId) -> Option<PathBuf>; // CMD 폴백용
}

/// 신규 쉘 추가 시 기존 PTY 로직 수정 없이 구현체만 등록
pub trait ShellProvider: Send + Sync {
    fn kind(&self) -> ShellKind;
    fn discover(&self) -> Vec<ShellProfile>;
    fn build_spawn_command(&self, profile: &ShellProfile, cwd: &Path, enable_osc_sync: bool) -> AppResult<ShellCommandSpec>;
    fn format_cd_command(&self, target_win_path: &Path) -> String;
    fn escape_path_for_input(&self, target_win_path: &Path) -> String;
}

pub trait ExternalProcessPort: Send + Sync {
    fn launch(&self, spec: &ExternalAppSpec, resolved_cwd: Option<&Path>) -> AppResult<TrackedProcess>;
    fn is_running(&self, pid: u32) -> bool;
    fn find_running_by_executable(&self, exe_path: &Path) -> Vec<u32>;
    fn close_graceful(&self, pid: u32, timeout_ms: u64) -> AppResult<bool>;
    fn terminate(&self, pid: u32) -> AppResult<()>;
}

pub trait StoragePort: Send + Sync {
    fn resolve_data_dir(&self) -> PathBuf; // portable 플래그 vs %APPDATA%\QTerminal
    fn read_text(&self, rel_path: &str) -> AppResult<Option<String>>;
    fn write_text_atomic(&self, rel_path: &str, content: &str) -> AppResult<()>; // .tmp 작성 후 atomic rename
    fn list_files(&self, rel_dir: &str) -> AppResult<Vec<String>>;
    fn remove_file(&self, rel_path: &str) -> AppResult<()>;
}
```

> **리팩터링 이점**:
> * `LocalConPtyTransport`와 `ElevatedPipeTransport`가 같은 `PtyTransport`를 구현하므로 `TerminalManager`는 일반 쉘과 관리자 쉘을 분기 없이 동일하게 관리합니다.
> * 추후 `portable-pty` 대신 직접 Win32 `CreatePseudoConsole`로 교체하거나, `Nushell`/`Fish` 쉘을 추가할 때 `qterminal-core`의 기존 코드를 건드리지 않습니다.

---

## 3. 프론트엔드 아키텍처 (Feature-Sliced + Hexagonal)

```text
src/
├── contracts/
│   ├── generated/            # [자동생성] ts-rs가 Rust에서 내보낸 DTO/Error 타입 (수동 편집 금지)
│   └── backendApi.ts         # BackendApi Port 인터페이스 (Tauri 호출 추상화)
├── adapters/
│   └── tauri/                # [@tauri-apps/* 임포트 유일 허용 구역]
│       ├── tauriBackend.ts   # BackendApi 실제 구현
│       ├── ptyChannel.ts     # Tauri Channel<PtyOutputEvent> 바인딩
│       └── iconUrl.ts        # qt-icon:// URL 빌더
├── domain/                   # [순수 TypeScript: React/Zustand/DOM/Tauri 임포트 금지]
│   ├── layout/               # 이진 분할 트리 연산, 템플릿 생성, 방향 이웃 탐색
│   ├── shortcuts/            # ScanCode 정규화, 컨텍스트 매칭, 충돌 탐지기
│   ├── commands/             # CommandId 열거형, 페이로드 타입 맵
│   ├── explorer/             # 정렬/필터/경로 분해/확장자 색상 규칙 매칭
│   └── terminal/             # 브로드캐스트 타깃 계산, 프롬프트 상태 머신
├── stores/                   # Zustand Bounded Context 슬라이스 (상호 순환 참조 금지)
│   ├── layoutStore.ts        # 레이아웃 트리, 활성 패널/탭, Zoom 상태
│   ├── explorerStore.ts      # 탭별 탐색기 목록/선택/정렬/필터/히스토리
│   ├── terminalStore.ts      # 세션 메타데이터, 실행 상태, Broadcast 모드, Sync 잠금
│   ├── presetStore.ts        # 프리셋 목록, 활성 프리셋, 실행 중 외부 프로세스 상태
│   ├── settingsStore.ts      # 설정, 단축키 오버라이드, 확장자 색상 규칙
│   └── uiStore.ts            # 모달, 커맨드 팔레트, 토스트, 드래그앤드롭 오버레이
├── app/                      # Composition Root & Cross-Cutting Wiring
│   ├── App.tsx
│   ├── commandRegistry.ts    # CommandId -> 실제 핸들러 바인딩
│   ├── keybindingRouter.ts   # 전역 keydown 캡처 -> ScanCode -> CommandId 디스패치
│   └── eventBridge.ts        # 백엔드 Tauri 이벤트(FS 감시, CWD 변경, 세션 종료) -> Store 반영
├── features/                 # 수직 UI 슬라이스 (반드시 index.ts로만 외부 노출)
│   ├── layout/               # SplitTreeRenderer, PaneContainer, PaneHeader, PaneTabBar, Splitter
│   ├── explorer/             # FileTable(가상스크롤), AddressBar, DriveBar, ExplorerContextMenu
│   ├── terminal/             # TerminalHost(xterm.js + WebGL 풀 관리), ShellDropdown, BroadcastBanner
│   ├── presets/              # PresetManagerModal, ExternalAppEditor
│   ├── command-palette/      # CommandPalette (Ctrl+Shift+P)
│   └── settings/             # SettingsModal, KeybindingEditor, FileColorEditor
└── shared/                   # 도메인 무관 공용 모듈
    ├── ui/                   # Button, Dropdown, Input, Modal, Toast, Tooltip
    ├── i18n/                 # ko.json, en.json, 타입 안전 t() 훅
    ├── styles/               # tokens.css (다크/라이트 CSS 변수), reset.css
    └── utils/                # debounce, path helpers
```

### 3.1 프론트엔드 계층 의존성 규칙 (ESLint로 자동 강제)

1. **`@tauri-apps/*` 격리**: 오직 `src/adapters/tauri/*`만 `@tauri-apps/*`를 임포트할 수 있습니다. UI나 스토어는 `BackendApi` 인터페이스만 참조하므로 Vitest에서 백엔드 없이 전체 UI/스토어 테스트가 가능합니다.
2. **`src/domain/*` 순수성**: `react`, `zustand`, `src/stores`, `src/features`, `src/adapters` 임포트 전면 금지.
3. **피처 간 직접 참조 금지**: `src/features/explorer/*`는 `src/features/terminal/*`를 직접 임포트할 수 없습니다. 피처 간 상호작용(예: 탐색기 버튼 클릭으로 터미널 전환, 드래그앤드롭 경로 삽입)은 반드시 **`CommandBus` (`dispatchCommand`)** 또는 **`stores/`** 를 경유합니다.
4. **Public Barrel 강제**: 외부에서 `src/features/<name>/...`의 내부 경로에 접근하는 것을 금지하고 `src/features/<name>/index.ts`만 허용합니다.
5. **계약 파일 수정 금지**: `src/contracts/generated/*`는 CI/테스트 스크립트로 자동 생성되며 수동 수정을 금지합니다.

---

## 4. 핵심 디커플링 패턴

### 4.1 Typed Command Registry (UI · 단축키 · 팔레트 통합)

버튼 클릭, 컨텍스트 메뉴, 커맨드 팔레트(`Ctrl+Shift+P`), 단축키 엔진이 **모두 동일한 `CommandId`** 를 디스패치합니다.

```ts
// src/domain/commands/commandIds.ts
export interface CommandPayloadMap {
  'pane.toggleMode': { paneId?: PaneId };
  'pane.focusIndex': { index: 1 | 2 | 3 | 4 };
  'pane.focusDirection': { direction: 'up' | 'down' | 'left' | 'right' };
  'pane.toggleZoom': { paneId?: PaneId };
  'tab.new': { paneId?: PaneId; initialView?: PaneViewMode };
  'tab.close': { paneId?: PaneId; tabId?: TabId };
  'tab.cycle': { paneId?: PaneId; direction: 'next' | 'prev' };
  'sync.toggleLock': { paneId?: PaneId };
  'terminal.toggleBroadcast': void;
  'terminal.openShellMenu': { paneId?: PaneId };
  'terminal.copy': { paneId?: PaneId };
  'terminal.paste': { paneId?: PaneId };
  'terminal.insertPaths': { paneId: PaneId; paths: string[] };
  'preset.openPalette': void;
  'preset.apply': { presetId: string };
  'layout.applyTemplate': { template: LayoutTemplateId };
  'explorer.navigate': { paneId: PaneId; tabId?: TabId; path: string };
  // ... 탐색기/설정 커맨드 확장
}
```

* **리팩터링 효과**: 단축키 변경, 버튼 위치 이동, 새 커맨드 팔레트 항목 추가 시 비즈니스 로직을 단 한 줄도 수정할 필요가 없습니다.

### 4.2 이진 분할 트리 레이아웃 모델 (`LayoutNode`)

4분할을 고정 배열 `[pane0, pane1, pane2, pane3]`으로 하드코딩하지 않고, 재귀적 이진 트리로 표현합니다.

```ts
export type LayoutNode =
  | { type: 'leaf'; paneId: PaneId }
  | {
      type: 'split';
      id: string;
      direction: 'horizontal' | 'vertical'; // horizontal: 좌/우 분할, vertical: 상/하 분할
      ratio: number; // 0.15 ~ 0.85
      first: LayoutNode;
      second: LayoutNode;
    };
```

* **기본 Q-Dir 4분할**: `vertical(0.5, horizontal(0.5, P1, P2), horizontal(0.5, P3, P4))`
* **비대칭 3분할 (상단 탐색기 2 + 하단 와이드 터미널 1)**: `vertical(0.6, horizontal(0.5, P1, P2), P3)`
* **2분할 (좌/우)**: `horizontal(0.5, P1, P2)`
* **단일 패널 Zoom**: 원본 `LayoutNode` 트리와 모든 `ratio`를 그대로 보존한 채 `zoomedPaneId: PaneId | null` 플래그만 토글합니다.

### 4.3 `xterm.js` 인스턴스 수명과 React 렌더링 분리 (`TerminalRegistry`)

React 리렌더링(레이아웃 분할 변경, Zoom 전환, 탭 전환, 탐색기 모드 전환) 시 `<TerminalHost />`가 언마운트되어 PTY 화면 버퍼가 날아가는 사고를 막기 위해, **`Terminal` 인스턴스와 DOM 컨테이너는 React 컴포넌트 트리와 분리된 `TerminalInstancePool`이 소유**합니다.

* 패널이 `explorer` 모드로 전환되거나 Zoom으로 가려져도(세션 유지 정책 ON), `TerminalInstancePool`은 DOM 노드를 숨김 영역으로 detaching할 뿐 `xterm.js` 인스턴스와 스크롤백 버퍼를 파괴하지 않습니다.
* 다시 `terminal` 모드로 전환하면 50ms 이내에 기존 DOM 노드를 패널 컨테이너에 재부착(`appendChild`)하고 `fitAddon.fit()`만 호출합니다.
* **WebGL 컨텍스트 고갈 방지**: Chromium(WebView2)은 동시 활성 WebGL 컨텍스트 수에 상한(~8~16개)이 있습니다. 따라서 **화면에 가시적인 터미널 패널에만 WebGL 렌더러를 부착**하고, 백그라운드(숨김/비활성 탭) 터미널은 WebGL 애드온을 해제(`dispose`)하여 경량 DOM/메모리 버퍼 상태로 유지합니다.

---

## 5. 리팩터링 변경 반경 가이드 (Impact Map)

향후 요구사항 변경 시 수정해야 할 정확한 위치입니다.

| 변경 시나리오 | 수정 대상 (유일한 변경 지점) | 영향받지 않는 영역 |
| :--- | :--- | :--- |
| 새 쉘 추가 (예: Nushell, MSYS2) | `qterminal-infra/src/shells/`에 `ShellProvider` 구현 + 등록 | `TerminalManager`, 프론트엔드 전체, IPC |
| PTY 백엔드 교체 (`portable-pty` → 직접 Win32 ConPTY) | `qterminal-infra/src/pty/local_conpty.rs` | `qterminal-core`, `src-tauri`, 프론트엔드 전체 |
| IPC DTO 필드 추가/이름 변경 | `qterminal-protocol` 수정 → `ts-rs` 재생성 → TS 컴파일 에러 지점 수정 | 런타임 직렬화 불일치 0건 |
| 설정/프리셋 JSON 스키마 v1 → v2 변경 | `qterminal-core/src/schema/migrations.rs`에 순수 함수 1개 추가 | 기존 사용자 설정 무손실 자동 마이그레이션 |
| 새 레이아웃 템플릿 추가 (예: 6분할) | `src/domain/layout/templates.ts`에 트리 생성 함수 1개 추가 | `SplitTreeRenderer`, Zoom, 방향 포커스 알고리즘 |
| 상태 관리 라이브러리 교체 (예: Zustand → Jotai) | `src/stores/*` | `src/domain/*`, `src/adapters/*`, 백엔드 전체 |
| UI 디자인 테마 추가 (예: High Contrast) | `src/shared/styles/tokens.css`에 CSS 변수 세트 추가 | 컴포넌트 JSX, 도메인 로직 전체 |
