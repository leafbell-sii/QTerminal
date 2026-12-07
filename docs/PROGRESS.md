# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 3 완료** → **Phase 4 착수 준비 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0~3 구현 미커밋 상태
* **최근 Exit Gate**: Phase 3 통과 (2026-12-07)
  * `cargo test --workspace --offline`: **63 passed** (5 crates 전체 — `qterminal-protocol` 32, `qterminal-core` 19 [UTF-8 청크 경계·커맨드 빌더·`TerminalManager` 포함], `qterminal-infra` 10 [실제 CMD/PowerShell ConPTY 기동·입출력·리사이즈·종료/kill, 쉘 탐지, 탐색기 통합 4], `qterminal-elevated-helper` 1, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 26 bindings → `src/contracts/generated/` + `pnpm typecheck` / `pnpm build`: 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 7 files / **39 passed** — `terminal` 4 [Broadcast 안전 대상·WebGL 4개 예산·UTF-8 Base64], `explorer` 6, `layout` 9, `shortcuts` 9, `layoutStore` 4, `i18n` 5, `health` 2): 통과

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [x] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [x] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [x] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [ ] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [ ] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [ ] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. *(선택)* Phase 0~3 스냅샷 커밋.
2. **Phase 4** 실행 (`docs/spec/02-contracts-and-schemas.md`, `docs/spec/03-explorer-and-terminal.md` 참조):
   * `qterminal-core`: `OscStreamParser` (청크 경계 분할 대응 `OSC 9;9` / `OSC 7` / `OSC 133`), `WslPathTranslator`, `PathEscapeEngine` (PowerShell/CMD/Git Bash/WSL 4종), 동기화 에코 억제 + 단위 테스트.
   * `qterminal-infra`: 비침습 쉘 init 스크립트 생성(`<DATA_DIR>/shell-init/`), `ElevatedPipeTransport` (CSPRNG Named Pipe + DACL 제한 + `ShellExecuteExW("runas")` + SID/Elevation/이미지 경로 검증).
   * `crates/qterminal-elevated-helper`: 독립 상승 ConPTY 바이너리 + 부모 PID 워치독 + Named Pipe 프레이밍 통합 테스트.
   * `src-tauri` + 프론트엔드: `terminal_sync_cd` / `terminal_format_drop_paths` 커맨드, 포그라운드 실행 중(`OSC 133`) 대기 배지, 내부/외부 드래그앤드롭, 관리자 방패 배지 및 `UAC_CANCELLED` 처리.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회 제한으로 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Windows ConPTY 종료/EOF 함정**: ConPTY 출력 파이프는 `child.wait()` 종료 후에도 `MasterPty`(`HPCON`)를 닫기 전까지 EOF를 보내지 않을 수 있음 → `LocalConPtyTransport`는 전용 waiter 스레드가 `child.wait()` 직후 `master`를 `take()`로 drop해 최종 출력 flush + EOF + `Exited` 이벤트를 보장. `kill()` 시 `ERROR_TIMEOUT(1460)`은 `master` drop으로 안전 정리. (Rust 통합 테스트에서는 `xterm.js`가 없으므로 ConPTY 초기 DSR `ESC[6n]`에 `\x1b[1;1R` 응답 필요.)
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용.
* **NSIS 번들러 오프라인 주의**: 오프라인 개발 검증은 `pnpm tauri build --debug --no-bundle` 사용, Phase 6 패키징 시 온라인 NSIS 캐시 필요.
* **FE 계층 주입 패턴**: `features/layout` ↔ `features/explorer`·`features/terminal` 직접 임포트 금지 → `App.tsx`에서 `renderPaneBody` 주입 및 `src/shared/backend/`의 `BackendProvider`/`useBackendApi` 사용.
* **아이콘 키 (`file:<path>`)**: `.exe`/`.lnk`/`.ico` 개별 아이콘은 `iconKey = "file:<path>"`를 URL 인코딩해 `qt-icon://`으로 조회, 512 LRU 캐시 + RAII `DestroyIcon`.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Phase 1**: 한글 103/106 키보드에서 IME 한글 조합 중 단축키 오작동 없음, `Lang1`/`Lang2` 통과, ``Ctrl + ` `` 모드 전환, `Ctrl+Alt+1~4` / `Ctrl+Alt+Arrows` 포커스 이동, `Ctrl+Shift+Enter` Zoom 복원, 분할선 드래그 및 더블클릭(0.5 복원) 실기 확인.
* **Phase 2**: 외부 Windows 탐색기 ↔ QTerminal 간 `Ctrl+C`/`Ctrl+X`/`Ctrl+V`(`CF_HDROP` + `Preferred DropEffect`) 양방향 복붙, `Delete` 휴지통 이동 / `Shift+Delete` 영구 삭제, `F2` 스마트 이름 변경, `qt-icon://` 아이콘 표시, 우클릭 `Windows 탐색기에서 보기` 실기 확인.
* **Phase 3**: PowerShell/CMD/Git Bash/WSL 쉘 드롭다운(`Ctrl+Shift+S`) 전환, 한글 출력 깨짐 없음, 탐색기 ↔ 유지 중인 터미널 전환 속도(≤50ms) 및 `keepAliveOnSwitch` 끄고 전환 시 프로세스 종료, `Ctrl+C` 쉘 인터럽트 / `Ctrl+Shift+C`/`V` 복붙, `Ctrl+Shift+B` 브로드캐스트(가시 터미널만 입력 + 패널별 `BC` 체크박스 제외) 실기 확인.
