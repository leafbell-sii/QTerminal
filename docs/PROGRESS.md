# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 2 완료** → **Phase 3 착수 준비 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0~2 구현 미커밋 상태
* **최근 Exit Gate**: Phase 2 통과 (2026-12-07)
  * `cargo test --workspace`: 42 passed (5 crates 전체 — `qterminal-infra` 통합 테스트 4건 포함: CRUD/충돌/감시 중 폴더 삭제·이름변경/실제 Win32 아이콘 PNG 추출/드라이브 열거)
  * `cargo clippy --workspace --all-targets -- -D warnings`: 경고 0건 통과
  * `pnpm sync:contracts` (`ts-rs` 19 bindings → `src/contracts/generated/` + `tsc --noEmit`): 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm typecheck` / `pnpm build`: 통과
  * `pnpm test` (Vitest 6 files / 35 passed — `explorer` 6 [10,000건 정렬·필터 <100ms 포함], `layout` 9, `shortcuts` 9, `layoutStore` 4, `i18n` 5, `health` 2): 통과

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [x] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [x] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [ ] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [ ] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [ ] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [ ] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. *(선택)* Phase 0~2 스냅샷 커밋.
2. **Phase 3** 실행 (`docs/spec/02-contracts-and-schemas.md`, `docs/spec/03-explorer-and-terminal.md` 참조):
   * `qterminal-protocol`: `ShellKind`, `ShellProfile`, `TerminalSpawnRequest`, `PtyStreamEvent` DTO + `ts-rs` export 추가.
   * `qterminal-core`: `PtyTransportPort`, `ShellDiscoveryPort`, `TerminalManager`, 멀티바이트 UTF-8 청크 경계 보존 로직 + 단위 테스트.
   * `qterminal-infra`: `ShellDiscoveryAdapter` (`pwsh`/`winps`/`cmd`/`git-bash`/WSL 레지스트리), `LocalConPtyTransport` (`portable-pty`, 16ms/16KB 배칭).
   * `src-tauri` + `src/features/terminal/`: `shell_list_profiles` / `terminal_*` 커맨드 + `Channel<PtyStreamEvent>`, `@xterm/xterm` + `@xterm/addon-webgl` (`TerminalInstancePool`, 가시 최대 4개 WebGL 예산, 숨김 시 `dispose`), 쉘 드롭다운, Broadcast 입력 연결.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회가 제한되어 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo` 실행으로 오프라인/샌드박스 빌드 가능.
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용 구현 완료.
* **NSIS 번들러 오프라인 주의**: 오프라인 개발 검증은 `pnpm tauri build --debug --no-bundle` 사용, Phase 6 패키징 시 온라인 NSIS 캐시 필요.
* **FE 계층 주입 패턴**: `features/layout` ↔ `features/explorer` 간 직접 임포트를 금지하는 ESLint 경계를 유지하기 위해 `App.tsx`에서 `renderPaneBody` prop 주입 및 `src/shared/backend/`의 `BackendProvider`/`useBackendApi` 사용.
* **아이콘 키 (`file:<path>`)**: `.exe`/`.lnk`/`.ico` 개별 아이콘은 `iconKey = "file:<path>"`를 URL 인코딩해 `qt-icon://`으로 조회하고 `IconCacheAdapter`에서 512 LRU 캐시 + RAII `DestroyIcon` 적용.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Phase 1**: 한글 103/106 키보드에서 IME 한글 조합 중 단축키 오작동 없음, `Lang1`/`Lang2` 통과, ``Ctrl + ` `` 모드 전환, `Ctrl+Alt+1~4` / `Ctrl+Alt+Arrows` 포커스 이동, `Ctrl+Shift+Enter` Zoom 복원, 분할선 드래그 및 더블클릭(0.5 복원) 실기 확인.
* **Phase 2**: 외부 Windows 탐색기 ↔ QTerminal 간 `Ctrl+C`/`Ctrl+X`/`Ctrl+V`(`CF_HDROP` + `Preferred DropEffect`) 양방향 복붙, `Delete` 휴지통 이동 / `Shift+Delete` 영구 삭제, `F2` 스마트 이름 변경, `qt-icon://` 아이콘 표시, 우클릭 `Windows 탐색기에서 보기` 실기 확인.
