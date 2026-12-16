# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 5 — 네이티브 파일 탐색기 패널 & OS 통합 완료** (브랜치 `refactor/slint-ui`)
* **버전**: `0.3.0-dev` (구 Tauri/WebView2 `v0.2.1`은 태그 `v0.2.1-tauri-final` / 브랜치 `legacy/tauri-webview-v0.2.1`에 무손실 동결)
* **기준 커밋**: `8d63fdd` (`chore: freeze Tauri/WebView2 v0.2.1 before Slint refactor`)
* **최종 Exit Gate**: 통과 (2026-12-16)
  * `cargo test --workspace --offline --exclude qterminal-infra`: **126 passed** (`qterminal-core` 101, `qterminal-protocol` 15, `qterminal-term-ui` 4, `qterminal-pty-daemon` 3, `qterminal-elevated-helper` 2, `qterminal-app` 1)
  * `cargo test -p qterminal-infra --offline --lib shell_init`: **1 passed**
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 7개 크레이트 전체 경고 0건 통과

---

## 2. Slint 리팩토링 로드맵 현황

* [x] **Phase 0: 무손실 백업 & 패리티 카탈로그 추출** (`v0.2.1-tauri-final` 동결, `i18n`/`icons`/`hooks.nsh` 이관, `docs/migration/tauri-v0.2.1-parity-catalog.md`)
* [x] **Phase 1: 클린 컷오버 & 문서 전면 개편** (`src/`·`src-tauri/`·Node 설정 제거, `ts-rs` 제거, `AGENTS.md` 및 `docs/SPEC.md`·`docs/spec/01..05.md` 전면 개편, 경계 테스트 추가)
* [x] **Phase 2: 순수 UI-비의존 도메인 로직 `qterminal-core` 승격 (TDD)** (`commands`, `layout`[22 템플릿·Flat-Slot], `workspace`, `shortcuts`[ScanCode/IME/충돌], `explorer_ui`, `terminal_ui`, `preset::snapshot`)
* [x] **Phase 3: `qterminal-app` Slint 앱 셸 스파이크 & 플랫폼 브릿지** (`tokens.slint`, 프레임리스 타이틀바, Flat-Slot 분할 트리, `winit_bridge`, `i18n`, `ConfigService` 연동)
* [x] **Phase 4: 네이티브 터미널 엔진 (`qterminal-term-ui`) & 터미널 패널 통합** (`alacritty_terminal` 0.25 + `cosmic-text` 0.14 RGBA 래스터라이저 + VT 키/한글 IME 커밋 인코더, `TerminalPool` + `TerminalManager`)
* [x] **Phase 5: 파일 탐색기 패널 & OS 통합** (`ExplorerService`[`FsAdapter`·`GitCliAdapter`·`WatcherAdapter`·`WinClipboardAdapter`·`IconCacheAdapter`·`WinThumbnailAdapter`·`WinOleDragAdapter`], `FileColorMatcher`, 가상 리스트 `explorer_view.slint`, 인라인 텍스트/마크다운 뷰어, `CF_HDROP` 복붙, `sync_cd` 연동)
* [ ] **Phase 6: 워크스페이스 · 프리셋 · 커맨드 팔레트 · 설정 (`AboutSlint` 포함)** (패리티 100% + v0.2.1 JSON 하위호환 검증)
* [ ] **Phase 7: 성능 계측, NSIS/Portable 패키징 & `v0.3.0` 릴리즈 검증**

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. **Phase 6 착수**: `CommandPaletteModal`(`Ctrl+Shift+P`), `SettingsModal`(일반·테마/밀도/언어·단축키·파일 색상·**정보 탭 `AboutSlint` 위젯 필수**), 프리셋 저장/적용 및 세션 자동 저장/복원(`session.json`, `settings.json` v0.2.1 하위호환 검증 테스트 포함).
2. **Phase 7 착수**: `cargo build --release --workspace` 및 `scripts/package-release.ps1` + `packaging/nsis/installer.nsi` 순수 Rust 패키징 검증.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, VS 2022 Community MSVC `14.44.35207`, Slint `1.19.1`, `alacritty_terminal 0.25.1`, `cosmic-text 0.14.2`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Slint 생성 코드 `unwrap_used` 격리**: `slint::include_modules!()`는 `mod generated { #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)] ... }`로 격리.
* **샌드박스 내 WindowsApps 실행 별칭**: `qterminal-infra`의 `powershell_conpty_spawn_write_and_kill`은 AppContainer에서 `os error 1920`으로 차단됨(호스트 환경 정상).
* **데몬 프로토콜 v3 & 콘솔 서브시스템**: `qterminal-pty-daemon`은 `wt.exe --attach-console` 부착을 위해 콘솔 서브시스템 사용, 백그라운드 기동 시 `CREATE_NO_WINDOW | DETACHED_PROCESS`.
* **PowerShell `PSReadLine` 지연 로드**: `global:prompt` 최초 호출 시 `Set-PSReadLineKeyHandler` 지연 바인딩 유지 필수 (`OSC 633;E`/`133;C`).
* **Slint 라이선스 확정**: Royalty-Free 채택 — Phase 6 설정 `정보(About)` 탭에 `AboutSlint` 위젯 필수 배치.
* **Slint 렌더러 스파이크**: `renderer-femtovg-wgpu`(기본, 순수 Rust)와 `--no-default-features --features renderer-skia` 피처 전환 준비 완료.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* `cargo run -p qterminal-app` 실행 후 4분할 탐색기 탐색/확장자 색상/Git 배지/인라인 마크다운 뷰어/`CF_HDROP` 복붙 및 ``Ctrl + ` `` 터미널 `sync_cd`·한글 IME·`↗ WT` 실기 검증.
