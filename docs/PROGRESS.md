# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 4 완료** → **Phase 5 착수 준비 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0~4 구현 미커밋 상태
* **최근 Exit Gate**: Phase 4 통과 (2026-12-08)
  * `cargo test --workspace --offline`: **85 passed** (5 crates 전체 — `qterminal-protocol` 36, `qterminal-core` 33 [`OscStreamParser`·`WslPathTranslator`·`PathEscapeEngine`·`TerminalManager` 에코 억제/OSC133/상승 라우팅 포함], `qterminal-infra` 13 [`ShellInitAdapter`·ACL Named Pipe 통합 2·ConPTY 2·쉘 탐지 2·탐색기 통합 4], `qterminal-elevated-helper` 2, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 30 bindings → `src/contracts/generated/` + `pnpm typecheck` / `pnpm build`: 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 7 files / **40 passed** — `explorer` 7 [DnD copy/move 규칙 포함], `layout` 9, `shortcuts` 9, `i18n` 5, `terminal` 4, `layoutStore` 4, `health` 2): 통과

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [x] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [x] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [x] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [x] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [ ] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [ ] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. *(선택)* Phase 0~4 스냅샷 커밋.
2. **Phase 5** 실행 (`docs/spec/02-contracts-and-schemas.md`, `docs/spec/04-ui-layouts-presets-shortcuts.md` 참조):
   * `qterminal-protocol` & `qterminal-core`: `AppSettings`, `Preset`, `ExternalApp`, `SessionState`, `KeybindingOverridesFile` DTO + 스키마 마이그레이션 체인(`.bak.v<N>` 백업) + 프리셋 템플릿 변수 치환(`${pane-N.path}`, `%ENV%`) 단위 테스트.
   * `qterminal-infra`: 원자적 JSON 저장소(`ConfigStoreAdapter` — `<file>.tmp.<pid>` + `sync_all` + `rename`, 포터블 `portable`/`portable.flag` 분기) 및 외부 프로그램 프로세스 추적기(`ExternalAppAdapter` — `duplicatePolicy`, `onPresetSwitch`, 종료 감시).
   * `src-tauri`: `preset_*`, `external_app_*`, `settings_*`, `keybindings_save`, `file_colors_save`, `session_save` IPC 커맨드 + `external-app:status-changed` 이벤트.
   * 프론트엔드: Command Palette(`Ctrl+Shift+P`) 프리셋 전환, 프리셋 편집/외부앱 관리 UI, 설정 모달(일반/외관/파일색상/단축키 충돌탐지/쉘 프로필), 500ms 디바운스 세션 자동 저장·복원.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회 제한으로 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Windows ConPTY 종료/EOF 함정**: ConPTY 출력 파이프는 `child.wait()` 후에도 `MasterPty` drop 전까지 EOF를 안 보낼 수 있음 → waiter 스레드가 `child.wait()` 직후 `master`를 `take()`로 drop해 flush+EOF 보장.
* **Windows Named Pipe Overlapped & 샌드박스 DACL**: 단일 양방향 Named Pipe에서 동시 `ReadFile`/`WriteFile` 데드락을 막으려면 `FILE_FLAG_OVERLAPPED` + 방향별 `OVERLAPPED` 이벤트 필수. 또한 Restricted Token 샌드박스에서는 자체 `D:P(A;;GA;;;{user_sid})(A;;GA;;;BA)` 파이프 접속이 거부되므로 운영(`ElevatedPipeTransport::new`)은 엄격 DACL 강제, 샌드박스 통합 테스트(`with_custom_launcher`)는 기본 DACL로 와이어 프로토콜을 검증하고 `creates_csprng_named_pipe_with_restricted_dacl`로 운영 DACL 생성을 별도 검증.
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용.
* **NSIS 번들러 오프라인 주의**: 오프라인 개발 검증은 `pnpm tauri build --debug --no-bundle` 사용, Phase 6 패키징 시 온라인 NSIS 캐시 필요.
* **FE 계층 주입 패턴**: `features/layout` ↔ `features/explorer`·`features/terminal` 직접 임포트 금지 → `App.tsx`에서 `renderPaneBody` 주입 및 `src/shared/backend/`의 `BackendProvider`/`useBackendApi` 사용.
* **아이콘 키 (`file:<path>`)**: `.exe`/`.lnk`/`.ico` 개별 아이콘은 `iconKey = "file:<path>"`를 URL 인코딩해 `qt-icon://`으로 조회, 512 LRU 캐시 + RAII `DestroyIcon`.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Phase 1**: 한글 103/106 키보드 IME 조합 중 단축키 오작동 없음, `Lang1`/`Lang2` 통과, ``Ctrl + ` `` 모드 전환, `Ctrl+Alt+1~4` / `Ctrl+Alt+Arrows` 포커스 이동, `Ctrl+Shift+Enter` Zoom 복원, 분할선 드래그·더블클릭(0.5 복원).
* **Phase 2**: 외부 Windows 탐색기 ↔ QTerminal 간 `Ctrl+C`/`Ctrl+X`/`Ctrl+V`(`CF_HDROP`) 양방향 복붙, `Delete`/`Shift+Delete`, `F2` 스마트 이름 변경, `qt-icon://` 아이콘, 우클릭 `Windows 탐색기에서 보기`.
* **Phase 3**: PowerShell/CMD/Git Bash/WSL 쉘 전환(`Ctrl+Shift+S`), 한글 출력, 유지 중 터미널 전환 속도(≤50ms), `Ctrl+C` 쉘 인터럽트 / `Ctrl+Shift+C`/`V` 복붙, `Ctrl+Shift+B` 브로드캐스트.
* **Phase 4**: 터미널 `cd` ↔ 탐색기 양방향 OSC 동기화(에코 루프 없음), `vim`/`python` 등 실행 중 탐색기 이동 시 stdin 미주입 + `⏳ 동기화 대기` 배지 표시 및 종료 후 자동/클릭 동기화, `Ctrl+Shift+L` 동기화 잠금, 내부/외부 Windows 탐색기 → 탐색기·터미널 드래그앤드롭(4종 쉘 이스케이프, 개행 미포함), 쉘 메뉴 `🛡 관리자` 실행(UAC 승인/취소 `UAC_CANCELLED` 처리, 두 번째 관리자 탭 재사용, 본체 종료 시 헬퍼 자동 종료).
