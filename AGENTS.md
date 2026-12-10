# QTerminal Agent Guide (`AGENTS.md`)

> **프로젝트**: **QTerminal** — Windows 10/11 (x64) 전용 Q-Dir 4분할 파일 탐색기 + 인라인 터미널 워크스페이스
> **스택**: Tauri v2 (Rust 5-crate Workspace) + React + TypeScript + Zustand + `xterm.js`

---

## 1. 세션 시작 프로토콜 & 문서 라우팅 (토큰 절약 핵심)

**절대 `docs/spec/*.md` 전체를 한꺼번에 읽지 마세요.** 새 세션이나 작업 전환 시 아래 순서만 따릅니다.

1. 먼저 [docs/PROGRESS.md](docs/PROGRESS.md)만 읽어 현재 Phase, 다음 작업, 알려진 함정(Delta)을 확인합니다.
2. 버그 수정·문제 건의·유지보수 작업 시 [docs/Problems/Unsolved.md](docs/Problems/Unsolved.md)의 `## 본문`을 함께 확인합니다. (`docs/Problems/Solved.md`는 누적 아카이브이므로 세션 시작 시 읽지 않고, 해결 기록 추가나 과거 회귀 추적 시에만 선택적으로 열람합니다.)
3. 아래 라우팅 표에서 **현재 작업에 해당하는 1~2개 명세 문서만** 선택적으로 읽습니다.

| 작업 영역 | 필독 문서 |
| :--- | :--- |
| 제품 비전, ADR(D1~D8), NFR 수치, 비목표 확인 | `docs/SPEC.md` |
| Rust/FE 계층 경계, Port Trait, Command Bus, 레이아웃 모델 | `docs/spec/01-architecture.md` |
| `qterminal-protocol` DTO, IPC 커맨드, `AppError`, JSON 스키마 | `docs/spec/02-contracts-and-schemas.md` |
| 탐색기(가상스크롤/`CF_HDROP`/아이콘/감시), ConPTY/`xterm.js`, OSC 동기화, UAC Helper, DnD | `docs/spec/03-explorer-and-terminal.md` |
| 분할 트리 레이아웃, 탭, 디자인 토큰, 프리셋/외부앱, 단축키/한글 IME, i18n | `docs/spec/04-ui-layouts-presets-shortcuts.md` |
| 디렉토리 스캐폴드, Phase 0~6 작업 목록, Exit Gate & 검증 매트릭스 | `docs/spec/05-implementation-and-verification.md` |
| 버그 리포트·미해결 이슈 확인/등록 및 해결 이력 기록 | `docs/Problems/Unsolved.md`, `docs/Problems/Solved.md` |

---

## 2. 절대 불변식 & 비목표 (Hard Rules)

### 명시적 비목표 (추가 금지)
1. **탐색기↔터미널 연결 색깔 뱃지 금지** (파일 확장자/종류별 색상 구분은 포함).
2. **크로스플랫폼(macOS/Linux) 추상화 금지** — Windows 10/11 (x64) 전용.
3. **v1 제외**: 외부 앱 `HWND` 창 좌표 이동 금지, 네이티브 COM `IContextMenu` 직접 임베드 금지.
4. **사용자 쉘 dotfile 영구 수정 금지**: `$PROFILE`, `.bashrc`, `.zshrc`를 수정하지 않고 세션 인자/임시 부트스트랩만 사용.

### 핵심 동작 불변식
* **탐색기 ↔ 터미널 전환 단축키**: 반드시 ``Ctrl + ` `` (`Control+Backquote`).
* **단축키 & IME**: `KeyboardEvent.code`(ScanCode) 기준 매칭, 한글 IME(`isComposing`, `Lang1`/`Lang2`) 보호, 터미널 포커스 시 `Ctrl+C` 등 쉘 시그널 가로채기 금지.
* **UAC 관리자 쉘**: 본체는 일반(Medium) 권한을 유지(드래그앤드롭 UIPI 보존)하고 `qterminal-elevated-helper` + ACL 보호 Named Pipe로 임베드. CLI 인자로 비밀 토큰 전달 금지(클라이언트 PID/User SID/Elevation/이미지 경로 검증).
* **`xterm.js` 수명**: React 리렌더/언마운트와 분리된 `TerminalInstancePool`이 인스턴스와 DOM을 소유.

---

## 3. 아키텍처 & 리팩터링 가드레일

### Rust Cargo Workspace (단방향 DAG — 컴파일 타임 격리)
* `qterminal-protocol`: 공유 DTO, Wire Frame, `AppError`, `ts-rs` 내보내기 전용. (OS/UI/비즈니스 로직 금지)
* `qterminal-core`: 순수 도메인 서비스 & Port Trait. **`qterminal-protocol`만 의존** (`tauri`, `windows`, `portable-pty`, `notify`, `trash` **절대 금지**).
* `qterminal-infra`: `qterminal-core` Port의 Windows 실제 구현체 (`tauri` 의존 금지).
* `qterminal-elevated-helper`: 초경량 독립 UAC ConPTY 바이너리 (`qterminal-protocol`만 의존).
* `src-tauri`: 얇은 Composition Root & IPC 래퍼 (`src/commands/*` 핸들러당 25줄 이내 권장, 도메인 분기 금지).

### Frontend (Feature-Sliced + Hexagonal — ESLint 강제)
* `@tauri-apps/*` 임포트는 `src/adapters/tauri/**` **단독 허용**.
* `src/domain/**`는 순수 TS (`react`, `zustand`, `src/stores/*`, `src/features/*`, `src/adapters/*` 임포트 금지).
* `src/features/<A>`에서 `src/features/<B>` 내부 파일 직접 임포트 금지 (`index.ts` 또는 `CommandBus`/`stores` 경유).
* `src/contracts/generated/**` 수동 편집 금지 — `qterminal-protocol` 수정 후 반드시 `pnpm sync:contracts` 실행.

### 응집도 & 테스트 우선
* 단일 파일이 **350줄 초과** 또는 **2개 이상 책임**을 겸하면 다음 기능 추가 전 모듈 분리.
* 순수 도메인 로직(레이아웃 트리, ScanCode 매처/충돌 탐지, OSC 파서, WSL 경로 변환, 4종 쉘 경로 이스케이프, 확장자 색상 매칭, 스키마 마이그레이션)은 UI/OS 연결 전 단위 테스트를 먼저 통과시킴.

---

## 4. 개발 환경 & 검증 게이트

* **셸 환경**: Windows PowerShell 5.1 (`&&`/`||` 대신 `;` 및 `$LASTEXITCODE` 확인, POSIX 유틸리티/플래그 가정 금지).
* **Phase Exit Gate 표준 검증 명령** (커밋 및 Phase 전환 전 전부 녹색 필수):

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
pnpm sync:contracts
pnpm lint
pnpm typecheck
pnpm test
```

* 통합/패키징 확인이 필요한 Phase(0, 6 등)에서는 `pnpm tauri build --debug` (또는 릴리즈 빌드) 추가 검증.

---

## 5. 상태 기록, 문제 저장소 & 세션 핸드오프 규칙

토큰 효율성과 추적 정확도를 위해 기록은 **프로젝트 상태 스냅샷(`docs/PROGRESS.md`)**과 **문제 저장소(`docs/Problems/`)**로 역할을 분리합니다.

### 5.1 프로젝트 상태 스냅샷 (`docs/PROGRESS.md`)
* **작성 방식**: append-only 일기가 아니라 **덮어쓰기(Snapshot)** 방식으로 관리하며, **항상 120줄 이하**를 유지합니다.
* **갱신 시점**:
  1. Phase 또는 서브마일스톤의 Exit Gate 통과 직후
  2. 세션 종료/분리 또는 `/compact` 직전
  3. 명세에 없던 Windows API/툴체인 함정이나 트레이드오프를 발견한 시점
* **기록할 내용 (High-Signal Only)**:
  * 현재 Phase/버전, 기준 Git 커밋, 로드맵 체크리스트
  * 다음 세션에서 바로 착수할 구체적 작업(3~5줄; 미해결 버그 상세는 중복 기재하지 않고 `docs/Problems/Unsolved.md` 참조)
  * 최근 Exit Gate 검증 결과 요약
  * **명세 대비 Delta / 재발견 비용이 큰 구현 함정** (최대 10줄; 해결되거나 명세에 반영되면 즉시 삭제)
  * 사용자 수동 확인 대기 항목 (한글 IME, UAC 프롬프트, 외부 탐색기 `CF_HDROP` 등)
* **기록 금지 (토큰 낭비 방지)**:
  * 시간순 작업 일기("먼저 A 시도 → 에러 B → 수정 C"), 개별 버그 상세 중복 기재
  * 수정한 파일 전체 목록 나열 (`git log`/`git status`가 진실 원천)
  * 빌드/테스트 로그 전문이나 `docs/SPEC.md` 내용 재요약
* **Spec Drift 방지**: DTO·아키텍처·동작 계약이 바뀌면 `docs/PROGRESS.md`에만 적지 말고 해당 `docs/spec/01..05.md`를 직접 갱신합니다.

### 5.2 문제 저장소 워크플로우 (`docs/Problems/`)
* **접수(건의 시)**: 프롬프트로 문제·오류가 건의되면 먼저 `docs/Problems/Unsolved.md`의 `## 본문`에서 기존 등록 여부를 확인하고, 없으면 해당 파일의 `## 형식`(`date`, `content`, `goal`)에 맞춰 추가합니다.
* **해결 및 검증**: 아키텍처 가드레일과 섹션 4의 Exit Gate를 통과하고, 가능하면 회귀 방지 테스트를 추가합니다. 동작 계약 변경 시 해당 `docs/spec/01..05.md`도 함께 갱신합니다.
* **이관(해결 시)**:
  1. 해결 내용을 `docs/Problems/Solved.md`의 `## 본문`에 기록합니다. 이때 **발견일·해결일(`date`)**, **완료 기준(`goal`) 충족 여부**, **완료 기준과 무관하게 추가한 기능/개선 사항**을 반드시 명시합니다.
  2. 해결 방식에 따라 관련 문제 N개를 합치거나 분리하여 작성할 수 있습니다.
  3. 기록이 끝나면 해당 문제를 `docs/Problems/Unsolved.md`에서 삭제합니다.
