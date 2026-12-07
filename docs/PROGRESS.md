# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 1 완료** → **Phase 2 착수 준비 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0~1 구현 미커밋 상태
* **최근 Exit Gate**: Phase 1 통과 (2026-12-07)
  * `cargo test --workspace`: 11 passed (5 crates 전체)
  * `cargo clippy --workspace --all-targets -- -D warnings`: 경고 0건 통과
  * `pnpm sync:contracts` (`ts-rs` → `src/contracts/generated/` + `tsc --noEmit`): 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 통과
  * `pnpm typecheck` / `pnpm build`: 통과
  * `pnpm test` (Vitest 5 files / 29 passed — `layout` 9, `shortcuts` 9, `layoutStore` 4, `i18n` 5, `health` 2): 통과

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [x] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [ ] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [ ] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [ ] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [ ] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [ ] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. *(선택)* Phase 0~1 스냅샷 커밋.
2. **Phase 2** 실행 (`docs/spec/02-contracts-and-schemas.md`, `docs/spec/03-explorer-and-terminal.md` 참조):
   * `qterminal-protocol`: `FileEntry`, `DriveInfo`, `ConflictPolicy`, `BatchOpResult`, `ClipboardFileEffect`, `FsWatchEvent` 등 탐색기 DTO + `ts-rs` export 추가.
   * `qterminal-core`: `FileSystemPort`, `ClipboardPort`, `WatcherPort`, `IconPort`, `ExplorerService`, `FileColorMatcher`, 자연수 정렬 + 순수 단위 테스트.
   * `qterminal-infra`: `FsAdapter`, `WinClipboardAdapter` (`CF_HDROP` + `Preferred DropEffect`), `TrashAdapter`, `WatcherAdapter` (100ms 디바운스 + 삭제/이동 전 핸들 해제), `IconCacheAdapter` (`SHGetFileInfoW` + `DestroyIcon` + 512 LRU).
   * `src-tauri` + `src/features/explorer/`: `explorer_*` IPC 커맨드, `qt-icon://` 프로토콜, `@tanstack/react-virtual` 24px 파일 테이블·주소창·드라이브 바·인라인 필터·`F2`·컨텍스트 메뉴 연결.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회가 제한되어 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo` 실행으로 오프라인/샌드박스 빌드 가능.
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용 구현 완료.
* **NSIS 번들러 오프라인 주의**: 오프라인 개발 검증은 `pnpm tauri build --debug --no-bundle` 사용, Phase 6 패키징 시 온라인 NSIS 캐시 필요.
* **CommandBus 위치**: ESLint `boundaries/element-types`에서 `features/*`의 `app/*` 임포트를 금지하므로, 순수 `CommandBus` (`commandBus`, `dispatchCommand`)를 `src/domain/commands/commandBus.ts`에 배치하고 `src/app/commandRegistry.ts`에서 핸들러를 등록함.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Phase 1**: 한글 103/106 키보드에서 IME 한글 조합 중 단축키 오작동 없음, `Lang1`/`Lang2` 통과, ``Ctrl + ` `` 모드 전환, `Ctrl+Alt+1~4` / `Ctrl+Alt+Arrows` 포커스 이동, `Ctrl+Shift+Enter` Zoom 복원, 분할선 드래그 및 더블클릭(0.5 복원) 실기 확인.
