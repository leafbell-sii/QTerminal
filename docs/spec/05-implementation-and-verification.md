# 05. 에이전트 구현 로드맵, 리팩터링 가드레일 및 검증 기준

> 본 문서는 AI 코딩 에이전트가 QTerminal을 단계별로 자율 구현·검증하기 위한 저장소 스캐폴드, 자동화된 아키텍처 강제 규칙, Phase 0~6 마일스톤 및 합격 기준을 정의합니다.

---

## 1. 목표 저장소 디렉토리 구조

```text
0_11_QTerminal/
├── Cargo.toml                         # Rust Workspace 루트 (5개 멤버 정의)
├── package.json                       # pnpm 워크스페이스 스크립트 (lint/typecheck/test/sync:contracts)
├── eslint.config.js                   # 프론트엔드 아키텍처 경계 강제 규칙 포함
├── tsconfig.json                      # strict: true, noUncheckedIndexedAccess: true
├── docs/
│   ├── SPEC.md                        # 마스터 명세 인덱스
│   ├── PROGRESS.md                    # 프로젝트 진행 상태 스냅샷 (≤120줄)
│   ├── Problems/                      # 문제 저장소 (버그/이슈 추적)
│   │   ├── Unsolved.md                # 미해결 문제 백로그 (해결 시 삭제)
│   │   └── Solved.md                  # 해결 완료 문제 아카이브
│   └── spec/                          # 01~05 서브시스템 상세 명세
├── crates/
│   ├── qterminal-protocol/            # 공유 DTO, Wire Frame, AppError, ts-rs 내보내기
│   ├── qterminal-core/                # 순수 도메인 서비스, Ports(Traits), OSC/이스케이프/마이그레이션
│   ├── qterminal-infra/               # Win32/ConPTY/FS/Clipboard/Watcher/Pipe/Storage 구현체
│   └── qterminal-elevated-helper/     # 독립 UAC 상승 ConPTY 호스트 바이너리
├── src-tauri/                         # 얇은 Tauri v2 Composition Root & IPC 래퍼
│   ├── tauri.conf.json                # NSIS + sidecar(qterminal-elevated-helper) 번들 설정
│   └── src/
│       ├── main.rs                    # 앱 부트스트랩 + WebView2 가속키 차단
│       ├── state.rs                   # AppState DI 조립
│       ├── commands/                  # 도메인별 얇은 #[tauri::command] 핸들러 (≤25줄/함수)
│       └── protocol_icon.rs           # qt-icon:// 커스텀 프로토콜 핸들러
└── src/                               # React + TypeScript 프론트엔드
    ├── contracts/
    │   ├── generated/                 # [자동생성] ts-rs 출력물
    │   └── backendApi.ts
    ├── adapters/tauri/                # @tauri-apps/* 유일 허용 구역
    ├── domain/                        # 순수 TS (layout, shortcuts, commands, explorer, terminal)
    ├── stores/                        # Zustand Bounded Context 슬라이스
    ├── app/                           # App.tsx, commandRegistry, keybindingRouter, eventBridge
    ├── features/                      # layout, explorer, terminal, presets, command-palette, settings
    └── shared/                        # ui, i18n, styles, utils
```

---

## 2. 리팩터링 자동화 가드레일 (Phase 0에서 즉시 구축)

에이전트는 코드 작성 중 아래 5가지 자동 검증 장치를 항상 녹색으로 유지해야 합니다.

1. **Rust 워크스페이스 계층 차단**:
   * `crates/qterminal-core/Cargo.toml`에는 `tauri`, `windows`, `portable-pty`, `notify`, `trash`를 절대 추가하지 않습니다.
   * 모든 Phase 종료 시 `cargo clippy --workspace --all-targets -- -D warnings` 통과 필수.
2. **ESLint 경계 규칙 (`eslint.config.js`)**:
   * `no-restricted-imports` 또는 `eslint-plugin-boundaries`로 다음을 컴파일/린트 에러 처리:
     * `src/adapters/tauri/**` 외부에서 `@tauri-apps/*` 임포트 금지.
     * `src/domain/**` 내부에서 `react`, `zustand`, `src/stores/*`, `src/features/*`, `src/adapters/*` 임포트 금지.
     * `src/features/<A>/**`에서 `src/features/<B>/<internal>` 직접 임포트 금지 (`index.ts`만 허용).
     * `src/contracts/generated/**` 수동 편집 금지.
3. **Rust ↔ TS 계약 동기화 스크립트 (`pnpm sync:contracts`)**:
   * `cargo test -p qterminal-protocol export_bindings` 실행으로 `src/contracts/generated/*.ts`를 재생성한 뒤 `pnpm typecheck`를 수행합니다. 백엔드 DTO 리팩터링 시 프론트엔드 누락 지점이 즉시 컴파일 에러로 드러납니다.
4. **함수/모듈 응집도 기준**:
   * `src-tauri/src/commands/*`의 Tauri 핸들러는 도메인 분기 없이 `AppState` 서비스 호출만 수행합니다(함수당 25줄 이내 권장).
   * 단일 파일이 350줄을 초과하거나 두 개 이상의 책임을 겸하면, 다음 기능 추가 전 먼저 모듈을 분리합니다.
5. **순수 도메인 우선 테스트 (TDD 지향)**:
   * 레이아웃 분할 트리, 방향 포커스, ScanCode 매처/충돌 탐지, OSC 파서, WSL 경로 변환, 4종 쉘 경로 이스케이프, 확장자 색상 매칭, 스키마 마이그레이션은 UI/OS에 붙이기 전에 순수 단위 테스트를 먼저 통과시킵니다.

---

## 3. 단계별 구현 로드맵 (Phase 0 ~ Phase 6)

각 Phase는 **Exit Gate(완료 검증 조건)**를 모두 통과한 뒤 다음 Phase로 진행합니다.

### Phase 0: 워크스페이스 스캐폴드 & 가드레일 구축
* **작업**:
  * 루트 `Cargo.toml` 5개 크레이트 생성 + Tauri v2 + React/TS/Vite/Zustand/Vitest 초기 세팅.
  * `qterminal-protocol`에 `AppError` 및 `ts-rs` export 테스트 구축 (`pnpm sync:contracts`).
  * `eslint.config.js` 계층 경계 규칙 + `tsconfig.json` strict 설정.
  * `src-tauri`에 Release 빌드 WebView2 브라우저 단축키 차단 설정(`AreBrowserAcceleratorKeysEnabled(false)`).
  * `src/shared/styles/tokens.css` (다크/라이트) 및 `src/shared/i18n/` (`ko`/`en` 타입 안전 구조) 스캐폴드.
* **Exit Gate**: `cargo test --workspace`, `cargo clippy --workspace -- -D warnings`, `pnpm sync:contracts`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm tauri build --debug` 전부 성공.

### Phase 1: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* **작업**:
  * `src/domain/layout/`: `LayoutNode` 연산(분할, 비율 조정, 5개 템플릿, Zoom, 정규화 사각형 기반 방향 이웃 탐색 `findNeighborInDirection`).
  * `src/domain/shortcuts/`: `KeyboardEvent.code` 기반 파서, 컨텍스트 우선순위 라우터(`modal > global > explorer|terminal|input`), 한글 IME(`isComposing`, `Lang1`/`Lang2`) 보호, 충돌 탐지기.
  * `src/app/commandRegistry.ts` & `keybindingRouter.ts` 연결.
  * `src/features/layout/`: `SplitTreeRenderer`, 드래그 분할선, `PaneContainer` (활성 포커스 테두리, 26px 탭 바, ≤30px 1줄 헤더), Zoom 토글.
* **Exit Gate**:
  * `src/domain/layout` 및 `src/domain/shortcuts` 단위 테스트 100% 통과 (한글 IME 조합 중 통과, `Ctrl+C` 터미널 통과, ``Ctrl+` ``·`Ctrl+Alt+1~4`·`Ctrl+Alt+Arrows`·`Ctrl+Shift+Enter/T/W` 검증 포함).
  * 4분할/비대칭 3분할/2분할 전환 및 Zoom 복원이 상태 손실 없이 동작.

### Phase 2: 파일 탐색기 엔진 & Windows OS 통합
* **작업**:
  * `qterminal-core`: `FileSystemPort`, `ClipboardPort`, `WatcherPort`, `IconPort`, `ExplorerService`, `FileColorMatcher`, 자연수 정렬.
  * `qterminal-infra`: `FsAdapter`, `WinClipboardAdapter`(`CF_HDROP` + `Preferred DropEffect`), `TrashAdapter`, `WatcherAdapter`(100ms 디바운스 + 삭제/이동 전 핸들 자동 해제), `IconCacheAdapter`(`SHGetFileInfoW` + `DestroyIcon` + 512 LRU).
  * `src-tauri`: `explorer_*` 커맨드 + `qt-icon://` 커스텀 프로토콜.
  * `src/features/explorer/`: `@tanstack/react-virtual` 파일 테이블(24px 컴팩트 행, 확장자 색상), 주소창 브레드크럼/직접입력, 드라이브/즐겨찾기 바, 인라인 필터, `F2` 스마트 이름변경, 충돌 모달, 커스텀 컨텍스트 메뉴(`Windows 탐색기에서 보기` 포함).
* **Exit Gate**:
  * Rust 통합 테스트: tempdir 기반 복사/이동/이름변경/휴지통/감시 중 폴더 삭제 시 핸들 잠금 미발생 확인.
  * 10,000개 파일 가상 디렉토리 렌더 성능 ≤ 100ms 확인.
  * 외부 Windows 탐색기와 `Ctrl+C`/`Ctrl+V` 양방향 복붙 정상 동작.

### Phase 3: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` 풀 · Broadcast
* **작업**:
  * `qterminal-infra`: `ShellDiscoveryAdapter`(pwsh/winps/cmd/git-bash/WSL 레지스트리), `LocalConPtyTransport`(16ms/16KB 배칭 + UTF-8 멀티바이트 경계 보존).
  * `qterminal-core`: `TerminalManager`(세션 레지스트리, 멀티 세션 write/Broadcast).
  * `src-tauri`: `terminal_*` / `shell_*` 커맨드 + `Channel<PtyStreamEvent>`.
  * `src/features/terminal/`: `TerminalInstancePool`(React 언마운트 독립), WebGL 컨텍스트 예산 관리(가시 최대 4개, 숨김 시 `dispose`), 탐색기 ↔ 터미널 전환(``Ctrl+` ``), 세션 유지/종료 정책 & 녹색 실행 점, 쉘 선택 드롭다운(`Ctrl+Shift+S`), `Ctrl+Shift+C/V`, Broadcast 모드(`Ctrl+Shift+B`) 및 상단 경고 배너.
* **Exit Gate**:
  * Rust 단위 테스트: 멀티바이트 UTF-8 청크 분할 무결성, 쉘 커맨드 빌더 검증.
  * PowerShell & CMD 실제 기동/입력/출력/리사이즈/종료 통합 테스트 통과.
  * 탐색기 ↔ 유지 중인 터미널 전환 ≤ 50ms 및 숨김 전환 시 WebGL 컨텍스트 해제 검증.

### Phase 4: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper
* **작업**:
  * `qterminal-core`: `OscStreamParser`(청크 경계 분할 대응 OSC 9;9 / OSC 7 / OSC 133), `WslPathTranslator`, `PathEscapeEngine`(4종 쉘), 동기화 에코 억제 로직.
  * `qterminal-infra`: 비침습 쉘 init 스크립트 생성(`ps1`/`bash`/`wsl`/`cmd`), `ElevatedPipeTransport`(ACL 제한 Named Pipe 서버 + `ShellExecuteExW("runas")` + SID/Elevation 검증).
  * `crates/qterminal-elevated-helper`: 독립 상승 ConPTY 바이너리 + 부모 PID 워치독.
  * 프론트엔드: 동기화 잠금(`Ctrl+Shift+L`), 포그라운드 실행 중(`OSC 133`) 대기 배지, 내부/외부 드래그앤드롭 경로 자동 이스케이프 삽입, 관리자 쉘 방패 배지 및 UAC 거부(`UAC_CANCELLED`) 처리.
* **Exit Gate**:
  * 순수 단위 테스트: OSC 분할 청크 파싱, WSL 양방향 경로 변환, 4종 쉘 경로 이스케이프(공백/작은따옴표/특수문자/한글) 100% 통과.
  * Named Pipe 프레이밍 및 부모 종료 시 헬퍼 자동 종료(워치독) 통합 테스트 통과.
  * UAC 실행/취소 및 일반 권한 유지 상태의 외부 탐색기→QTerminal 드래그앤드롭 동작 확인.

### Phase 5: 프리셋 · 외부 프로그램 · 설정 UI · 영속 저장소
* **작업**:
  * `qterminal-infra`: `JsonStorageAdapter`(원자적 쓰기, `portable` 플래그 탐지), `ProcessManagerAdapter`(실행/PID 추적/중복방지/`WM_CLOSE` 정상종료/강제종료).
  * `qterminal-core`: `SchemaMigrator`(v1 기반 마이그레이션 프레임워크 + `.bak` 백업), `PresetService`(템플릿 변수 `${pane-1.path}` 치환).
  * 프론트엔드: 프리셋 저장/불러오기/편집 모달, 미신뢰 시작 명령어 승인 모달, 외부 프로그램 N개 편집기, 커맨드 팔레트(`Ctrl+Shift+P`), 설정 UI(테마/밀도/폰트/한·영 i18n/커스텀 쉘 프로필/확장자 색상 편집기/단축키 리매핑+충돌 탐지), `session.json` 자동 저장/복원.
* **Exit Gate**:
  * Rust 단위 테스트: 원자적 쓰기, 포터블 경로 분기, 스키마 마이그레이션 체인, 템플릿 변수 치환, 더미 프로세스 실행·정상종료·강제종료 테스트 통과.
  * `ko.json` ↔ `en.json` 키 일치 컴파일 검증 + 단축키 충돌 탐지 UI 테스트 통과.

### Phase 6: 성능 하드닝 · 패키징 · 최종 검증
* **작업**:
  * NFR 측정 스크립트 실행 및 병목 프로파일링(필요 시 가상 스크롤/배칭/캐시 튜닝).
  * `tauri.conf.json`에 `qterminal-elevated-helper.exe` 사이드카 번들 구성, NSIS 설치본(`.exe`) 및 포터블 패키지(`.zip`) 빌드 검증.
  * 크래시 격리 테스트(단일 쉘 강제 종료, Elevated Helper 강제 종료, 감시 폴더 외부 삭제 시 앱 본체 정상 유지).
* **Exit Gate**: 아래 최종 검증 매트릭스 전 항목 통과.

---

## 4. 최종 자동/수동 검증 매트릭스

| 카테고리 | 검증 항목 | 합격 기준 | 검증 방식 |
| :--- | :--- | :--- | :---: |
| **아키텍처** | 계층 의존성 위반 0건 | `cargo clippy -D warnings` + `pnpm lint` + `pnpm typecheck` 통과 | 자동 |
| **계약 동기화** | Rust ↔ TS DTO 100% 일치 | `pnpm sync:contracts` 실행 후 git diff 없음 | 자동 |
| **단축키/IME** | 한글 IME 상태에서 ``Ctrl+` `` 외 11종 정상 동작, 터미널 `Ctrl+C` 통과 | 단위 테스트 + 수동 한글 입력 스모크 | 자동+수동 |
| **탐색기** | 10,000개 항목 폴더 렌더 ≤ 100ms, 감시 중 폴더 삭제 무오류 | 벤치마크 + Rust 통합 테스트 | 자동 |
| **클립보드** | Windows 탐색기 ↔ QTerminal 파일 복붙 | `CF_HDROP` 왕복 테스트 | 수동+통합 |
| **양방향 동기화** | PowerShell/CMD/Git Bash/WSL `cd` 반영 + `vim`/서버 실행 중 `cd` 미주입 | OSC 단위 테스트 + 쉘 스모크 | 자동+수동 |
| **UAC 헬퍼** | 관리자 터미널 패널 내 임베드 + 드래그앤드롭 유지 + 본체 종료 시 헬퍼 자동 종료 | 워치독 통합 테스트 + 수동 UAC 스모크 | 자동+수동 |
| **프리셋** | 레이아웃+탭+시작명령+외부앱 N개 저장/복원 + 전환 시 `keep`/`close_graceful`/`terminate` | Rust/Vitest 통합 테스트 | 자동 |
| **리소스 NFR** | 콜드 스타트 ≤ 1.5초, 유휴 ≤ 150MB, 4터미널 활성 ≤ 300MB, 모드 전환 ≤ 50ms | Windows 릴리즈 빌드 실측 | 자동+계측 |
| **비목표 준수** | 탐색기-터미널 연결 색깔 뱃지 없음, 사용자 dotfile 미수정 | 코드 리뷰 + 테스트 | 자동+리뷰 |

---

## 5. 문제 저장소(`docs/Problems/`) 기반 이슈 처리 워크플로우

Phase 구현 이후 또는 사용 중 발견되는 버그·개선 이슈는 `docs/Problems/` 저장소를 단일 진실 원천으로 관리합니다.

| 단계 | 수행 작업 | 산출물 / 게이트 |
| :--- | :--- | :--- |
| **1. 접수 및 중복 확인** | 프롬프트로 문제 건의 시 `docs/Problems/Unsolved.md`의 `## 본문`에서 기존 등록 여부를 확인하고, 미등록 건이면 정의된 형식(`date`, `content`, `goal`)으로 추가 | `docs/Problems/Unsolved.md` |
| **2. 수정 및 회귀 검증** | 계층 경계·350줄 가드레일을 준수해 수정하고, 재발 방지 테스트 추가 후 전체 Exit Gate(`cargo test`, `cargo clippy -D warnings`, `pnpm sync:contracts`, `pnpm lint`, `pnpm typecheck`, `pnpm test`) 통과 | 코드 + 회귀 테스트 녹색 |
| **3. 명세 동기화 (필요 시)** | 동작 계약·DTO·아키텍처 변경이 수반되면 해당 `docs/spec/01..05.md`를 함께 갱신 (Spec Drift 방지) | `docs/spec/01..05.md` |
| **4. 해결 이관 및 정리** | `docs/Problems/Solved.md`에 발견일·해결일, 원인/조치, `goal` 각 항목 충족 여부, 완료 기준 외 추가 기능을 기록(해결 방식에 따라 문제 N개 병합·분리 허용)한 뒤 `docs/Problems/Unsolved.md`에서 삭제 | `Solved.md` 추가 + `Unsolved.md` 삭제 |
| **5. 스냅샷 반영 (필요 시)** | 릴리즈 마일스톤 진행이나 재발견 비용이 큰 구현 함정이 생기면 `docs/PROGRESS.md` 스냅샷(≤120줄) 갱신 (개별 버그 상세 중복 기재 금지) | `docs/PROGRESS.md` |
