# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 3 — `qterminal-app` Slint 앱 셸 스파이크 & 플랫폼 브릿지 완료** (브랜치 `refactor/slint-ui`)
* **버전**: `0.3.0-dev` (구 Tauri/WebView2 `v0.2.1`은 태그 `v0.2.1-tauri-final` / 브랜치 `legacy/tauri-webview-v0.2.1`에 무손실 동결)
* **기준 커밋**: `8d63fdd` (`chore: freeze Tauri/WebView2 v0.2.1 before Slint refactor`)
* **최종 Exit Gate**: 통과 (2026-12-16)
  * `cargo test --workspace --offline --exclude qterminal-infra`: `qterminal-core` **101**, `qterminal-protocol` **15**, `qterminal-pty-daemon` **3**, `qterminal-elevated-helper` **2**, `qterminal-app` **1** (`ko`/`en` i18n 키 패리티)
  * `cargo test -p qterminal-infra --offline --lib shell_init`: **1 passed**
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 6개 크레이트 전체 경고 0건 통과

---

## 2. Slint 리팩토링 로드맵 현황

* [x] **Phase 0: 무손실 백업 & 패리티 카탈로그 추출** (`v0.2.1-tauri-final` 동결, `i18n`/`icons`/`hooks.nsh` 이관, `docs/migration/tauri-v0.2.1-parity-catalog.md`)
* [x] **Phase 1: 클린 컷오버 & 문서 전면 개편** (`src/`·`src-tauri/`·Node 설정 제거, `ts-rs` 제거, `AGENTS.md` 및 `docs/SPEC.md`·`docs/spec/01..05.md` 전면 개편, 경계 테스트 추가)
* [x] **Phase 2: 순수 UI-비의존 도메인 로직 `qterminal-core` 승격 (TDD)** (`commands`, `layout`[22 템플릿·Flat-Slot], `workspace`, `shortcuts`[ScanCode/IME/충돌], `explorer_ui`, `terminal_ui`, `preset::snapshot`)
* [x] **Phase 3: `qterminal-app` Slint 앱 셸 스파이크 & 플랫폼 브릿지** (`tokens.slint`, 프레임리스 타이틀바, Flat-Slot 분할 트리, `winit_bridge`, `i18n`, `ConfigService` 연동, `renderer-femtovg-wgpu`/`renderer-skia` 피처 전환 지원)
* [ ] **Phase 4: 네이티브 터미널 엔진 (`qterminal-term-ui`) & 터미널 패널 통합** (`alacritty_terminal` + `cosmic-text`, OSC/TUI 타이틀, UAC, 영속 데몬/`↗ WT`, `SessionListPane`)
* [ ] **Phase 5: 파일 탐색기 패널 & OS 통합** (`FileTable`/`FileGrid`, `icon_bridge`, Git 배지, 즐겨찾기 트리, 인라인 뷰어/마크다운, `CF_HDROP`/DnD)
* [ ] **Phase 6: 워크스페이스 · 프리셋 · 커맨드 팔레트 · 설정 (`AboutSlint` 포함)** (패리티 100% + v0.2.1 JSON 하위호환 검증)
* [ ] **Phase 7: 성능 계측, NSIS/Portable 패키징 & `v0.3.0` 릴리즈 검증**

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. **Phase 4 착수**: `crates/qterminal-term-ui` 생성(`alacritty_terminal` + `cosmic-text` Dirty-Row 래스터라이저 + VT 키/마우스/IME 인코더, 헤드리스 단위 테스트 우선).
2. `qterminal-app`에 `TerminalPool` + `TerminalManager`(기존 `qterminal-core`/`qterminal-infra` ConPTY·영속 데몬·UAC 헬퍼) 연결하여 각 패인의 터미널 모드에서 실제 쉘 입출력·OSC 타이틀·`↗ WT` 동작 구현.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, VS 2022 Community MSVC `14.44.35207`, Slint `1.19.1`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Slint 생성 코드 `unwrap_used` 격리**: `slint::include_modules!()`는 `mod generated { #![allow(clippy::all, clippy::unwrap_used, clippy::expect_used, unsafe_code)] ... }`로 격리해야 워크스페이스 `-D warnings`와 공존 가능.
* **샌드박스 내 WindowsApps 실행 별칭**: `qterminal-infra`의 `powershell_conpty_spawn_write_and_kill`은 AppContainer에서 `os error 1920`으로 차단됨(호스트 환경 정상).
* **데몬 프로토콜 v3 & 콘솔 서브시스템**: `qterminal-pty-daemon`은 `wt.exe --attach-console` 부착을 위해 콘솔 서브시스템 사용, 백그라운드 기동 시 `CREATE_NO_WINDOW | DETACHED_PROCESS`.
* **PowerShell `PSReadLine` 지연 로드**: `global:prompt` 최초 호출 시 `Set-PSReadLineKeyHandler` 지연 바인딩 유지 필수 (`OSC 633;E`/`133;C`).
* **Slint 라이선스 확정**: Royalty-Free 채택 — Phase 6 설정 `정보(About)` 탭에 `AboutSlint` 위젯 필수 배치.
* **Slint 렌더러 스파이크**: `renderer-femtovg-wgpu`(기본, 순수 Rust)와 `--no-default-features --features renderer-skia` 피처 전환 준비 완료 — 사용자 실기 비교 후 최종 확정.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* (Phase 3 완료 — 즉시 실행 가능) `cargo run -p qterminal-app`로 실행하여 프레임리스 타이틀바, Flat-Slot 4분할 리사이즈, 한글 IME + ``Ctrl + ` `` 모드 전환, `--no-default-features --features renderer-skia` 한글 13px 가독성 비교.
* (Phase 4~5 이후) UAC 관리자 쉘, `↗ WT` 핸드오프, 외부 Windows 탐색기 `CF_HDROP` 복붙 및 양방향 DnD.
