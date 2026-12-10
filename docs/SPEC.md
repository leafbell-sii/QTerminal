# QTerminal 상세 기술 명세서 (Master Specification)

> **문서 목적**: AI 코딩 에이전트가 추가 설계 결정 없이 곧바로 구현·테스트·리팩터링을 수행할 수 있도록 QTerminal의 제품 요구사항, 아키텍처 경계, 데이터 계약, 서브시스템 동작 및 검증 기준을 정의합니다.
>
> **버전**: `v1.0-spec` | **대상 OS**: Windows 10 / 11 (x64) 전용

---

## 1. 제품 비전 및 핵심 컨셉

**QTerminal**은 **Q-Dir 스타일의 4분할 파일 탐색기**에 **인라인 터미널**을 결합한 Windows 개발자용 통합 워크스페이스입니다.

* 어느 패널에서나 버튼 클릭 또는 ``Ctrl + ` ``로 **파일 탐색기 ↔ 터미널**을 즉각 전환합니다.
* 각 패널의 터미널은 기본적으로 해당 패널 탐색기의 경로와 **양방향 실시간 동기화**됩니다.
* 패널 분할 레이아웃, 탭, 경로, 쉘 프로필, 시작 명령어, 그리고 **지정한 외부 프로그램 N개**의 실행·종료 상태 전체를 **프리셋**으로 저장하고 원클릭/단축키로 복원합니다.

---

## 2. 확정된 핵심 아키텍처 결정 (ADR Summary)

| 번호 | 결정 영역 | 확정안 | 핵심 근거 |
| :---: | :--- | :--- | :--- |
| **D1** | 기술 스택 | **Tauri v2** (Rust 백엔드 + TypeScript/React + `xterm.js`) | OS WebView2 공유로 경량 메모리 + Rust 네이티브 Win32/ConPTY 성능 + 검증된 터미널 품질 + 컴파일 타임 타입 검증 |
| **D2** | 탐색기 OS 통합 | **실용적 하이브리드** (`CF_HDROP` 클립보드, 휴지통, 캐싱된 파일 아이콘, 드라이브/즐겨찾기, 실시간 감시, 커스텀 컨텍스트 메뉴 + Windows 기본 메뉴/탐색기 열기) | 일상 탐색 속도·안정성 확보 + 외부 Windows 탐색기와 완전한 복붙 호환 |
| **D3** | UI 밀도 & 언어 | **모던 개발자 컴팩트** (다크 기본 + 라이트, 헤더 ≤32px, 파일 행 24px 기본) + **한·영 i18n** (한국어 기본) | 4분할 공간 효율 극대화 + 탐색기·터미널 시각적 일관성 |
| **D4** | 양방향 경로 동기화 | **비침습 OSC 9;9 / OSC 7 + OSC 133 쉘 통합** + CMD 폴백 (끄기 옵션 제공) | 지연 ~0ms, WSL 경로 양방향 변환 지원, 사용자 dotfile 무변경, 실행 중 명령 보호 |
| **D5** | 관리자(UAC) 쉘 | **Elevated Helper 프로세스 + ACL 보호 Named Pipe**로 패널 내부 임베드 | 본체 일반 권한 유지 → Windows UIPI에 의한 드래그앤드롭 차단 회피 + 인라인 관리자 터미널 |
| **D6** | 외부 프로그램 관리 | **실행·인자·작업폴더·중복방지·전환 시 종료 정책** (PID/프로세스 추적) | 결정론적 동작·테스트 가능성 보장 (불안정한 `HWND` 창 좌표 제어는 v1 제외) |
| **D7** | 성능·세션 정책 | **밸런스형 NFR** + 터미널→탐색기 전환 시 **기본 세션 유지(Keep-alive)** + 스크롤백 5,000줄 상한 | 백그라운드 서버/SSH 유지 안전성 + 메모리 상한 통제 |
| **D8** | 배포 & 저장소 | **Windows 10/11 (x64) 전용**, 스키마 버전 관리 **JSON** (`%APPDATA%\QTerminal\` + `portable` 모드), NSIS `.exe` + 포터블 `.zip` | 백업·편집·공유 용이, Windows 전용 API 최적화 집중 |

---

## 3. 비기능 요구사항 (NFR — 측정 가능한 가드레일)

에이전트는 아래 수치를 성능/품질 하한선으로 유지해야 합니다.

| 지표 | 목표치 | 측정 조건 |
| :--- | :--- | :--- |
| **콜드 스타트** | ≤ 1.5초 | 앱 실행 후 4패널 첫 목록 렌더링 완료(First Interactive) |
| **유휴 메모리 (탐색기)** | ≤ 150MB | 4패널 모두 탐색기 모드, 각 500개 항목 로드 상태 (WebView2 Working Set 포함) |
| **활성 메모리 (터미널)** | ≤ 300MB | 4패널 모두 활성 터미널(각 5,000줄 스크롤백 미만) |
| **대용량 폴더 응답** | ≤ 100ms | 10,000개 파일 폴더 이동 시 초기 뷰포트 렌더링 완료 (가상 스크롤) |
| **패널 모드 전환** | ≤ 50ms | 탐색기 ↔ 유지 중인 터미널 전환 시 UI 반영 완료 |
| **입력 레이턴시** | ≤ 16ms | 터미널 키 입력 → 화면 에코 (로컬 쉘 기준) |
| **안정성 (크래시 격리)** | 0 전파 | 단일 터미널/헬퍼/파일감시 실패가 앱 전체 종료로 전파되지 않을 것 |

---

## 4. 명시적 비목표 (Non-Goals / Anti-Requirements)

구현 에이전트가 임의로 추가해서는 **안 되는** 항목입니다.

1. **패널-터미널 연결 색깔 뱃지 금지**: 터미널은 해당 폴더의 칸 내부에서 직접 열리므로, 탐색기와 터미널을 색깔 뱃지로 매칭하는 UI는 넣지 않습니다. *(파일 확장자/종류별 색상 구분은 포함합니다.)*
2. **크로스플랫폼(macOS/Linux) 추상화 금지**: Windows 10/11 전용이므로 불필요한 플랫폼 분기나 추상화 계층을 만들지 않습니다.
3. **외부 프로그램 창 좌표(`HWND`) 자동 이동 제외 (v1)**: 프리셋의 외부 앱은 실행·인자·작업폴더·생명주기(유지/정상종료/강제종료)까지만 담당합니다.
4. **네이티브 `IContextMenu` COM 직접 임베드 제외 (v1)**: 자체 커스텀 메뉴 + `Windows 탐색기에서 열기` / `기본 프로그램으로 열기`로 대체합니다.
5. **사용자 쉘 설정 파일 영구 수정 금지**: `$PROFILE`, `.bashrc`, `.zshrc` 등을 직접 덮어쓰지 않고 세션 시작 인자/임시 부트스트랩으로만 주입합니다.

---

## 5. 리팩터링 친화 설계 원칙 (Core Engineering Tenets)

이 프로젝트는 추후 기능 확장과 대규모 리팩터링이 안전하고 빠르게 이루어지도록 아래 5가지 구조 원칙을 강제합니다. 상세 규칙은 [01-architecture.md](spec/01-architecture.md)를 따릅니다.

1. **컴파일 타임 계층 격리 (Cargo Workspace + Ports & Adapters)**:
   * 순수 도메인 크레이트(`qterminal-core`)는 `tauri`와 `windows` 크레이트에 **절대 의존하지 않습니다**.
   * OS/Win32/ConPTY/파일시스템 구현체는 `qterminal-infra`에만 존재하며, Trait(Port) 뒤로 숨겨져 언제든 교체·모킹 가능합니다.
2. **단일 진실 원천 (Contract-First IPC + `ts-rs`)**:
   * Rust DTO와 Error 타입을 `qterminal-protocol`에 집중 정의하고 `ts-rs`로 TypeScript 타입을 자동 생성합니다. 백엔드 필드 이름 변경 시 프론트엔드 컴파일 에러로 즉시 전파됩니다.
3. **액션 중심 디커플링 (Typed Command Registry)**:
   * 모든 UI 버튼, 컨텍스트 메뉴, 커맨드 팔레트, 단축키는 비즈니스 로직을 직접 호출하지 않고 `CommandId`를 통해 중앙 `CommandRegistry`로 디스패치합니다.
4. **재귀 분할 트리 레이아웃 모델**:
   * 4분할을 하드코딩하지 않고 `LayoutNode` 이진 분할 트리로 표현합니다. 2분할·비대칭 3분할·4분할·Zoom·추후 N분할 확장이 모두 동일 모델로 동작합니다.
5. **스키마 버전 및 순수 마이그레이션 파이프라인**:
   * 모든 영속 JSON 파일은 `schemaVersion` 필드를 가지며, 로드 시 순수 함수 체인(`v1 -> v2 -> ...`)을 통해 무손실 업그레이드됩니다.

---

## 6. 명세 문서 목차 (Document Map)

각 문서는 독립적인 아키텍처 경계와 1:1로 대응하도록 분리되어 있습니다. 특정 서브시스템을 리팩터링할 때 해당 문서와 계약 문서만 갱신하면 됩니다.

| 문서 | 담당 영역 | 주요 내용 |
| :--- | :--- | :--- |
| [01-architecture.md](spec/01-architecture.md) | 아키텍처 & 리팩터링 경계 | Cargo Workspace 계층, Frontend Feature-Sliced 구조, 의존성 규칙, 핵심 Port/Trait, Command Registry, 리팩터링 가드레일 |
| [02-contracts-and-schemas.md](spec/02-contracts-and-schemas.md) | 데이터 계약 & JSON 스키마 | `qterminal-protocol` DTO, Tauri Commands & Channels, 통합 `AppError`, `settings`/`presets`/`keybindings`/`file-colors`/`session` JSON 스키마 및 마이그레이션 |
| [03-explorer-and-terminal.md](spec/03-explorer-and-terminal.md) | 탐색기 & 터미널 엔진 | 파일 탐색기(가상 스크롤, `CF_HDROP`, 휴지통, 아이콘 URI, `notify` 감시, 확장자 색상), ConPTY & `xterm.js` WebGL 관리, 양방향 OSC 동기화, UAC Elevated Helper, 드래그앤드롭 |
| [04-ui-layouts-presets-shortcuts.md](spec/04-ui-layouts-presets-shortcuts.md) | UI · 레이아웃 · 프리셋 · 단축키 | 분할 트리 레이아웃, 패널 내부 탭, 컴팩트 디자인 토큰, 프리셋 & 외부 프로그램 생명주기, ScanCode 단축키 테이블 & 한글 IME, i18n |
| [05-implementation-and-verification.md](spec/05-implementation-and-verification.md) | 구현 로드맵 & 검증 기준 | 디렉토리 스캐폴드, Phase 0~6 단계별 작업·완료 게이트, 자동화 테스트 전략, 성능/메모리 벤치마크 프로토콜, 문제 저장소 이슈 처리 워크플로우 |

### 운영 및 추적 문서 (Operational & Tracking Docs)

| 문서 | 담당 영역 | 관리 방식 |
| :--- | :--- | :--- |
| [PROGRESS.md](PROGRESS.md) | 현재 Phase/버전, 다음 작업, Exit Gate, 구현 함정(Delta) | 덮어쓰기 스냅샷 (≤120줄) |
| [Problems/Unsolved.md](Problems/Unsolved.md) | 미해결 버그·이슈 백로그 (발견일, 증상, 완료 기준) | 건의 시 중복 확인 후 추가, 해결 시 삭제 |
| [Problems/Solved.md](Problems/Solved.md) | 해결 완료 문제 아카이브 (완료 기준 충족 여부, 추가 기능) | 해결 시 이관 기록 (N개 병합/분리 허용) |
