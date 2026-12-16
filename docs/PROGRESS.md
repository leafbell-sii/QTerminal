# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **v0.3.0 Stage 0~1 복구 완료 (셋업 경로/폴더 단일화 + UI/창/터미널 정상화 재패키징 완료)**
* **버전**: `0.3.0` (`dist-release\0.3.0v` 덮어쓰기 갱신 완료; 구 Tauri/WebView2 `v0.2.1`은 `v0.2.1-tauri-final` 보존)
* **기준 커밋**: `8d63fdd` (`chore: freeze Tauri/WebView2 v0.2.1 before Slint refactor`)
* **최종 Exit Gate**: 통과 (2026-12-16)
  * `cargo test --workspace --offline --exclude qterminal-infra`: **129 passed** (`qterminal-core` 102, `qterminal-protocol` 15, `qterminal-term-ui` 6 [DSR·HiDPI 추가], `qterminal-pty-daemon` 3, `qterminal-elevated-helper` 2, `qterminal-app` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: **7개 크레이트 전체 경고 0건**
  * `cargo build --release --workspace --offline` + `scripts/package-release.ps1 -SkipBuild`: 성공 (`dist-release\0.3.0v\QTerminal-0.3.0-windows-x64-portable.zip` **11.62 MB**, `QTerminal_0.3.0_x64-setup.exe` **8.30 MB**, 설치 경로 `$LOCALAPPDATA\QTerminal`)

---

## 2. Slint 리팩토링 로드맵 현황

* [x] **Phase 0**: 무손실 백업 & 패리티 카탈로그 추출 (`v0.2.1-tauri-final` 동결, `i18n`/`icons`/`hooks.nsh` 이관)
* [x] **Phase 1**: 클린 컷오버 & 문서 전면 개편 (`src/`·`src-tauri/`·Node/`ts-rs` 제거, `AGENTS.md` 및 `docs/spec/01..05.md` 개편)
* [x] **Phase 2**: 순수 UI-비의존 도메인 로직 `qterminal-core` 승격 (`commands`, `layout`[22 템플릿·Flat-Slot], `workspace`, `shortcuts`, `explorer_ui`, `terminal_ui`, `preset::snapshot`)
* [x] **Phase 3**: `qterminal-app` Slint 셸 & 플랫폼 브릿지 (`tokens.slint`, 프레임리스 타이틀바, Flat-Slot 분할, `winit_bridge`, `i18n`, `ConfigService`)
* [x] **Phase 4**: 네이티브 터미널 엔진 (`qterminal-term-ui`: `alacritty_terminal` + `cosmic-text` RGBA 래스터라이저 + VT 키/한글 IME 커밋) & `TerminalPool`/`TerminalManager` 통합
* [x] **Phase 5**: 파일 탐색기 패널 & OS 통합 (`ExplorerService`, `FileColorMatcher`, Git 배지, 가상 리스트 `explorer_view.slint`, 인라인 뷰어/마크다운, `CF_HDROP`, `sync_cd`)
* [x] **Phase 6**: `CommandPaletteModal`(`Ctrl+Shift+P`), `SettingsModal`(**`AboutSlint` 포함**), `ConfigService::save_settings`, v0.2.1 JSON 하위호환 테스트
* [x] **Phase 7**: 순수 Cargo NSIS/Portable 패키징(`installer.nsi`, `package-release.ps1`, `measure-nfr.ps1`) & 릴리즈 빌드 검증 완료

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. 사용자 Stage 0~1 실기 확인 (`dist-release\0.3.0v\QTerminal_0.3.0_x64-setup.exe` 또는 `target\release\qterminal.exe`): `$LOCALAPPDATA\QTerminal` 설치 경로, 한글/아이콘 가독성, 타이틀바 드래그·더블클릭 최대화·테두리 리사이즈·창 위치 복원, 4분할 탐색기 + ``Ctrl + ` `` 터미널 동작 확인.
2. 실기 피드백 반영 후 **Stage 2 (P1 — 탐색기 OS 아이콘·주소창·우클릭·DnD, 터미널 선택 복붙·IME Preedit·쉘 메뉴/UAC·영속 데몬·브로드캐스트, 패널 멀티탭·`session.json`)** 착수.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, VS 2022 Community MSVC `14.44.35207`, Slint `1.19.1`, `alacritty_terminal 0.25.1`, `cosmic-text 0.14.2`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Slint 생성 코드 `unwrap_used` 격리**: `slint::include_modules!()`는 `mod generated { #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)] ... }`로 격리.
* **샌드박스 내 WindowsApps 실행 별칭**: `qterminal-infra`의 `powershell_conpty_spawn_write_and_kill`은 AppContainer에서 `os error 1920`으로 차단됨(호스트 환경 정상).
* **데몬 프로토콜 v3 & 콘솔 서브시스템**: `qterminal-pty-daemon`은 `wt.exe --attach-console` 부착을 위해 콘솔 서브시스템 사용, 백그라운드 기동 시 `CREATE_NO_WINDOW | DETACHED_PROCESS`.
* **PowerShell `PSReadLine` 지연 로드**: `global:prompt` 최초 호출 시 `Set-PSReadLineKeyHandler` 지연 바인딩 유지 필수 (`OSC 633;E`/`133;C`).
* **Slint 라이선스 준수**: Royalty-Free 채택 — 설정 `정보(About)` 탭에 `AboutSlint` 위젯 배치 완료.
* **헤드리스 PowerShell `Compress-Archive`**: `$ProgressPreference = 'SilentlyContinue'` 설정 필수(`package-release.ps1` 반영 완료).

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* `target\release\qterminal.exe` 실행: 4분할 탐색기·확장자 색상·Git 배지·인라인 마크다운 뷰어·`CF_HDROP` 복붙, ``Ctrl + ` `` 터미널 전환·한글 IME·`sync_cd`·`↗ WT`, `Ctrl+Shift+P` 커맨드 팔레트, 설정 → `정보(About)` `AboutSlint` 확인.
* `powershell -File scripts\measure-nfr.ps1`로 콜드 스타트 및 유휴 RSS 실측, 필요 시 `--UseSkia` 빌드와 한글 13px 가독성 비교.
