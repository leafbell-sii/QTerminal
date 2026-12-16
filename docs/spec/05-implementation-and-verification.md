# 05. 구현 로드맵, 리팩터링 가드레일 및 검증 기준 (Slint Migration)

---

## 1. 목표 저장소 디렉토리 구조

```text
0_11_QTerminal/
├── Cargo.toml                           # Pure Rust 7-Crate Workspace 루트
├── AGENTS.md                            # 에이전트 작업 규칙 & 문서 라우팅
├── docs/
│   ├── SPEC.md                          # 마스터 명세 (v2.0-slint-spec)
│   ├── PROGRESS.md                      # 프로젝트 상태 스냅샷 (≤120줄)
│   ├── migration/
│   │   └── tauri-v0.2.1-parity-catalog.md  # v0.2.1 백업 패리티 체크리스트
│   ├── Problems/                        # Unsolved.md / Solved.md
│   └── spec/                            # 01~05 서브시스템 상세 명세
├── packaging/
│   └── nsis/                            # installer.nsi + hooks.nsh (데몬/헬퍼 종료 훅)
├── scripts/
│   ├── package-release.ps1              # 순수 Cargo 릴리즈 빌드 + Portable ZIP + NSIS
│   └── measure-nfr.ps1                  # 콜드 스타트 / 메모리 / 응답시간 벤치마크
└── crates/
    ├── qterminal-protocol/              # 공유 DTO, Wire Frame, AppError
    ├── qterminal-core/                  # 순수 도메인 서비스, Ports, layout/workspace/shortcuts/explorer_ui/terminal_ui
    ├── qterminal-infra/                 # Windows Win32/ConPTY/FS/Clipboard/OLE DnD/Icon/Git/Pipe 구현체
    ├── qterminal-term-ui/               # [신규] 헤드리스 alacritty_terminal + cosmic-text Dirty-Row 래스터라이저
    ├── qterminal-elevated-helper/       # 독립 UAC 상승 ConPTY 바이너리
    ├── qterminal-pty-daemon/            # 영속 PTY 데몬 & wt.exe --attach-console 브릿지
    └── qterminal-app/                   # [신규] Slint 네이티브 UI (qterminal.exe)
        ├── assets/{i18n,icons}/         # 한·영 JSON & 앱 아이콘
        ├── ui/                          # .slint 컴포넌트 슬라이스 (각 ≤350줄)
        └── src/                         # main, state, platform/winit_bridge, icon_bridge, controllers/*
```

---

## 2. 자동화 가드레일 (순수 Cargo 단일 게이트)

모든 Phase Exit Gate 및 커밋 전 아래 명령이 0 에러·0 경고로 통과해야 합니다:

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

* **아키텍처 경계 자동 테스트**: `crates/qterminal-core/tests/architecture_boundaries.rs`가 `qterminal-core/Cargo.toml`의 금지 의존성(`slint`, `winit`, `windows`, `portable-pty`, `notify`, `trash`, `alacritty_terminal`, `cosmic-text`)을 검증합니다.
* **응집도 기준**: 단일 `.rs` / `.slint` 파일 ≤350줄 및 단일 책임.
* **TDD 우선**: 순수 도메인(`qterminal-core`) 및 헤드리스 터미널(`qterminal-term-ui`) 로직은 UI 연결 전 단위 테스트 우선 통과.

---

## 3. Slint 마이그레이션 단계별 로드맵 (Phase 0 ~ Phase 7)

### Phase 0: 무손실 백업 & 패리티 카탈로그 추출 *(완료)*
* `v0.2.1` 커밋(`8d63fdd`), 태그 `v0.2.1-tauri-final`, 브랜치 `legacy/tauri-webview-v0.2.1` 동결.
* `i18n/{ko,en}.json`, `icons/*`, `packaging/nsis/hooks.nsh` 이관 및 `docs/migration/tauri-v0.2.1-parity-catalog.md` 작성.

### Phase 1: 클린 컷오버 & 문서 전면 개편 *(완료)*
* WebView2/Tauri/Node 파일 및 `ts-rs` 제거, `AGENTS.md`·`docs/SPEC.md`·`docs/spec/01..05.md`·`docs/PROGRESS.md` 전면 개편.
* **Exit Gate**: 기존 5개 백엔드 크레이트 `cargo test --workspace` + `cargo clippy` 0 경고 통과.

### Phase 2: 순수 앱 도메인 `qterminal-core` 승격 (TDD)
* `layout`(이진 트리, 3종 템플릿, Zoom, `compute_layout_rects`, 방향 포커스, `tab_label`), `workspace`, `shortcuts`(`PhysicalKey` 매처/충돌/오버라이드), `commands`(36개 `CommandId`), `explorer_ui`(`favorite_tree`, `pinned_items`, `dir_preferences`, `tree_model`, `drop_action`, `compact_format`, `markdown`, `text_search`, `grid_navigation`), `terminal_ui`(`broadcast`, `notifications`, `reconcile`, `session_tree`), `preset_snapshot`.
* **Exit Gate**: 전 모듈 단위 테스트 통과 + `cargo clippy` 0 경고.

### Phase 3: `qterminal-app` Slint 앱 셸 스파이크 & 플랫폼 브릿지
* `tokens.slint`, `main.slint`, `titlebar.slint`, `split_workspace.slint` (Flat-Slot + 분할선 드래그).
* `platform/winit_bridge.rs` (ScanCode ``Ctrl+` ``, 한글 IME, 프레임리스 드래그/리사이즈, `DroppedFile`, `WindowStateTracker`).
* **렌더러 실측 비교**: `renderer-skia` vs `renderer-femtovg-wgpu` (한글 13px 가독성, 메모리, 빌드 시간 비교 후 확정).
* **Exit Gate**: 빈 4/3/2분할 워크스페이스 실행, 분할선 드래그, 한/영 ``Ctrl+` `` 전환, 창 위치 복원 확인.

### Phase 4: 네이티브 터미널 엔진 (`qterminal-term-ui`) & 터미널 패널 통합
* `alacritty_terminal` + `cosmic-text` Dirty-Row RGBA 래스터라이저 + VT 키/마우스/선택/IME Preedit + 헤드리스 테스트/벤치마크.
* `TerminalPool`, `terminal_pane.slint`, `shell_menu_popover.slint`, `background_terminals_modal.slint`, `session_list_pane.slint`, OSC/TUI 타이틀, UAC, 영속 데몬/`↗ WT`, 브로드캐스트, 절전 방지.
* **Exit Gate**: 4개 동시 터미널, 한글 IME, TUI 타이틀(`agy`/`claude`/`nvim`), `↗ WT` 핸드오프 통과.

### Phase 5: 파일 탐색기 패널 & OS 통합
* `icon_bridge.rs` (`slint::Image` LRU), `file_table.slint` (가상 스크롤/3단계 반응형/Git 배지/핀/확장자 색상), `file_grid.slint`, `address_bar.slint`, `favorites_popover.slint`, `context_menu.slint`, `explorer_modals.slint`, `inline_file_viewer.slint`, `CF_HDROP`/양방향 DnD.
* **Exit Gate**: 10,000개 파일 폴더 `≤100ms`, 외부 탐색기 복붙/DnD, 인라인 뷰어·마크다운 프리뷰 통과.

### Phase 6: 워크스페이스 · 프리셋 · 커맨드 팔레트 · 설정
* `workspace_tab_bar.slint`, `command_palette_modal.slint`, `preset_editor_modal.slint`, `untrusted_startup_modal.slint`, `settings_modal.slint` (6개 탭 — `AboutSlint` 포함), `elevated_close_confirm_modal.slint`, 데스크톱 알림 클릭 포커스.
* **Exit Gate**: `tauri-v0.2.1-parity-catalog.md` 100% 체크 + v0.2.1 JSON 파일 무손실 로드 검증.

### Phase 7: 성능 계측, 패키징 & `v0.3.0` 릴리즈
* `measure-nfr.ps1` 실측 (콜드 스타트 ≤0.6s, 유휴 ≤60MB, 활성 ≤150MB; 필요 시 `wgpu` 터미널 렌더러 적용).
* `package-release.ps1` + `packaging/nsis/installer.nsi` + `hooks.nsh` (Portable `.zip` & NSIS `.exe`).
* **Exit Gate**: 전체 NFR 합격, `cargo test`/`clippy` 통과, 릴리즈 아티팩트 수동 스모크 테스트 완료.
