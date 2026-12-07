# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 0 완료** → **Phase 1 착수 준비 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0 스캐폴드 및 문서 미커밋 상태
* **최근 Exit Gate**: Phase 0 통과 (2026-12-07)
  * `cargo test --workspace`: 11 passed (5 crates 전체)
  * `cargo clippy --workspace --all-targets -- -D warnings`: 경고 0건 통과
  * `pnpm sync:contracts` (`ts-rs` → `src/contracts/generated/` + `tsc --noEmit`): 통과
  * `pnpm lint` (ESLint 경계 규칙 3종 위반 차단 실측 포함): 통과
  * `pnpm typecheck` / `pnpm test` (Vitest 7 passed): 통과
  * `pnpm tauri build --debug --no-bundle`: `target/debug/qterminal.exe` 빌드 성공

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [ ] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [ ] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [ ] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [ ] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [ ] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [ ] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. *(선택)* Phase 0 완료 시점 스냅샷 커밋.
2. **Phase 1** 실행 (`docs/spec/01-architecture.md`, `docs/spec/04-ui-layouts-presets-shortcuts.md` 참조):
   * `src/domain/layout/`: `LayoutNode` 이진 분할 트리 연산(분할/비율 클램프 `[0.15, 0.85]`/5종 템플릿/Zoom/`findNeighborInDirection`) + 순수 단위 테스트.
   * `src/domain/shortcuts/`: `KeyboardEvent.code` 기반 파서, 컨텍스트 우선순위(`modal > global > explorer|terminal|input`), 한글 IME(`isComposing`, `keyCode===229`, `Lang1`/`Lang2`) 보호, `Ctrl+C` 등 터미널 통과, 충돌 탐지기 + 단위 테스트.
   * `src/stores/layoutStore.ts`, `src/app/commandRegistry.ts`, `src/app/keybindingRouter.ts` 연결.
   * `src/features/layout/`: `SplitTreeRenderer`, 드래그 분할선(더블클릭 0.5 복원), `PaneContainer`(활성 `2px --border-focus`, 26px 탭 바, ≤30px 헤더), Zoom 토글 UI.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회가 제한되어 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo` 실행으로 오프라인/샌드박스 빌드 가능.
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용 구현 완료 (`tauri.conf.json` `windows: []`, `identifier: "com.qterminal.desktop"`).
* **NSIS 번들러 오프라인 주의**: `pnpm tauri build --debug`는 최초 1회 GitHub에서 `nsis-3.13.zip` 다운로드를 시도함 → 오프라인 개발 검증은 `--no-bundle` 사용, Phase 6 패키징 시 온라인 NSIS 캐시 필요.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* *(Phase 1 진입 후 한글 103/106 키보드 IME 조합 중 단축키 및 `Ctrl + \`` 전환 수동 스모크 등록 예정)*
