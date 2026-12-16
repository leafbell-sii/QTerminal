# 04. UI · 레이아웃 · 프리셋 · 단축키 · i18n 명세

---

## 1. 레이아웃 & 워크스페이스 모델

* **멀티 워크스페이스**: 1행 통합 프레임리스 타이틀바(`AppTitleBar`, 34px)에 워크스페이스 탭 바(`WorkspaceTabBar`) 통합. 생성/닫기(실행 중 터미널 확인 모달)/이름변경/순서변경/`Alt+1~9` 전환.
* **재귀 이진 분할 트리 → Flat-Slot 렌더링**:
  * `qterminal-core::layout::tree`가 `LayoutNode::Leaf | Split`과 3종 템플릿(4분할, 좌1우2 비대칭 3분할, 2분할) 및 동적 분할/닫기/Zoom을 관리합니다.
  * `qterminal-core::layout::geometry::compute_layout_rects`가 절대 좌표 `PaneSlot`과 `SplitterSlot` 목록을 산출하여 Slint에 전달합니다.
* **패널 구조**:
  * `PaneKind::Normal` (탐색기 ↔ 터미널 전환, 각 탭 독립 경로/세션 유지) 또는 `PaneKind::SessionList` (워크스페이스 전체 터미널 트리·상태·`↗ WT`·종료·포커스).
  * 패널 탭 바(`26px`, `tab.rename` 수동 이름변경) + 패널 헤더(`30px`, 모드 전환·동기화 잠금·쉘 메뉴·즉시 종료 `■`·`↗ WT`·절전 방지·우클릭 `PaneContextMenu`).

---

## 2. 디자인 토큰 & `.slint` 모듈 분할 (`qterminal-app/ui/`)

모든 색상은 `ui/tokens.slint`의 글로벌 `Theme` 싱글톤(Dark 기본 / Light 전환)을 참조하며 하드코딩 헥스 금지. (정확한 색상/치수 표는 [tauri-v0.2.1-parity-catalog.md](../migration/tauri-v0.2.1-parity-catalog.md) §3 준수)

* **치수 (Compact 기본)**: 타이틀바 `34px`, 브로드캐스트 배너 `26px`, 탭바 `26px`, 헤더 `30px`, 파일 행 `24px` (Comfortable `28px`), 상태바 `22px`, 분할선 시각 `1px`/히트 `5px`.
* **서체**: UI `'Segoe UI Variable'` / `'Malgun Gothic'` (`13px`), Mono `'Cascadia Mono'` / `'D2Coding'` (`13px`, 줄높이 `1.2`).
* **`.slint` 모듈 맵 (각 파일 ≤350줄)**:
  * `ui/tokens.slint`, `ui/main.slint`, `ui/titlebar.slint`, `ui/split_workspace.slint`
  * `ui/pane/{pane_container,pane_tab_bar,pane_header,pane_context_menu}.slint`
  * `ui/explorer/{explorer_pane,address_bar,file_table,file_grid,explorer_filter_bar,context_menu,explorer_modals,favorites_popover,drive_dropdown,inline_file_viewer}.slint`
  * `ui/terminal/{terminal_pane,shell_menu_popover,background_terminals_modal}.slint`
  * `ui/sessions/session_list_pane.slint`
  * `ui/presets/{command_palette_modal,preset_editor_modal,untrusted_startup_modal}.slint`
  * `ui/settings/{settings_modal,general_tab,shell_profiles_tab,shortcuts_tab,file_colors_tab,favorites_tab,about_tab}.slint` *(Royalty-Free `AboutSlint` 필수)*

---

## 3. 프리셋 & 외부 프로그램 생명주기
* `qterminal-core::preset` & `PresetService`: 현재 워크스페이스의 분할 트리·탭·경로·쉘·시작 명령과 외부 앱(`ExternalAppConfig`: 실행 경로, 인자, 작업 폴더 템플릿 변수, 중복 실행 정책, 프리셋 전환 시 종료 정책 `Keep`/`GracefulClose`/`ForceKill`)을 JSON으로 저장·복원합니다.
* 신뢰되지 않은 시작 명령이 포함된 프리셋 실행 시 `UntrustedStartupModal` 확인 절차를 거칩니다.

---

## 4. 하드웨어 ScanCode 단축키 & 한글 IME 보호

* **매칭 기준**: `winit::keyboard::KeyCode` (`PhysicalKey::Code`) 기반 매칭으로 한/영 IME 상태와 무관하게 동일하게 동작합니다.
* **컨텍스트 우선순위**: `Modal > Global > Terminal | Explorer | Input`
* **IME 보호 규칙**:
  * `is_composing == true` (한글 조합 중)일 때 Modifier 없는 단축키·탐색기 필터 가로채기 금지.
  * 한/영(`Lang1`/`KanaMode`), 한자(`Lang2`) 키는 절대 소비하지 않음.
  * 터미널 포커스 시 `Ctrl+C`, `Ctrl+D`, `Ctrl+Z`, `Ctrl+L` 등 쉘 시그널은 단축키로 가로채지 않고 터미널로 직통 전달.
* **핵심 기본 단축키**:
  * 탐색기↔터미널 전환: ``Ctrl + ` `` (`Control+Backquote`)
  * 패널 포커스: `Ctrl+Alt+1~4`, 방향 이동 `Alt+ArrowUp/Down/Left/Right`, Zoom `Ctrl+Shift+Enter`
  * 동적 분할/닫기: `Ctrl+Alt+\` (수평), `Ctrl+Alt+-` (수직), `Ctrl+Alt+X` (닫기)
  * 패널 탭: `Ctrl+T` (새 탭), `Ctrl+Shift+W` (닫기), `Ctrl+Tab`/`Ctrl+Shift+Tab` (순환)
  * 워크스페이스: `Ctrl+Shift+T` (새 워크스페이스), `Ctrl+Alt+W` (닫기), `Ctrl+PgUp/PgDn`, `Alt+1~9`
  * 터미널/동기화: `Ctrl+Shift+L` (동기화 잠금), `Ctrl+Shift+B` (브로드캐스트), `Ctrl+Shift+S` (쉘 메뉴), `Ctrl+Shift+K` (종료), `Ctrl+Shift+M` (백그라운드 터미널), `Ctrl+Shift+C`/`V` (복사/붙여넣기)
  * 프리셋/탐색기: `Ctrl+Shift+P` (커맨드 팔레트), `Ctrl+Alt+F` (필터), `Escape` (모달 닫기)

---

## 5. 다국어 (i18n)
* `crates/qterminal-app/assets/i18n/{ko,en}.json`을 `include_str!`로 바이너리에 내장하고, `I18n` 로더가 키 조회 + `{var}` 보간을 수행합니다. 기본 언어는 `ko`이며 설정에서 즉시 전환 가능합니다.
