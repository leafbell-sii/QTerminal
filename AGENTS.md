# QTerminal Agent Guide (`AGENTS.md`)

> **프로젝트**: **QTerminal** — Windows 10/11 (x64) 전용 Q-Dir 4분할 파일 탐색기 + 인라인 터미널 워크스페이스
> **스택**: **Pure Rust 7-Crate Workspace + Slint Native UI** (`alacritty_terminal` + `cosmic-text` + Win32/ConPTY)

---

## 1. 세션 시작 프로토콜 & 문서 라우팅 (토큰 절약 핵심)

**절대 `docs/spec/*.md` 전체를 한꺼번에 읽지 마세요.** 새 세션이나 작업 전환 시 아래 순서만 따릅니다.

1. 먼저 [docs/PROGRESS.md](docs/PROGRESS.md)만 읽어 현재 Phase, 다음 작업, 알려진 함정(Delta)을 확인합니다.
2. 버그 수정·문제 건의·유지보수 작업 시 [docs/Problems/Unsolved.md](docs/Problems/Unsolved.md)의 `## 본문`을 함께 확인합니다. (`docs/Problems/Solved.md`는 누적 아카이브이므로 세션 시작 시 읽지 않고, 해결 기록 추가나 과거 회귀 추적 시에만 선택적으로 열람합니다.)
3. 과거 Tauri/WebView2 v0.2.1 기능 패리티 확인이 필요할 때만 [docs/migration/tauri-v0.2.1-parity-catalog.md](docs/migration/tauri-v0.2.1-parity-catalog.md) 또는 `git show v0.2.1-tauri-final:<path>`로 단일 파일만 온디맨드 조회합니다.
4. 아래 라우팅 표에서 **현재 작업에 해당하는 1~2개 명세 문서만** 선택적으로 읽습니다.

| 작업 영역 | 필독 문서 |
| :--- | :--- |
| 제품 비전, ADR(D1~D8), NFR 수치, 비목표 확인 | `docs/SPEC.md` |
| Rust 7-크레이트 경계, Port Trait, Flat-Slot 레이아웃, ViewModel/Controller 규칙 | `docs/spec/01-architecture.md` |
| `qterminal-protocol` DTO, 인-프로세스 서비스 계약, `AppError`, JSON 스키마(v1 하위호환) | `docs/spec/02-contracts-and-schemas.md` |
| 탐색기(가상리스트/`CF_HDROP`/아이콘/감시), `qterminal-term-ui`, OSC/TUI 타이틀, UAC, 영속 데몬/`↗ WT`, DnD | `docs/spec/03-explorer-and-terminal.md` |
| 분할 트리 Flat-Slot, 패널 탭, `tokens.slint`, 프리셋/외부앱, ScanCode 단축키/한글 IME, i18n | `docs/spec/04-ui-layouts-presets-shortcuts.md` |
| 디렉토리 스캐폴드, Slint 마이그레이션 Phase 0~7, Exit Gate & 검증 매트릭스 | `docs/spec/05-implementation-and-verification.md` |
| 버그 리포트·미해결 이슈 확인/등록 및 해결 이력 기록 | `docs/Problems/Unsolved.md`, `docs/Problems/Solved.md` |

---

## 2. 절대 불변식 & 비목표 (Hard Rules)

### 명시적 비목표 (추가 금지)
1. **탐색기↔터미널 연결 색깔 뱃지 금지** (파일 확장자/종류별 색상 구분은 포함).
2. **크로스플랫폼(macOS/Linux) 추상화 금지** — Windows 10/11 (x64) 전용.
3. **v1 제외**: 외부 앱 `HWND` 창 좌표 이동 금지, 네이티브 COM `IContextMenu` 직접 임베드 금지.
4. **사용자 쉘 dotfile 영구 수정 금지**: `$PROFILE`, `.bashrc`, `.zshrc`를 수정하지 않고 세션 인자/임시 부트스트랩만 사용.
5. **WebView2 / Node.js / JS 런타임 재도입 금지** — 전체 앱은 단일 Rust 워크스페이스로 빌드.

### 핵심 동작 불변식
* **탐색기 ↔ 터미널 전환 단축키**: 반드시 ``Ctrl + ` `` (`Control+Backquote`).
* **단축키 & IME**: `winit` `PhysicalKey::Code`(하드웨어 ScanCode) 기준 매칭, 한글 IME(`is_composing`, `Ime::Preedit`/`Commit`) 보호, 터미널 포커스 시 `Ctrl+C` 등 쉘 시그널 가로채기 금지.
* **UAC 관리자 쉘**: 본체는 일반(Medium) 권한을 유지(드래그앤드롭 UIPI 보존)하고 `qterminal-elevated-helper` + ACL 보호 Named Pipe로 임베드. CLI 인자로 비밀 토큰 전달 금지(클라이언트 PID/User SID/Elevation/이미지 경로 검증).
* **터미널 수명 분리**: 터미널 VT 상태·래스터 버퍼는 Slint 뷰 리빌드와 분리된 `TerminalPool`이 소유하며, Flat-Slot 패널 재배치/Zoom 시 파괴되지 않음.
* **Slint Royalty-Free 라이선스 준수**: 설정 → `정보(About)` 탭에 `AboutSlint` 위젯을 항상 유지.
* **사용자 JSON 하위 호환**: `%APPDATA%\QTerminal\` (및 포터블 `.\data\`)의 v0.2.1 JSON 스키마 100% 무손실 로드 유지.

---

## 3. 아키텍처 & 리팩터링 가드레일

### Rust Cargo Workspace (단방향 7-Crate DAG — 컴파일 타임 격리)
* `qterminal-protocol`: 공유 DTO, Wire Frame, `AppError` 전용. (OS/UI/비즈니스 로직 금지)
* `qterminal-core`: 순수 도메인 서비스, Port Trait, 앱 도메인(분할 트리, 워크스페이스, 단축키, CommandId, 즐겨찾기 트리, 마크다운 블록 파서, 세션 트리, 프리셋 스냅샷). **`qterminal-protocol`만 의존** (`slint`, `winit`, `windows`, `portable-pty`, `notify`, `trash`, `alacritty_terminal` **절대 금지**).
* `qterminal-infra`: `qterminal-core` Port의 Windows 실제 구현체 (`slint`/`winit` 의존 금지).
* `qterminal-term-ui`: 헤드리스 VT(`alacritty_terminal`) + `cosmic-text` Dirty-Row 래스터라이저 + VT 키/마우스/IME 입력 인코더 (`slint`/`winit`/`windows` 의존 금지 — 순수 헤드리스 테스트 가능).
* `qterminal-elevated-helper`: 초경량 독립 UAC ConPTY 바이너리 (`qterminal-protocol`만 의존).
* `qterminal-pty-daemon`: 영속 PTY 데몬 & `wt.exe --attach-console` 브릿지 (`qterminal-protocol`만 의존).
* `qterminal-app`: Slint `.slint` UI + 얇은 ViewModel/Controller + `platform/winit_bridge.rs`(ScanCode/IME/DnD/창 상태) + `icon_bridge.rs` + `i18n`. 도메인 분기/알고리즘 직접 작성 금지.

### 응집도 & 테스트 우선
* 단일 `.rs` 또는 `.slint` 파일이 **350줄 초과** 또는 **2개 이상 책임**을 겸하면 다음 기능 추가 전 모듈 분리.
* 순수 도메인 로직(레이아웃 트리/Flat-Slot 계산, ScanCode 매처/충돌 탐지, OSC 파서, WSL 경로 변환, 4종 쉘 경로 이스케이프, 확장자 색상 매칭, 스키마 마이그레이션, VT 인코딩/래스터라이징)은 Slint UI 연결 전 `cargo test`를 먼저 통과시킴.

---

## 4. 개발 환경 & 검증 게이트

* **셸 환경**: Windows PowerShell 5.1 (`&&`/`||` 대신 `;` 및 `$LASTEXITCODE` 확인, POSIX 유틸리티/플래그 가정 금지).
* **Phase Exit Gate 표준 검증 명령** (커밋 및 Phase 전환 전 전부 녹색 필수):

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

* 패키징/통합 확인이 필요한 Phase(3, 7 등)에서는 `cargo build --release --workspace` 및 `scripts/package-release.ps1` 추가 검증.

---

## 5. 상태 기록, 문제 저장소 & 세션 핸드오프 규칙

### 5.1 프로젝트 상태 스냅샷 (`docs/PROGRESS.md`)
* **작성 방식**: 덮어쓰기(Snapshot) 방식으로 관리하며 **항상 120줄 이하** 유지.
* **갱신 시점**: Phase/서브마일스톤 Exit Gate 통과 직후, 세션 종료·분리/`/compact` 직전, Windows/Slint 구현 함정 발견 시.
* **기록 금지**: 시간순 작업 일기, 수정 파일 전체 나열, 로그 전문, `SPEC.md` 재요약.

### 5.2 문제 저장소 워크플로우 (`docs/Problems/`)
* **접수**: `docs/Problems/Unsolved.md`의 `## 본문` 확인 후 없으면 `date`, `content`, `goal` 형식으로 등록.
* **이관**: 해결 + Exit Gate 통과 후 `docs/Problems/Solved.md`에 발견일·해결일·`goal` 충족 여부·추가 개선사항 기록 후 `Unsolved.md`에서 삭제.

## 6. Git 규칙
* **커밋**: 테스트 단위로 커밋
	- 작업 목표를 위한 소규모 작업 완료 및 테스트 진행 시 커밋
	- 형식 예시: feat(app): 수정 내용
* **푸시**: 해당하는 작업 완료 시 푸시