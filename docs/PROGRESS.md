# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Windows Terminal 실시간 핸드오프 & TUI 타이틀 감지 픽스 완료** (미해결 이슈 **0건** → [Unsolved.md](Problems/Unsolved.md) / 해결 기록 → [Solved.md](Problems/Solved.md))
* **버전**: `0.2.1` (`package.json`, `Cargo.toml`, `src-tauri/tauri.conf.json` 기준, 미커밋 상태 — 최신 픽스 반영 후 필요 시 `0.2.1v` 재패키징)
* **기준 커밋**: `57d36a2` (`fix: 오류 수정, 0.1.1v`) 이후 변경사항 미커밋 상태
* **최종 Exit Gate**: 통과 (2026-12-16)
  * `cargo test`: `qterminal-protocol` **99**, `qterminal-core` **70** (unit 67 + integration 3), `qterminal-pty-daemon` **3**, `qterminal-elevated-helper` **2**, `qterminal-infra` `shell_init` 통과
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `tsc --noEmit` / `eslint .`: 에러·경고 0건 통과
  * `vitest run` (**37 files / 132 passed**, `nfr.test.tsx` 18ms 포함): 전부 통과

---

## 2. Phase 로드맵 & 완료 마일스톤 현황

* [x] **Phase 0~6 + v0.2.0**: 4분할 워크스페이스, 탐색기, ConPTY/영속 PTY 데몬, 멀티 세션 탭, Edge 북마크, 루트 내 즐겨찾기, 6대 기능 개선
* [x] **4대 UI/워크스페이스 개선**: 1행 통합 커스텀 타이틀바(`AppTitleBar`), 3종 분할 템플릿 + 동적 분할/닫기(`PaneContextMenu`), `FileTable` 3단계 반응형, 터미널 즉시 닫기(`■`), 워크스페이스 세션 리스트 창(`SessionListPane`)
* [x] **Git 상태 표시 & 창 내 탭 기능 개선**: 탐색기 비동기 Git 상태 배지/폴더 집계/Ignored 흐림/주소창 브랜치, 터미널 기본 이름 `Terminal` 및 탭 수동 이름 변경(`tab.rename`)
* [x] **Windows Terminal 핸드오프 & TUI 타이틀 인식 픽스 (신규 완료)**:
  * **Windows Terminal 실시간 핸드오프 (`↗ WT`)**: `qterminal-pty-daemon --attach-console` Raw VT 콘솔 브릿지 + `terminal_popout_wt`로 살아있는 백그라운드 데몬 세션(256KB 스크롤백 리플레이·실시간 입출력·리사이즈)을 `wt.exe` 새 탭으로 넘겨 QTerminal 종료 후에도 작업 지속 (`BackgroundTerminalsModal`, `SessionListPane`, `PaneHeader`, `PaneContextMenu` 연동)
  * **TUI(`agy`, `claude code`, `neovim` 등) 타이틀 감지 수정**: PowerShell `global:prompt` 시점 `PSReadLine` 지연 바인딩 + `OSC 633;E` 명령줄 방출(PowerShell/Git Bash/WSL), CSI 입력 필터링, Windows 경로형 TUI 타이틀(`nvim.exe`/`agy.exe`/`- NVIM`) 인식, 실행 중 `command_title` 보호 및 `terminalStore` 동기화 초기화 수정

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. 최신 픽스를 포함한 `0.2.1v` (또는 `0.2.2v`) 릴리즈 재패키징 및 실제 데스크톱 수동 검증.
2. 검증 완료 후 Git 커밋/태그 정리.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **샌드박스 내 WindowsApps 실행 별칭**: `qterminal-infra`의 `powershell_conpty_spawn_write_and_kill`은 AppContainer에서 `WindowsApps\...\pwsh.exe` 실행이 `os error 1920`으로 차단됨(호스트 환경 정상).
* **데몬 프로토콜 v3 & 콘솔 서브시스템**: `qterminal-pty-daemon`은 `wt.exe --attach-console` 콘솔 부착을 위해 콘솔 서브시스템을 사용하며, 백그라운드 데몬 기동 시에는 `CREATE_NO_WINDOW | DETACHED_PROCESS`로 콘솔 창 노출을 차단.
* **PowerShell `PSReadLine` 지연 로드**: `pwsh -NoExit -Command ". 'init.ps1'"` 시점에는 `PSReadLine`이 미로드 상태이므로 `global:prompt` 최초 호출 시 `Set-PSReadLineKeyHandler`를 지연 바인딩해야 `OSC 633;E`/`133;C`가 동작함.
* **`FileTable` 테스트 가상화 모킹**: 일부 탐색기 테스트가 `@tanstack/react-virtual`의 `measure`를 모킹하지 않으므로 `virtualizer.measure?.()` 옵셔널 호출 유지.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Windows Terminal 핸드오프 (`↗ WT`)**: 실행 중인 터미널(`claude`/`agy`/`pnpm dev` 등)에서 `↗` / `↗ WT` 클릭 시 Windows Terminal 새 탭으로 스크롤백과 함께 실시간 연결되고, QTerminal을 종료해도 작업이 이어지는지 확인.
* **TUI 타이틀 감지**: PowerShell/Git Bash/CMD에서 `agy`, `claude`, `nvim` 실행(직접 입력·위 화살표 히스토리·탭 완성) 시 탭 제목과 `SessionListPane`에 즉시 앱명이 표시되고 종료 시 `Terminal`로 복귀하는지 확인.
* **탐색기 Git 상태 & 4대 UI 개선**: Git 배지·브랜치, 1행 타이틀바, 동적 분할, 반응형 파일 목록.
