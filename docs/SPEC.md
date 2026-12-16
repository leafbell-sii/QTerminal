# QTerminal 상세 기술 명세서 (Master Specification)

> **문서 목적**: AI 코딩 에이전트가 추가 설계 결정 없이 곧바로 구현·테스트·리팩터링을 수행할 수 있도록 QTerminal의 제품 요구사항, 아키텍처 경계, 데이터 계약, 서브시스템 동작 및 검증 기준을 정의합니다.
>
> **버전**: `v2.0-slint-spec` (앱 `v0.3.0+`) | **대상 OS**: Windows 10 / 11 (x64) 전용

---

## 1. 제품 비전 및 핵심 컨셉

**QTerminal**은 **Q-Dir 스타일의 4분할 파일 탐색기**에 **인라인 네이티브 터미널**을 결합한 Windows 개발자용 통합 워크스페이스입니다.

* 어느 패널에서나 버튼 클릭 또는 ``Ctrl + ` ``로 **파일 탐색기 ↔ 터미널**을 즉각 전환합니다.
* 각 패널의 터미널은 기본적으로 해당 패널 탐색기의 경로와 **양방향 실시간 동기화**되며, 영속 PTY 데몬을 통해 백그라운드 유지 및 **Windows Terminal(`↗ WT`) 실시간 핸드오프**를 지원합니다.
* 패널 분할 레이아웃, 탭, 경로, 쉘 프로필, 시작 명령어, 그리고 **지정한 외부 프로그램 N개**의 실행·종료 상태 전체를 **프리셋**으로 저장하고 원클릭/단축키로 복원합니다.

---

## 2. 확정된 핵심 아키텍처 결정 (ADR Summary)

| 번호 | 결정 영역 | 확정안 | 핵심 근거 |
| :---: | :--- | :--- | :--- |
| **D1** | 기술 스택 | **Pure Rust 7-Crate Workspace + Slint Native UI** (`alacritty_terminal` + `cosmic-text` + Win32/ConPTY), **Royalty-Free 라이선스** (`AboutSlint` 표기) | WebView2 제거로 메모리·콜드스타트 혁신 + 단일 Cargo 툴체인 + IPC/JSON 직렬화 오버헤드 제거 + 컴파일 타임 계층 격리 |
| **D2** | 탐색기 OS 통합 | **실용적 하이브리드** (`CF_HDROP` 클립보드, 휴지통, `slint::Image` 직접 캐싱 아이콘/썸네일, 드라이브/Edge 즐겨찾기, 실시간 감시, Git 상태 배지, 커스텀 메뉴 + Windows 탐색기 열기) | 일상 탐색 속도·안정성 확보 + 외부 Windows 탐색기와 완전한 복붙·DnD 호환 |
| **D3** | UI 밀도 & 언어 | **모던 개발자 컴팩트** (`tokens.slint` 다크 기본 + 라이트, 헤더 ≤30px, 파일 행 24px 기본) + **한·영 i18n** (`assets/i18n/{ko,en}.json`, 한국어 기본) | 4분할 공간 효율 극대화 + 탐색기·터미널 시각적 일관성 |
| **D4** | 양방향 경로 동기화 | **비침습 OSC 9;9 / OSC 7 + OSC 133 / 633;E 쉘 통합** + TUI 타이틀 추적 + CMD 폴백 (끄기 옵션 제공) | 지연 ~0ms, WSL 경로 양방향 변환 지원, 사용자 dotfile 무변경, 실행 중 명령 보호 |
| **D5** | 관리자(UAC) 쉘 & 영속 데몬 | **Elevated Helper** (ACL Named Pipe) + **Persistent PTY Daemon** (`--attach-console` `↗ WT` 핸드오프) | 본체 일반 권한 유지(UIPI DnD 보존) + 인라인 관리자 터미널 + 앱 종료 후에도 작업 유지 |
| **D6** | 외부 프로그램 관리 | **실행·인자·작업폴더·중복방지·전환 시 종료 정책** (PID/프로세스 추적) | 결정론적 동작·테스트 가능성 보장 (불안정한 `HWND` 창 좌표 제어는 v1 제외) |
| **D7** | 성능·세션 정책 | **네이티브 고성능 NFR** + 터미널→탐색기 전환 시 **기본 세션 유지(Keep-alive)** + 스크롤백 5,000줄 상한 | 백그라운드 서버/SSH 유지 안전성 + 메모리 상한 통제 |
| **D8** | 배포 & 저장소 | **Windows 10/11 (x64) 전용**, 스키마 버전 관리 **JSON** (`%APPDATA%\QTerminal\` + `portable.flag`, v0.2.1 100% 하위호환), `makensis` NSIS `.exe` + 포터블 `.zip` | WebView2 런타임 무의존 단일 배포, 백업·편집·공유 용이 |

---

## 3. 비기능 요구사항 (NFR — 측정 가능한 가드레일)

| 지표 | 목표치 (Slint 네이티브) | 측정 조건 |
| :--- | :--- | :--- |
| **콜드 스타트** | ≤ 0.6초 | 앱 실행 후 4패널 첫 목록 렌더링 완료(First Interactive) |
| **유휴 메모리 (탐색기)** | ≤ 60MB | 4패널 모두 탐색기 모드, 각 500개 항목 로드 상태 (Working Set) |
| **활성 메모리 (터미널)** | ≤ 150MB | 4패널 모두 활성 터미널(각 5,000줄 스크롤백 미만) |
| **대용량 폴더 응답** | ≤ 100ms | 10,000개 파일 폴더 이동 시 초기 뷰포트 렌더링 완료 (Slint `ListView` 가상화) |
| **패널 모드 전환** | ≤ 16ms | 탐색기 ↔ 유지 중인 터미널 전환 시 UI 반영 완료 |
| **입력 레이턴시** | ≤ 16ms | 터미널 키 입력 → 화면 에코 (로컬 쉘 기준) |
| **안정성 (크래시 격리)** | 0 전파 | 단일 터미널/헬퍼/파일감시 실패가 앱 전체 종료로 전파되지 않을 것 |

---

## 4. 명시적 비목표 (Non-Goals / Anti-Requirements)

1. **패널-터미널 연결 색깔 뱃지 금지**: 터미널은 해당 폴더의 칸 내부에서 직접 열리므로 색깔 뱃지 매칭 UI를 넣지 않습니다. *(파일 확장자/종류별 색상 구분은 포함합니다.)*
2. **크로스플랫폼(macOS/Linux) 추상화 금지**: Windows 10/11 전용.
3. **외부 프로그램 창 좌표(`HWND`) 자동 이동 제외 (v1)**.
4. **네이티브 `IContextMenu` COM 직접 임베드 제외 (v1)**.
5. **사용자 쉘 설정 파일 영구 수정 금지**: `$PROFILE`, `.bashrc`, `.zshrc` 무변경.
6. **WebView2 / JS 런타임 재도입 금지**: 순수 Rust + Slint 단일 스택 유지.

---

## 5. 핵심 설계 원칙 (Core Engineering Tenets)

1. **컴파일 타임 7-크레이트 격리**: `qterminal-core`는 UI(`slint`/`winit`)와 OS(`windows`)에 절대 의존하지 않으며, `qterminal-term-ui`도 Slint 없이 헤드리스 단위 테스트가 가능합니다.
2. **인-프로세스 단일 타입 진실 원천**: `qterminal-protocol` Rust 타입을 코어·인프라·UI가 직접 공유합니다(IPC/Base64/`ts-rs` 제거).
3. **액션 중심 디커플링 (`CommandId`)**: 모든 UI 버튼·메뉴·팔레트·단축키는 중앙 `CommandRegistry`를 경유합니다.
4. **재귀 분할 트리 → Flat-Slot 렌더링**: `qterminal-core::layout`은 이진 분할 트리로 관리하되, Slint에는 평탄화된 절대 좌표(`PaneSlot` + `SplitterSlot`)를 전달하여 비재귀 제약과 터미널 인스턴스 보존을 동시에 해결합니다.
5. **스키마 버전 및 무손실 하위 호환**: 기존 v0.2.1 JSON 파일(`schemaVersion`)을 무손실 업그레이드/로드합니다.

---

## 6. 명세 문서 목차 (Document Map)

| 문서 | 담당 영역 | 주요 내용 |
| :--- | :--- | :--- |
| [01-architecture.md](spec/01-architecture.md) | 아키텍처 & 리팩터링 경계 | 7-크레이트 DAG, Port Trait, Flat-Slot 레이아웃, ViewModel/Controller, `winit_bridge` 격리 |
| [02-contracts-and-schemas.md](spec/02-contracts-and-schemas.md) | 데이터 계약 & JSON 스키마 | `qterminal-protocol` DTO, 인-프로세스 Service API, Slint Model 계약, JSON 스키마(v1 하위호환) |
| [03-explorer-and-terminal.md](spec/03-explorer-and-terminal.md) | 탐색기 & 터미널 엔진 | 파일 탐색기(`ListView`/`Image`/Git/인라인 뷰어/`CF_HDROP`/DnD), `qterminal-term-ui`, OSC/TUI 타이틀, UAC, 영속 데몬/`↗ WT` |
| [04-ui-layouts-presets-shortcuts.md](spec/04-ui-layouts-presets-shortcuts.md) | UI · 레이아웃 · 프리셋 · 단축키 | Flat-Slot 분할 트리, `tokens.slint`, `.slint` 모듈 맵, 프리셋/외부앱, `PhysicalKey` ScanCode & 한글 IME, i18n |
| [05-implementation-and-verification.md](spec/05-implementation-and-verification.md) | 구현 로드맵 & 검증 기준 | 디렉토리 스캐폴드, Slint 마이그레이션 Phase 0~7, 순수 Cargo Exit Gate, NFR 벤치마크 |
| [migration/tauri-v0.2.1-parity-catalog.md](migration/tauri-v0.2.1-parity-catalog.md) | v0.2.1 백업 패리티 카탈로그 | 기능 체크리스트, 디자인 토큰 수치, 36개 CommandId & 단축키, JSON 호환 계약 |
