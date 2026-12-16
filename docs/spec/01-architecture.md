# 01. 모듈러 아키텍처 및 리팩터링 경계

> **핵심 목표**: UI(Slint), 터미널 렌더링(`qterminal-term-ui`), 순수 도메인(`qterminal-core`), Windows OS 어댑터(`qterminal-infra`)의 경계를 Cargo 워크스페이스 컴파일 타임으로 강제하여 변경 반경(Blast Radius)을 단일 크레이트로 국한합니다.

---

## 1. 전체 시스템 토폴로지 (Pure Rust 7-Crate DAG)

```mermaid
flowchart TB
  subgraph UI["Native UI Layer"]
    APP["qterminal-app (Slint .slint + ViewModels + winit_bridge + icon_bridge + i18n)"]
    TERMUI["qterminal-term-ui (alacritty_terminal VT + cosmic-text Dirty-Row 래스터라이저 + 입력 인코더)"]
  end

  subgraph CORE_LAYER["Pure Domain Layer (UI/OS 완전 독립)"]
    CORE["qterminal-core (백엔드 서비스 + layout/workspace/shortcuts/commands/explorer_ui/session_tree)"]
    PROTO["qterminal-protocol (공유 DTO / Wire Frame / AppError)"]
  end

  subgraph INFRA_LAYER["Windows OS & Sidecar Layer"]
    INFRA["qterminal-infra (Win32 / ConPTY / FS / Clipboard / OLE DnD / Icon / Git / Pipe)"]
    HELPER["qterminal-elevated-helper (독립 UAC ConPTY)"]
    DAEMON["qterminal-pty-daemon (영속 PTY + wt.exe attach)"]
  end

  APP --> TERMUI
  APP --> CORE
  APP --> INFRA
  APP --> PROTO
  TERMUI --> PROTO
  CORE --> PROTO
  INFRA -.implements.-> CORE
  INFRA --> PROTO
  INFRA <-->|"ACL Named Pipe"| HELPER
  INFRA <-->|"Named Pipe v3"| DAEMON
  HELPER --> PROTO
  DAEMON --> PROTO
```

---

## 2. 크레이트별 책임 및 컴파일 타임 의존성 규칙

| 크레이트 | 책임 | 허용 내부 의존성 | 금지 의존성 (컴파일/테스트 차단) |
| :--- | :--- | :--- | :--- |
| **`qterminal-protocol`** | 공유 DTO, Named Pipe Wire Frame, `AppError`, JSON 스키마 버전 상수 | 없음 | `slint`, `winit`, `windows`, 비즈니스 로직 |
| **`qterminal-core`** | 순수 도메인 서비스, Port Trait, OSC/타이틀/경로 이스케이프/WSL/색상/정렬/마이그레이션, **앱 도메인**(분할 트리·Flat-Slot 계산·워크스페이스·ScanCode 단축키·CommandId·즐겨찾기 트리·마크다운 블록 파서·세션 트리·프리셋 스냅샷) | `qterminal-protocol` | `slint`, `winit`, `windows`, `portable-pty`, `notify`, `trash`, `alacritty_terminal`, `cosmic-text` |
| **`qterminal-infra`** | `qterminal-core` Port의 Windows 실제 구현체 (`FsAdapter`, `WinClipboardAdapter`, `WatcherAdapter`, `IconCacheAdapter`, `WinThumbnailAdapter`, `WinOleDragAdapter`, `GitCliAdapter`, `LocalConPtyTransport`, `DaemonPipeTransport`, `ElevatedPipeTransport`, `ShellDiscoveryAdapter`, `ShellInitAdapter`, `ProcessManagerAdapter`, `JsonStorageAdapter`, `WinNotificationAdapter`, `WinPowerManagementAdapter`) | `qterminal-core`, `qterminal-protocol` | `slint`, `winit` |
| **`qterminal-term-ui`** | 헤드리스 `alacritty_terminal::Term` 래퍼, `TerminalRenderer` Trait + `cosmic-text` Dirty-Row RGBA 래스터라이저(추후 `wgpu` 교체 가능), VT 키/마우스/선택/IME Preedit 인코더 | `qterminal-protocol` | `slint`, `winit`, `windows` |
| **`qterminal-elevated-helper`** | UAC 상승 권한 독립 ConPTY 호스트 (Named Pipe 서버 + ACL/PID/SID 검증 + 부모 워치독) | `qterminal-protocol` | UI·코어 일체 |
| **`qterminal-pty-daemon`** | 영속 PTY 세션 데몬 (Named Pipe v3 + 256KB 스크롤백 + `--attach-console` `wt.exe` 브릿지) | `qterminal-protocol` | UI·코어 일체 |
| **`qterminal-app`** (`qterminal.exe`) | Composition Root(`AppState` DI), Slint `.slint` UI, 얇은 ViewModel/Controller, `platform/winit_bridge.rs`, `icon_bridge.rs`, `i18n` | `qterminal-core`, `qterminal-infra`, `qterminal-term-ui`, `qterminal-protocol` | 도메인 알고리즘 직접 구현 금지 |

---

## 3. UI 아키텍처 패턴 (`qterminal-app`)

### 3.1 단방향 데이터 흐름 & 스레드 모델
* **UI 스레드 (Slint Event Loop)**: `.slint` 프로퍼티 바인딩, `Rc<VecModel<T>>` 갱신, `winit` 입력 이벤트 수신.
* **백그라운드 워커 스레드**: PTY 출력 수신, 파일 감시(`notify`), 비동기 디렉토리/Git/아이콘/썸네일 로딩, 외부 앱 감시.
* **스레드 브릿지**: 워커에서 UI 갱신은 반드시 `slint::invoke_from_event_loop` + `Weak<MainWindow>`를 통해 전달합니다. UI 스레드에서 블로킹 I/O 금지.

### 3.2 Flat-Slot 분할 트리 패턴 (Slint 비재귀 제약 해결)
* `qterminal-core::layout::tree`는 이진 분할 트리(`LayoutNode::Leaf | Split`)를 진실 원천으로 유지합니다.
* 컨테이너 크기 `(W, H)` 변경 또는 트리 변경 시 `qterminal-core::layout::geometry::compute_layout_rects`가 평탄화된 `Vec<PaneRect>`와 `Vec<SplitterRect>`를 계산합니다.
* Slint는 `for pane in panes` / `for splitter in splitters`로 절대 좌표 `(x, y, width, height)`를 렌더링합니다.
* 각 `PaneSlot`은 고유 `pane_id`를 유지하므로 Zoom/분할/닫기 시 `TerminalPool`의 VT 상태가 파괴되지 않습니다.

### 3.3 `winit` 탈출구 단일 격리 (`platform/winit_bridge.rs`)
* `slint`의 `unstable-winit-030` 피처는 `qterminal-app/src/platform/winit_bridge.rs` **단일 모듈**에만 격리합니다.
* 담당 책임 4가지:
  1. `WindowEvent::KeyboardInput` → `PhysicalKey::Code` ScanCode 단축키 라우팅
  2. `WindowEvent::Ime(Enabled | Preedit | Commit | Disabled)` → 한글 조합 상태 추적 및 터미널 IME 전달 + `set_ime_cursor_area`
  3. `WindowEvent::HoveredFile` / `DroppedFile` / `HoveredFileCancelled` → 프레임 단위 코얼레싱 후 타겟 패널 라우팅
  4. 프레임리스 창 드래그(`drag_window`) / 리사이즈(`drag_resize_window`) 및 `WindowStateTracker`

### 3.4 액션 중심 디커플링 (`CommandRegistry`)
* 모든 버튼·컨텍스트 메뉴·단축키·커맨드 팔레트는 `qterminal_core::commands::CommandId`로 중앙 디스패치합니다.

---

## 4. 리팩터링 가드레일
1. `qterminal-core/tests/architecture_boundaries.rs`가 `qterminal-core/Cargo.toml`의 금지 의존성을 자동 검증합니다.
2. 단일 `.rs` / `.slint` 파일은 **350줄 이하** 및 단일 책임을 원칙으로 하며 초과 시 서브모듈로 분리합니다.
3. 모든 비-UI 도메인 로직과 터미널 VT/인코딩 로직은 `cargo test`로 먼저 검증한 뒤 Slint UI에 연결합니다.
