# Tauri/WebView2 v0.2.1 → Slint 패리티 카탈로그 (Backup Reference)

> **기준 스냅샷**: Git 태그 `v0.2.1-tauri-final` (커밋 `8d63fdd`, 보존 브랜치 `legacy/tauri-webview-v0.2.1`)
> **사용법**: 구현 중 과거 React/CSS 세부 동작이 필요하면 전체를 복원하지 말고 `git show v0.2.1-tauri-final:<path>`로 단일 파일만 조회합니다.

---

## 1. 이관 완료 정적 자산
* `crates/qterminal-app/assets/i18n/{ko,en}.json` (각 421줄, 한·영 키 100% 보존)
* `crates/qterminal-app/assets/icons/{32x32.png,128x128.png,128x128@2x.png,icon.ico}`
* `packaging/nsis/hooks.nsh` (설치/삭제 전 `qterminal-pty-daemon.exe` & `qterminal-elevated-helper.exe` 종료 훅)
* `docs/Problems/Solved.md` (Tauri v0.2.1까지의 Windows/ConPTY/데몬/TUI 타이틀 해결 이력 보존)

---

## 2. 기능·화면 패리티 체크리스트 (Phase 2~6 완료 기준)

### 2.1 창 · 타이틀바 · 워크스페이스
- [ ] 프레임리스 커스텀 1행 통합 타이틀바 (`AppTitleBar`, 34px): 워크스페이스 탭 + 레이아웃 피커 + 프리셋/백그라운드 터미널/설정 버튼 + 창 최소화/최대화/닫기
- [ ] 멀티 워크스페이스 탭 (`WorkspaceTabBar`): 추가/닫기/이름변경/순서변경/닫기 확인 모달 (`CloseWorkspaceModal`)
- [ ] 멀티모니터 창 지오메트리 저장/복원 (`window_state.json`)
- [ ] UAC 관리자 쉘 활성 시 창 닫기 확인 모달 (`ElevatedCloseConfirmModal`)

### 2.2 분할 트리 레이아웃 · 패널 컨테이너
- [ ] 재귀 이진 분할 트리 (`LayoutNode`) → Flat-Slot 절대 좌표 렌더링 (`PaneSlot` + 드래그 가능한 `SplitterSlot`)
- [ ] 3종 분할 템플릿 + 동적 수평/수직 분할·닫기·Zoom·방향 포커스 (`Alt+Arrows`)·인덱스 포커스 (`Ctrl+Alt+1~4`)
- [ ] 패널 종류(`PaneKind`): 일반(탐색기↔터미널 전환), `SessionListPane`(워크스페이스 전체 터미널 세션 트리 + 상태 + `↗ WT`/종료/포커스)
- [ ] 패널 탭 바 (`PaneTabBar`, 26px): 탭 추가/닫기/순환/수동 이름 변경(`tab.rename`)
- [ ] 패널 헤더 (`PaneHeader`, 30px): 모드 전환(``Ctrl+` ``), 동기화 잠금, 쉘 메뉴, 즉시 종료(`■`), `↗ WT`, 절전 방지 토글, 우클릭 `PaneContextMenu`

### 2.3 파일 탐색기 (`ExplorerPane`)
- [ ] 주소창 (`AddressBar`): 브레드크럼 + 직접 입력 + Git 브랜치 배지 + `DriveDropdown` + `FavoritesPopover`(Edge 북마크 트리/`FavoriteAddPopover`) + `ViewModeDropdown`
- [ ] 파일 테이블 (`FileTable`): 가상 스크롤, 24px(Compact)/28px(Comfortable) 행, 3단계 반응형 컬럼, 자연수 정렬, 확장자 색상, 핀 고정 섹션, Git 파일 상태 배지/폴더 집계/Ignored 흐림
- [ ] 썸네일 격자 (`FileGrid` / `FileThumbnailTile`): 96/160px 썸네일 + 방향키 격자 네비게이션
- [ ] 인라인 필터 (`ExplorerFilterBar`), 선택 액션 바 (`SelectionActionBar`), 커스텀 우클릭 메뉴 (`ContextMenu`, Windows 탐색기에서 보기 포함)
- [ ] 모달 (`ExplorerModals`): 새 폴더/파일, `F2` 스마트 이름변경, 복사/이동 충돌 처리, 휴지통/영구 삭제
- [ ] 인라인 파일 뷰어 (`InlineFileViewer`): 이미지 프리뷰, 텍스트/코드 편집 + 들여쓰기 + 찾기 바(`ViewerFindBar`), 마크다운 블록 프리뷰(`MarkdownPreview`)
- [ ] OS 통합: `CF_HDROP` 클립보드 복붙, 내부 포인터 드래그 + `WinOleDragAdapter` 아웃바운드 + `winit` 인바운드 파일 드롭, 폴더별 정렬/뷰모드 기억

### 2.4 터미널 (`TerminalPane` + `qterminal-term-ui`)
- [ ] `alacritty_terminal` 헤드리스 VT + `cosmic-text` 래스터라이저 + 5,000줄 스크롤백 + 선택 복사/붙여넣기(Bracketed Paste) + 한글 IME Preedit 오버레이
- [ ] 4종 쉘 프로필(PowerShell/CMD/Git Bash/WSL) + 커스텀 프로필 + UAC 관리자 쉘(Elevated Helper 배지)
- [ ] 영속 PTY 데몬 자동 재부착 + `BackgroundTerminalsModal` + **`↗ WT` Windows Terminal 실시간 핸드오프**
- [ ] 양방향 OSC 9;9/7/133/633;E 경로 동기화 + TUI(`agy`/`claude`/`nvim`) 타이틀 자동 감지
- [ ] 다중 터미널 브로드캐스트 입력 배너 (`Ctrl+Shift+B`), 세션별 절전 방지, 데스크톱 알림 클릭 시 창 복원·포커스

### 2.5 프리셋 · 커맨드 팔레트 · 설정
- [ ] `CommandPaletteModal` (`Ctrl+Shift+P`): 프리셋 적용 + 주요 커맨드 실행
- [ ] `PresetEditorModal` & `UntrustedStartupModal`: 레이아웃/탭/외부 앱(실행·인자·종료 정책) 스냅샷 저장/복원
- [ ] `SettingsModal`: 일반(테마/밀도/언어/동기화), 쉘 프로필, 단축키(충돌 표시), 파일 색상 규칙, 즐겨찾기 트리, **정보(`AboutSlint` Royalty-Free 표기)**

---

## 3. 디자인 토큰 기준값 (`tokens.css` 백업)

### 치수 (Compact 기본 / Comfortable)
* Titlebar: `34px` | Broadcast Banner: `26px` | Pane TabBar: `26px` | Pane Header: `30px` | File Row: `24px` (`28px` comfortable) | StatusBar: `22px` | Splitter visual/hit: `1px` / `5px` | Radius sm/md: `3px` / `5px`
* Font UI: `'Segoe UI Variable', 'Malgun Gothic'` (`13px`) | Font Mono: `'Cascadia Mono', 'D2Coding', Consolas` (`13px`, line-height `1.2`)

### 색상 (Dark / Light)
| 토큰 | Dark | Light |
| :--- | :--- | :--- |
| `bg-app` / `bg-surface` / `bg-elevated` / `bg-terminal` | `#111419` / `#181c24` / `#202632` / `#0f1218` | `#f3f5f8` / `#ffffff` / `#f8fafc` / `#fafafa` |
| `bg-hover` / `bg-active` / `bg-selection` | `#262e3d` / `#2e384a` / `rgba(56,189,248,0.20)` | `#e9eef5` / `#dce5f1` / `rgba(2,132,199,0.16)` |
| `text-primary` / `text-secondary` / `text-muted` / `text-inverse` | `#e6edf3` / `#9da7b3` / `#6e7781` / `#0d1117` | `#111827` / `#4b5563` / `#6b7280` / `#ffffff` |
| `border-subtle` / `border-default` / `border-focus` | `#28303d` / `#374151` / `#38bdf8` | `#d8dee6` / `#c4cdd8` / `#0284c7` |
| `accent-primary` / `hover` / `subtle` | `#38bdf8` / `#7dd3fc` / `rgba(56,189,248,0.14)` | `#0284c7` / `#0369a1` / `rgba(2,132,199,0.12)` |
| `status-running` / `elevated` / `danger` / `warning` / `info` | `#22c55e` / `#f59e0b` / `#f87171` / `#fbbf24` / `#60a5fa` | `#16a34a` / `#d97706` / `#dc2626` / `#d97706` / `#2563eb` |
| `status-broadcast-bg` / `text` | `#b45309` / `#fffbeb` | `#b45309` / `#ffffff` |
| `git-modified` / `added` / `untracked` / `deleted` / `renamed` / `conflicted` | `#e2b93d` / `#4ade80` / `#34d399` / `#f87171` / `#38bdf8` / `#fb7185` | `#b45309` / `#15803d` / `#047857` / `#dc2626` / `#0284c7` / `#e11d48` |

---

## 4. CommandId (36개) & 기본 ScanCode 단축키
* **Modal**: `modal.close` (`Escape`)
* **Global**:
  * `pane.toggleMode` (`Control+Backquote`), `pane.focusIndex` (`Control+Alt+Digit1..4`), `pane.focusDirection` (`Alt+ArrowUp/Down/Left/Right`)
  * `pane.toggleZoom` (`Control+Shift+Enter`), `pane.split` (`Control+Alt+Backslash` H / `Control+Alt+Minus` V), `pane.close` (`Control+Alt+KeyX`), `pane.setKind`
  * `tab.new` (`Control+KeyT`), `tab.close` (`Control+Shift+KeyW`), `tab.cycle` (`Control+Tab` / `Control+Shift+Tab`), `tab.rename`
  * `workspace.new` (`Control+Shift+KeyT`), `workspace.close` (`Control+Alt+KeyW`), `workspace.cycle` (`Control+PageUp/PageDown`), `workspace.focusIndex` (`Alt+Digit1..9`), `workspace.select`, `workspace.rename`, `workspace.reorder`
  * `sync.toggleLock` (`Control+Shift+KeyL`), `sync.applyPending`
  * `terminal.toggleBroadcast` (`Control+Shift+KeyB`), `terminal.openShellMenu` (`Control+Shift+KeyS`), `terminal.killActive` (`Control+Shift+KeyK`), `terminal.openBackgroundManager` (`Control+Shift+KeyM`), `terminal.popoutWt`, `terminal.togglePreventSleep`, `terminal.insertPaths`
  * `preset.openPalette` (`Control+Shift+KeyP`), `preset.apply`, `layout.applyTemplate`, `explorer.navigate`
* **Terminal**: `terminal.copy` (`Control+Shift+KeyC`), `terminal.paste` (`Control+Shift+KeyV`)
* **Explorer**: `explorer.openFilter` (`Control+Alt+KeyF`)

---

## 5. 사용자 설정 JSON 하위 호환 계약
`%APPDATA%\QTerminal\` (또는 `portable.flag` 시 `.\data\`) 아래 기존 파일 스키마(`qterminal-protocol` 정의)는 **무손실 하위 호환**을 유지합니다:
* `settings.json`, `keybindings.json`, `file-colors.json`, `session.json`, `window-state.json`, `presets/*.json`
