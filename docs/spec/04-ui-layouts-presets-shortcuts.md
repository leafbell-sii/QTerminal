# 04. UI/UX · 레이아웃 · 프리셋 · 단축키 · i18n 명세

---

## 1. UI 디자인 시스템 (모던 개발자 컴팩트)

### 1.1 공간 밀도 및 프레임 예산
4분할 화면에서 파일 목록과 터미널 가시 줄 수를 극대화하기 위해 크롬(헤더/툴바) 높이를 엄격히 제한합니다.

| UI 영역 | 높이 / 치수 규칙 | 주요 요소 |
| :--- | :--- | :--- |
| **통합 커스텀 타이틀바** | `34px` 고정 (`decorations: false`) | 좌: 3종 분할 드롭다운(현재 트리 미니 썸네일) · 중: 워크스페이스 세션 탭 목록(이름 더블클릭 편집, 드래그 재정렬, 실행 중 터미널 표시, 닫기 확인) + `+` (`Ctrl+Shift+T`) + 드래그 영역 · 우: 최소/최대/닫기 버튼 *(구 2행 툴바 삭제 — 프리셋 저장/Broadcast/테마/언어/설정은 `Ctrl+Shift+P` 커맨드 팔레트로 통합)* |
| **Broadcast 경고 배너** | `26px` (활성 시에만 표시) | 고대비 앰버/레드 배경: `BROADCAST ON — N개 터미널에 동시 입력 중 (Ctrl+Shift+B 해제)` |
| **패널 내부 탭 바** | `26px` 고정 | 탭 목록(수동 이름 최우선 → 터미널은 실행 앱명(`Claude Code`/`Antigravity` 등) 또는 기본 `Terminal`, 탐색기는 폴더명; 더블클릭·탭 우클릭 인라인 이름 변경 및 빈 값 복원, 숨김 실행 중 녹색 점, 관리자 방패 아이콘, 닫기 `×`) + 마지막 탭 바로 우측의 새 탭 `+` (`Ctrl+T`), 상단 우클릭 시 탭/창 메뉴 |
| **패널 액션 헤더** | `30px` (≤32px 1줄 압축) | 좌: 모드 전환 버튼(``Ctrl+` ``) + 주소창/쉘 드롭다운 · 우: 절전 방지, 터미널 즉시 종료(`■`, `Ctrl+Shift+K`), 동기화 잠금, 유지 정책, Broadcast 체크박스(활성 시), Zoom, 우클릭 시 창 메뉴 |
| **탐색기 주소창** | `28px` 최소 (좁은 창 줄바꿈 허용) | 좌: 뒤로/앞으로/상위/새로고침 + 드라이브 드롭다운(`C: ▾`) · 중: 브레드크럼/경로 입력 + Git 브랜치 배지(`⎇ <branch>`) · 우: Edge 방식 즐겨찾기 추가(`☆/★`) + 폴더형 즐겨찾기 목록(`★☰`) + 루트 내 선호 우선 정렬 토글(`📌`) + 보기 모드 + 숨김 토글(`·H`) |
| **파일 목록 행** | `24px` (Wide/Compact) / 가변 높이 (Stacked `<310px`) | 16px OS 아이콘 + 확장자 색상 파일명 + Git 상태 배지(`M`/`A`/`U`/`D`/`R`/`!`·폴더 집계 점·Ignored 흐림) + 크기 + 유형 + 수정일 *(좁은 창에서 3단계 반응형: `wide` ≥440px → `compact` 310~439px 압축 날짜 → `stacked` <310px 2줄/줄바꿈 + 동적 가상 높이 측정)* |
| **세션 리스트 창 (`kind: 'session_list'`)** | 창 단위 전용 모드 | 모든 워크스페이스 + 분리된 백그라운드 터미널을 트리로 표시, 5종 상태 색상(실행 중 파랑·완료/알림 앰버·대기 초록·정상 종료 회색·오류 종료 빨강), 클릭 시 즉시 포커스 이동 |
| **하단 상태 바** | `22px` 고정 | 선택 항목 수/총 크기, 백그라운드 활성 터미널 수, Elevated Helper 상태, 활성 프리셋/언어 |

### 1.2 시각 피드백 및 테마 토큰 (`src/shared/styles/tokens.css`)
* **테마**: 다크 모드 기본(`data-theme="dark"`), 라이트 모드(`data-theme="light"`) 전환 지원. 모든 색상은 CSS 변수 토큰으로만 참조(컴포넌트 내 하드코딩 Hex 금지).
* **활성 패널 포커스 테두리**: 포커스된 패널은 `border-color: var(--border-focus)` + `::after` `1px` 내부 오버레이로 `2px` 시각 강조를 제공하되 **레이아웃 시프트 0px**(터미널 뷰포트 크기 불변)을 유지합니다. 비활성 패널은 `1px solid var(--border-subtle)`.
* **백그라운드 터미널 실행 인디케이터**: 탐색기 모드인데 숨김 터미널 세션이 살아있는 탭은 탭 제목 옆과 모드 전환 버튼 옆에 `6px` 녹색 점(`--status-running`) 표시.
* **관리자 권한 쉘 표시**: 헤더에 방패 아이콘 + `--status-elevated` (앰버) 배지 표시.
* **명시적 금지 사항**: 탐색기 패널과 터미널 패널을 연결하는 **색깔 뱃지는 구현하지 않습니다** (터미널이 해당 폴더의 칸 내부에서 직접 열리므로 불필요).

---

## 2. 레이아웃 엔진 & 패널 내부 탭

### 2.1 내장 레이아웃 템플릿 & 동적 분할/닫기 (`src/domain/layout/`)
* **UI 노출 기본 템플릿 (3종 — `PRIMARY_LAYOUT_TEMPLATES`)**:
  * `quad_2x2` (2×2 창문식 4분할, 기본값), `dual_horizontal` (좌/우 2열 2분할), `triple_columns` (세로 3열 3분할).
  * `LayoutPickerDropdown`과 커맨드 팔레트는 이 3종만 제공하며, 동적 분할/닫기나 기존 프리셋 복원으로 그 외 모양이 되면 드롭다운 트리거에 현재 실제 트리의 미니 썸네일과 `커스텀 (N)`을 표시합니다. (기존 22종 템플릿 역추론·하위 호환은 내부 엔진에 유지)
* **동적 가로/세로 분할 & 창 닫기**:
  * 각 창 상단(탭 바·헤더·세션 리스트 헤더) 우클릭 메뉴(`PaneContextMenu`) 또는 단축키로 임의의 창을 좌/우 분할(`Ctrl+Alt+\`), 상/하 분할(`Ctrl+Alt+-`), 창 닫기(`Ctrl+Alt+X`)할 수 있습니다.
  * 분할 개수 제한 없음(최소 패널 크기 `180×120px` 유지, 마지막 1개 창은 닫기 불가). 창 닫기 시 해당 창 내 실행 중 터미널은 확인 없이 즉시 종료됩니다.

### 2.2 분할선(Splitter) · Zoom · 방향 포커스
* **분할선**: 시각 두께 `1px`, 드래그 히트 영역 `5px`. `ratio`는 `[0.15, 0.85]` 범위 및 최소 패널 크기(`180px × 120px`)로 클램프. 더블클릭 시 `0.5`로 균등 복원.
* **단일 패널 Zoom (`Ctrl + Shift + Enter`)**: `zoomedPaneId`만 토글하여 해당 패널을 작업 영역 100%로 확장합니다. 원본 `LayoutNode` 트리와 모든 `ratio`는 손상 없이 유지되며, 재호출 시 즉시 복원됩니다.
* **방향 포커스 (`Alt + Arrows`)**: `src/domain/layout/geometry.ts`가 `LayoutNode` 트리를 `[0..1, 0..1]` 정규화 사각형으로 계산한 뒤, 요청 방향에서 경계가 맞닿거나 중심 거리가 가장 가까운 인접 패널로 이동합니다(DOM 의존 없는 순수 함수).
* **직접 번호 포커스 (`Ctrl + Alt + 1~4`)**: 분할 트리 전위 순회(좌상 → 우상 → 좌하 → 우하) 순서의 `1..N`번 패널로 즉시 포커스 이동.

### 2.3 패널 내부 탭 모델 (`PaneTab`)
```ts
export interface PaneTab {
  id: TabId;
  activeView: 'explorer' | 'terminal';
  /** 탐색기 상태 */
  path: string;
  history: string[];
  historyIndex: number;
  /** 터미널 연결 상태 (지연 생성: 처음 터미널 전환 시 spawn) */
  terminalSessionId: string | null;
  shellProfileId: string;
  elevated: boolean;
  /** 동기화 및 수명 정책 */
  syncLocked: boolean;
  keepAliveOnSwitch: boolean;
  pendingSyncPath: string | null; // 포그라운드 실행 중 대기 경로
}
```
* **모드 전환(``Ctrl + ` ``)**:
  * `explorer → terminal`: `terminalSessionId`가 없으면 현재 `path`를 `cwd`로 새 세션 생성. 이미 살아있으면 `TerminalInstancePool`에서 50ms 이내 재부착(잠금 해제 상태이고 경로가 달라졌으면 `terminal_sync_cd` 시도).
  * `terminal → explorer`: `keepAliveOnSwitch == true`면 세션 유지 후 탐색기 표시; `false`면 `terminal_kill` 호출 후 탐색기 표시.
* **탭 닫기(`Ctrl + Shift + W`)**: 해당 탭의 살아있는 터미널 세션을 `terminal_kill`로 정리 후 제거. 패널에 남은 마지막 탭이면 패널 자체를 닫지 않고 기본 홈 경로의 빈 탐색기 탭으로 리셋합니다.

---

## 3. 프리셋 & 외부 프로그램 생명주기 관리

### 3.1 프리셋 저장
* "현재 워크스페이스 프리셋으로 저장" 시 현재 `LayoutNode` 트리, 모든 패널·탭의 모드/경로/쉘/잠금/유지 설정을 스냅샷합니다.
* 프리셋 편집 모달에서 아래 항목을 추가 설정할 수 있습니다:
  * **패널/탭별 시작 명령어 (`startupCommand`)**: 예) `pnpm dev`, `docker compose up` + 프롬프트 대기 여부(`startupCommandWaitForPrompt`).
  * **외부 프로그램 N개 (`externalApps[]`)**: 이름, 실행 파일 경로(파일 선택 다이얼로그), 인자 목록(`${pane-1.path}` 변수 지원), 작업 디렉토리, 중복 실행 정책(`skip_if_running` / `allow_multiple`), 프리셋 전환 시 정책(`keep` / `close_graceful` / `terminate`).

### 3.2 프리셋 적용 시퀀스 (`preset.apply`)
1. **이전 프리셋 외부 앱 정리**:
   * `keep`: 추적 해제, 실행 유지.
   * `close_graceful`: 해당 PID의 최상위 윈도우에 `WM_CLOSE` 전송 후 최대 `3,000ms` 대기. 미종료(예: 저장 확인 대화상자) 시 강제 종료하지 않고 토스트로 사용자에게 안내.
   * `terminate`: 즉시 프로세스 종료.
2. **레이아웃 및 탭 복원**: 기존 워크스페이스 탭에 바인딩된 터미널 세션 정리(이미 분리된 `Detached` 백그라운드 세션은 추적 리스트에 유지) → 프리셋의 `LayoutNode` 및 `PaneTab` 상태 로드 → `activeView === 'terminal'`인 탭과 `startupCommand`가 있는 탭의 쉘을 기동.
3. **시작 명령어 안전 실행**:
   * `trustedStartupCommands == false`이고 `confirmBeforeRunUntrustedStartupCmd == true`이면 실행 전 확인 모달에 명령어 전문을 표시해 사용자 승인 후 실행.
   * 승인된 명령어는 해당 세션의 첫 `promptState === 'idle'` (OSC 133) 수신 즉시 실행(미지원 쉘은 `2,000ms` 폴백 대기 후 전송).
4. **외부 프로그램 N개 실행**:
   * 템플릿 변수(`${<paneId>.path}`, `%ENV%`) 치환 → `skip_if_running` 검사 → `ExternalProcessPort::launch` 실행 → PID 추적 등록.

---

## 4. 충돌 방지 단축키 시스템 & 한글 103/106 키보드 대응

### 4.1 물리 ScanCode 기반 바인딩 & IME 보호 규칙
1. **물리 키 코드(`KeyboardEvent.code`) 매칭**: `e.key`가 아닌 `e.code` (`Backquote`, `Digit1`, `KeyL`, `ArrowUp` 등)로 매칭하여 **한글/영문 IME 상태와 무관하게** 모든 단축키가 100% 동일하게 동작합니다.
2. **한글 103/106 키보드 우측 `Alt`(`VK_HANGUL`) 보호**:
   * `Lang1`(한/영), `Lang2`(한자) 키 이벤트는 절대 가로채지 않습니다.
   * `Ctrl + Alt + ...` 단축키는 좌측 `Alt` 기준으로 안정 동작합니다.
3. **한글 조합(`isComposing`) 보호**:
   * `Ctrl`/`Alt` 수정키가 없는 일반 키 입력 중 `e.isComposing === true` 또는 `e.keyCode === 229`이면 단축키 라우터가 개입하지 않고 즉시 통과시킵니다.
4. **WebView2 브라우저 기본 단축키 차단 (필수 백엔드 설정)**:
   * Release 빌드에서 WebView2의 `AreBrowserAcceleratorKeysEnabled(false)`를 설정(또는 `AcceleratorKeyPressed` 핸들러 차단)하여 Edge WebView2가 `Ctrl+Shift+P`(인쇄), `Ctrl+Shift+T`, `Ctrl+W`, `Ctrl+Tab`, `Alt+Arrows`, `F5`, `F7`을 JavaScript 전달 전에 가로채는 현상을 원천 차단합니다. *(Debug 빌드에서만 DevTools `F12`/`Ctrl+Shift+I` 허용)*

### 4.2 확정 기본 단축키 테이블

| 기능 | 기본 단축키 | 물리 Code 조합 | 활성 컨텍스트 | CommandId |
| :--- | :--- | :--- | :---: | :--- |
| **탐색기 ↔ 터미널 전환** | ``Ctrl + ` `` | `Control+Backquote` | `global` | `pane.toggleMode` |
| **패널 직접 포커스 (1~4)** | `Ctrl + Alt + 1~4` | `Control+Alt+Digit1..4` | `global` | `pane.focusIndex` |
| **패널 방향 포커스 이동** | `Alt + 방향키` | `Alt+Arrow*` | `global` | `pane.focusDirection` |
| **단일 패널 줌 / 복원** | `Ctrl + Shift + Enter` | `Control+Shift+Enter` | `global` | `pane.toggleZoom` |
| **현재 창 좌/우 분할** | `Ctrl + Alt + \` | `Control+Alt+Backslash` | `global` | `pane.split` (`horizontal`) |
| **현재 창 상/하 분할** | `Ctrl + Alt + -` | `Control+Alt+Minus` | `global` | `pane.split` (`vertical`) |
| **현재 창 닫기** | `Ctrl + Alt + X` | `Control+Alt+KeyX` | `global` | `pane.close` |
| **패널 내 새 탭** | `Ctrl + T` | `Control+KeyT` | `global` | `tab.new` |
| **패널 내 탭 닫기** | `Ctrl + Shift + W` | `Control+Shift+KeyW` | `global` | `tab.close` |
| **패널 내 다음/이전 탭** | `Ctrl + Tab` / `Ctrl + Shift + Tab` | `Control+Tab` / `Control+Shift+Tab` | `global` | `tab.cycle` |
| **새 세션 탭 생성** | `Ctrl + Shift + T` | `Control+Shift+KeyT` | `global` | `workspace.new` |
| **세션 탭 닫기** | `Ctrl + Alt + W` | `Control+Alt+KeyW` | `global` | `workspace.close` |
| **세션 탭 이전/다음** | `Ctrl + PageUp` / `PageDown` | `Control+PageUp` / `PageDown` | `global` | `workspace.cycle` |
| **세션 탭 직접 이동 (1~9)** | `Alt + 1~9` | `Alt+Digit1..9` | `global` | `workspace.focusIndex` |
| **경로 동기화 잠금 토글** | `Ctrl + Shift + L` | `Control+Shift+KeyL` | `global` | `sync.toggleLock` |
| **브로드캐스트 입력 토글** | `Ctrl + Shift + B` | `Control+Shift+KeyB` | `global` | `terminal.toggleBroadcast` |
| **쉘 선택 드롭다운** | `Ctrl + Shift + S` | `Control+Shift+KeyS` | `global` | `terminal.openShellMenu` |
| **현재 탭 터미널 종료** | `Ctrl + Shift + K` | `Control+Shift+KeyK` | `global` | `terminal.killActive` |
| **백그라운드 터미널 추적 리스트** | `Ctrl + Shift + M` | `Control+Shift+KeyM` | `global` | `terminal.openBackgroundManager` |
| **프리셋 / 커맨드 팔레트** | `Ctrl + Shift + P` | `Control+Shift+KeyP` | `global` | `preset.openPalette` |
| **터미널 복사 / 붙여넣기** | `Ctrl + Shift + C` / `V` | `Control+Shift+KeyC` / `KeyV` | `terminal` | `terminal.copy` / `paste` |
| **탐색기 필터 입력창** | `Ctrl + Alt + F` | `Control+Alt+KeyF` | `explorer` | `explorer.openFilter` |

### 4.3 컨텍스트 계층 및 통과(Pass-Through) 규칙
* **우선순위**: `modal` > `global` > (`explorer` | `terminal` | `input`).
* **`terminal` 포커스 통과 보장**: `Ctrl+C`, `Ctrl+D`, `Ctrl+L`, `Ctrl+R`, `Ctrl+W`, `Ctrl+B`, `Ctrl+S`, `Ctrl+Z`, `Ctrl+A/E/U/K`, `Tab`, `Esc`, `F1~F12`는 xterm.js/PTY로 100% 그대로 전달됩니다. (`Alt+방향키` 패널 이동 및 `Ctrl+T` 패널 새 탭은 전역 단축키로 동작)
* **`explorer` 포커스 전용 단축키**: `↑/↓/→/←`(트리 이동·펼치기/접기, 폴더 진입 시 첫 항목 자동 포커스 대기), `Enter`(열기), `Alt+Enter`(내장 편집기 즉시 편집 진입), `Backspace`(상위 폴더), `F2`(이름 변경), `F5`(새로고침), `Delete`(휴지통), `Shift+Delete`(영구 삭제), `Ctrl+C/X/V`(파일 클립보드), `Ctrl+A`(전체 선택), `Ctrl+L`(주소창 포커스), `Ctrl+Alt+F`(필터).
* **사용자 커스텀 리매핑**: 설정의 단축키 편집기에서 물리 키 녹화 → `detectShortcutConflicts()`로 동일 컨텍스트 충돌 및 쉘 제어키(`Ctrl+C` 등) 전역 바인딩 경고 표시 → `keybindings.json`에 오버라이드 저장.

---

## 5. 다국어 (i18n) 명세

* **지원 언어**: `ko` (기본값), `en` (`settings.json`에서 즉시 런타임 전환, 재시작 불필요).
* **타입 안전성**: `src/shared/i18n/locales/ko.json`을 기준으로 `TranslationKey` 타입을 추출하며, `en.json`은 `satisfies Record<TranslationKey, string>`으로 컴파일 타임 키 누락을 차단합니다.
* **백엔드 에러 연동**: 백엔드 `AppError.messageKey`와 `params`를 `t(err.messageKey, err.params)`로 렌더링합니다.
