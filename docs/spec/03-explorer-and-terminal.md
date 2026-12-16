# 03. 탐색기 & 네이티브 터미널 엔진 명세

---

## 1. 파일 탐색기 서브시스템

### 1.1 OS 통합 (`qterminal-infra` — 기존 구현 100% 유지)
* **파일시스템 (`FsAdapter`)**: 디렉토리 열거, 복사/이동(충돌 정책 `Overwrite`/`Skip`/`Rename`), 이름변경, 생성, 휴지통(`trash`)/영구 삭제, 기본 프로그램 열기, Windows 탐색기에서 보기(`SHOpenFolderAndSelectItems`), 드라이브 목록.
* **클립보드 (`WinClipboardAdapter`)**: Win32 `CF_HDROP` + `Preferred DropEffect`(Copy/Move)로 외부 Windows 탐색기와 완전한 복붙 호환.
* **실시간 감시 (`WatcherAdapter`)**: `notify` 100ms 디바운스 + 삭제/이동 직전 감시 핸들 자동 해제(Windows 폴더 잠금 회피).
* **아이콘 & 썸네일 (`IconCacheAdapter`, `WinThumbnailAdapter`)**: `SHGetFileInfoW` + `DestroyIcon` 누수 방지 + 512 LRU 캐시, 96/160px 이미지 썸네일.
* **Git 상태 (`GitCliAdapter`)**: 비동기 `git status --porcelain=v1 --ignored -b` 파싱 → 파일 배지, 폴더 집계, Ignored 흐림, 주소창 브랜치 표시.
* **아웃바운드 DnD (`WinOleDragAdapter`)**: Win32 OLE `DoDragDrop`으로 QTerminal 탐색기 → 외부 Windows 탐색기/에디터 드래그 지원.

### 1.2 Slint UI 표현 (`qterminal-app/ui/explorer/` + `icon_bridge.rs`)
* **직접 이미지 브릿지**: `IconCacheAdapter`/`WinThumbnailAdapter`의 PNG/RGBA 바이트를 디코딩하여 `slint::Image::from_rgba8(SharedPixelBuffer)`로 바로 전달(`qt-icon://` HTTP 제거).
* **가상 리스트 & 3단계 반응형 (`file_table.slint`)**: Slint `ListView` 기반 가상 스크롤(10,000개 항목 `≤100ms`), Compact `24px` / Comfortable `28px`, 폭에 따라 컬럼(이름 / +크기 / +수정일·유형) 자동 조절, 핀 고정 섹션, 확장자 색상(`FileColorMatcher`), Git 상태 배지.
* **썸네일 격자 (`file_grid.slint`)**: 96/160px 썸네일 타일 + `grid_navigation` 방향키 이동.
* **주소창 & 팝오버**: 브레드크럼 + 직접 입력 + Git 브랜치 배지 + `DriveDropdown` + `FavoritesPopover`(Edge 북마크 트리) + `ViewModeDropdown` + 인라인 필터(`Ctrl+Alt+F`).
* **인라인 파일 뷰어 (`inline_file_viewer.slint`)**: 이미지(`slint::Image`), 텍스트/코드 편집(`TextEdit` + 들여쓰기 + `ViewerFindBar`), 마크다운 프리뷰(`qterminal-core::explorer_ui::markdown` 블록 모델).
* **인바운드 OS DnD**: `winit_bridge`의 `HoveredFile`/`DroppedFile` 프레임 코얼레싱 → 커서 좌표 기준 대상 `PaneSlot` 판별(탐색기 복사/이동 또는 터미널 경로 삽입).

---

## 2. 네이티브 터미널 엔진 (`qterminal-term-ui`)

### 2.1 VT 상태 머신 & 수명 분리
* **헤드리스 VT**: `alacritty_terminal::Term` + `vte::ansi::Processor` 사용. 자체 PTY 스포너는 사용하지 않고 기존 `TerminalManager`의 `PtyStreamEvent` 바이트를 직접 공급하여 영속 데몬·UAC 헬퍼·OSC 파서·타이틀 추적기·`↗ WT` 핸드오프를 100% 유지합니다.
* **스크롤백 & 성능 상한**: 세션당 최대 5,000줄, 대량 출력 시 60Hz 프레임 코얼레싱.
* **`TerminalPool`**: Slint 뷰와 분리된 `HashMap<SessionId, TerminalSurface>`가 VT 그리드와 픽셀 버퍼를 소유하여 패널 분할/Zoom/탐색기 전환(Keep-alive) 시 세션과 스크롤백을 무손실 보존합니다.

### 2.2 래스터라이저 & 확장 경계
* `TerminalRenderer` Trait으로 렌더링 구현을 추상화합니다.
* **1차 기본 구현**: `cosmic-text` (폰트 셰이핑·한글/CJK 폴백·글리프 캐시) + **Dirty-Row 부분 래스터라이징** → `SharedPixelBuffer<Rgba8Pixel>` → `slint::Image`.
* **GPU 확장 경로**: 4분할 동시 고속 스크롤 프로파일링 시 필요하면 `wgpu` 텍스처 렌더러(`unstable-wgpu-30` / `FemtoVGWGPURenderer`)로 `qterminal-term-ui` 내부만 교체 가능.

### 2.3 터미널 입력 · 선택 · 한글 IME
* **키 인코더**: `PhysicalKey` / 논리키 / Modifier + `TermMode`(Application Cursor, Bracketed Paste 등)에 따른 정확한 VT/CSI 시퀀스 생성.
* **마우스 & 선택**: 드래그 선택, 더블/트리플 클릭 단어·줄 선택, `Ctrl+Shift+C`/`V` 복사·붙여넣기, SGR 1006 마우스 리포팅(TUI 앱 지원).
* **한글 IME**: `winit_bridge`에서 `WindowEvent::Ime(Preedit | Commit)` 수신 → `Preedit`는 커서 위치에 인라인 오버레이 렌더링 + `set_ime_cursor_area` 갱신, `Commit`은 UTF-8 바이트로 `TerminalManager::write` 전송.

---

## 3. 양방향 OSC 동기화 · TUI 타이틀 · UAC · 영속 데몬 (기존 백엔드 유지)
* **비침습 쉘 통합 (`shell_init.rs`)**: PowerShell(`global:prompt` 최초 호출 시 `PSReadLine` 지연 바인딩), Git Bash, WSL에 임시 부트스트랩 주입(dotfile 무변경). `OSC 9;9` / `OSC 7` / `OSC 133` / `OSC 633;E` 지원 + CMD 폴백.
* **TUI 타이틀 추적 (`title_tracker.rs`)**: `agy`, `claude`, `nvim` 등 TUI 실행 중 `command_title` 보호 및 종료 시 `Terminal` 복귀.
* **UAC 관리자 쉘**: `qterminal-elevated-helper` + ACL/PID/SID/Elevation/이미지 경로 검증 Named Pipe. 본체는 Medium 권한 유지(UIPI DnD 보존).
* **영속 PTY 데몬 & `↗ WT` 핸드오프**: `qterminal-pty-daemon` (Protocol v3, 256KB 스크롤백) + `--attach-console` Raw VT 콘솔 브릿지로 살아있는 세션을 `wt.exe` 새 탭으로 실시간 이관.
* **브로드캐스트 & 절전 방지**: 다중 터미널 동시 입력(`Ctrl+Shift+B`), 세션별 절전 방지(`SetThreadExecutionState`), 데스크톱 알림 클릭 시 창 복원·세션 포커스.
