# 해결된 문제.md

> `docs/Problems/Unsolved.md`에서 해결 완료된 문제를 이관·기록하는 아카이브입니다.
> 토큰 절약을 위해 세션 시작 시 전체를 읽지 않으며, 해결 기록 추가 또는 과거 회귀 추적 시에만 선택적으로 열람합니다.

## 작성 규칙
- `date`에는 발견일과 해결일을 함께 기록합니다 (`MM/DD, MM/DD`).
- `goal`의 각 완료 기준을 지켰는지(충족 여부 및 검증 내용) 반드시 작성합니다.
- 완료 기준과 상관없이 함께 추가·개선한 기능이 있다면 `extra`에 명시합니다 (없으면 `없음`).
- 해결 방식에 따라 `Unsolved.md`의 문제 N개를 합치거나 분리하여 작성할 수 있습니다.
- 본 파일에 기록을 마친 뒤 `docs/Problems/Unsolved.md`에서 해결한 문제를 삭제합니다.

## 형식

```markdown
### [문제사항]
- date: [발견일], [해결일]
- content: [핵심 오류 및 원인/해결 요약]
	1. [세부 내용]
- goal: [완료 기준 충족 여부]
	1. [기존 완료 기준 1] — 충족 ([검증/테스트 요약])
- extra: [완료 기준 외 추가한 기능/개선 사항 (없으면 없음)]
```

## 본문

### [Slint Era — v0.3.0+]

### 셋업 경로 불일치 및 배포 폴더(`dist` / `dist-release`) 관리 혼선
- date: 12/16, 12/16
- content: v0.3.0 NSIS 설치 경로가 `$LOCALAPPDATA\Programs\QTerminal`로 변경되고 루트에 `dist/`·`node_modules/`가 잔존하던 문제를 해결.
	1. `packaging/nsis/installer.nsi`의 `InstallDir`을 `$LOCALAPPDATA\QTerminal`로 복원하고 `InstallDirRegKey` 및 `InstallLocation`/`DisplayIcon`/`NoModify`/`NoRepair` 레지스트리 키를 추가.
	2. 루트 `dist/` 및 구 Tauri 잔재 `node_modules/` 삭제, `.gitignore`를 `/target` + `/dist-release` 중심으로 정리.
	3. `scripts/package-release.ps1`이 `Cargo.toml`의 `[workspace.package].version`을 자동 파싱하고 `target\package-stage`에서 임시 스테이징 후 `dist-release\<version>v\`에만 2개 아티팩트(셋업 `.exe`, 포터블 `.zip`)를 출력하도록 단일화.
- goal: 다음 기준 모두 충족
	1. NSIS 기본 설치 경로 `$LOCALAPPDATA\QTerminal` 복원 및 업그레이드 경로 승계 — 충족 (`installer.nsi` 수정 및 NSIS-3.13 빌드 통과: `dist-release\0.3.0v\QTerminal_0.3.0_x64-setup.exe`, 8.30 MB)
	2. `dist/` 및 `node_modules/` 제거, `target/` + `dist-release\<version>v\` 체계 단일화 — 충족 (디렉토리 삭제 및 `package-release.ps1` 실행 검증: `dist-release\0.3.0v` 2개 산출물 생성 확인)
- extra: `package-release.ps1`의 `Cargo.toml` 버전 자동 파싱 추가.

---

### [Legacy Tauri/WebView2 Era — ~v0.2.1 Archive (`v0.2.1-tauri-final`)]

### 파일 및 폴더 생성에 대한 오류
- date: 12/11, 12/11
- content: 파일/폴더 우클릭 후 생성 시 대상 디렉토리 미전달 및 모달 키 입력 버블링으로 발생한 오류 수정
	1. `ExplorerPane`의 우클릭 `onNewFolder`/`onNewFile`이 `contextMenu.targetEntry`를 버리고 `useExplorerActions`가 항상 `currentPath`(현재 탭 루트)에 생성하던 문제를 `resolveCreateTargetDir()` + `createRequest({ kind, targetDir })`로 수정.
	2. `CreateItemModal`이 `ExplorerPane`(`.qt-explorer`) 내부에 마운트된 상태에서 `<input>`의 `keydown`이 상위 `handleKeyDown`으로 버블링되어 type-to-filter 로직에 가로채이던 문제를 모달 `stopPropagation()` + `ExplorerPane.handleKeyDown`의 모달/편집 요소 가드로 이중 차단.
- goal: 다음 기준 모두 충족
	1. 우클릭을 통한 파일 및 폴더 생성 시, 해당 우클릭 대상(디렉토리) 하위에 생성 — 충족 (`resolveCreateTargetDir` 단위 테스트 및 `ExplorerCreate.test.tsx` 우클릭 생성 통합 테스트 통과)
	2. 파일 및 폴더 생성 시 이름 입력이 정상적으로 진행 — 충족 (`ExplorerCreate.test.tsx`에서 `CreateItemModal` 입력 중 필터 바 미오픈·포커스 유지·`Enter` 제출 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. 하위 폴더에 항목 생성 직후 해당 폴더를 트리에서 자동 펼침(`expandFolder`)하고 교차 패널 갱신(`notifyDirsChanged`) 연결.
	2. `CreateItemModal` 상단에 생성 대상 경로(`targetDir`) 표시, 한글 IME 조합 중 `Enter` 조기 제출 방지(`!isComposing`), 모달 닫힘 후 탐색기 포커스 복원.
	3. 동일한 키 입력 누수 방지를 위해 `FavoriteModal`, `ConflictModal`, `ConfirmDeleteModal`에도 `role="dialog"` 및 `onKeyDown` 전파 차단 일괄 적용, 빈 폴더 영역 우클릭 컨텍스트 메뉴 지원 보강(`FileTable.tsx`).

### 터미널 복사붙여넣기 입력 오류
- date: 12/11, 12/11
- content: 터미널에서 `Ctrl+Shift+V` 입력 시 클립보드 텍스트가 두 번 붙여넣기되던 오류 수정
	1. `TerminalInstancePool.handleCustomKey`가 `navigator.clipboard.readText()` → `terminal.paste(text)` 호출 후 `event.preventDefault()`를 호출하지 않아, Chromium/WebView2의 기본 `Ctrl+Shift+V`(서식 없이 붙여넣기) DOM `paste` 이벤트가 `xterm.js`에 추가 전달되던 이중 실행 제거.
	2. `keybindingRouter`가 `xterm-helper-textarea`를 일반 `input` 컨텍스트로 오분류하던 문제를 수정해 `terminal` 컨텍스트로 정상 분류하고, `CommandRegistry`(`terminal.copy`/`terminal.paste`) → `TerminalInstancePool` 단일 경로로 통합.
	3. `TerminalInstancePool.pasteFromClipboard`에 `hostEl` 캡처 단계 단기 네이티브 `paste` 억제 가드(150ms)를 추가하고, `keybindingRouter`에서 `event.repeat` 중복 실행을 차단.
- goal: 완료 기준 충족
	1. 한 번 적용되게 하기 — 충족 (`keybindingRouter.test.ts`에서 `Ctrl+Shift+V` `preventDefault()` + 1회 디스패치·`repeat` 차단 검증, `TerminalInstancePool.test.ts`에서 동일 제스처 중복 네이티브 `paste` 억제 및 1회 `terminal.paste('abcd')` 호출 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. `terminal.copy`(`Ctrl+Shift+C`) 및 `terminal.paste`(`Ctrl+Shift+V`)를 `CommandRegistry`로 통합하여 설정 → 단축키 리매핑과 `terminal` 컨텍스트 쉘 시그널 통과(`Ctrl+C` 등) 보호가 명세대로 일관 동작하도록 정리.

### 포커스 상태 입력 문제
- date: 12/11, 12/11
- content: 키보드 패널 이동(`Ctrl+Alt+방향키` / `Ctrl+Alt+1~4`) 시 논리 포커스(`focusedPaneId`)와 실제 DOM 포커스(`document.activeElement`)가 불일치하던 오류 수정
	1. `ExplorerPane`이 `focusedPaneId` 및 `uiStore.activeModal` 변화를 구독해 DOM 포커스를 해당 패널(`.qt-explorer`, 열려 있는 `InlineFileViewer`, 또는 `filterInputRef`)로 동기화하도록 구현. 마우스로 새 패널 내부 입력창을 직접 클릭한 경우에는 기존 입력 포커스를 보존.
	2. `ExplorerPane`의 type-to-filter에서 중복 예약되던 `requestAnimationFrame(() => filterInputRef.current?.focus())`가 직후 패널 이동 시 포커스를 이전 패널로 되뺏던 레이스 컨디션 제거.
	3. `TerminalPane`이 `activeModal === null`일 때만 포커스를 가져오고, 세션 스폰 전/오프라인 상태(`activeSessionId === null`)에서도 루트 컨테이너(`tabIndex={-1}`)에 포커스를 이동시켜 이전 패널로 `Esc` 등이 누수되지 않도록 보강.
- goal: 다음 기준 모두 충족
	1. 키보드 이동에 대하여 모든 기능이 잘 작동 — 충족 (`ExplorerFocus.test.tsx`에서 키보드 패널 이동 후 `document.activeElement` 전환, 이전 패널 필터바로 `Esc` 비누수, 마우스 클릭 없이 즉시 필터 입력 활성화 검증 통과)
	2. 관련 추가 문제 가능성을 검토하여 확인 요청 — 충족 (체크박스 입력 오판정, 내부 UI 종료 후 포커스 복원, 팝오버 `Esc` 이중 전파, 동일 경로 탭 전환 리셋, 버튼 클릭 후 포커스 잔류 5건을 도출·보고 후 사용자 지시에 따라 `docs/Problems/Unsolved.md`에 등록)
- extra: 완료 기준 외 추가 개선 사항
	1. 없음 (사용자 지시에 따라 기존 이슈 완료 기준만 구현하고 모든 추가 항목은 `docs/Problems/Unsolved.md`로 분리 등록)

### 마크다운 뷰잉 및 편집 불완전 문제
- date: 12/11, 12/11
- content: 마크다운 미리보기에서 `\t` 들여쓰기/공백이 소멸하고, 편집기에서 `Tab` 키가 `\t` 대신 공백 2칸을 입력하던 오류 수정
	1. `src/domain/explorer/markdown.ts`에 4컬럼 탭스톱 기반 중첩 목록 파서(`ul`/`ol`/체크박스 혼합 중첩, `<ol start>` 연속 번호 보존)를 구현하고, 일반 문단(`paraLines.join('\n')`), 인용문(`/^> ?/`), 목록 본문 내 `\t` 문자를 보존.
	2. `MarkdownPreview.tsx` 재귀 리스트 렌더링 및 `viewer.css`에서 미리보기 텍스트 요소(`p`, `.qt-md-text`, `.qt-md-inline-code`, `th/td`)에 `white-space: pre-wrap; tab-size: 4;`, 코드 블록과 편집기(`.qt-viewer__textarea`)에도 `tab-size: 4;` 통일.
	3. 순수 도메인 모듈 `src/domain/explorer/textIndent.ts`(`applyTabIndent`, `applyShiftTabOutdent`)를 분리하고 `InlineFileViewer.tsx`에서 `Tab`(실제 `\t` 삽입 / 다중 줄 일괄 들여쓰기) 및 `Shift+Tab`(단일·다중 줄 일괄 내어쓰기), 수정키·IME 가드, `execCommand('insertText')` 우선 적용(Undo 보존) 및 편집 모드 전환 시 `<textarea>` 자동 포커스를 구현.
- goal: 다음 기준 모두 충족
	1. `\t`에 대하여 미리보기 및 편집 기능이 올바르게 적용될 것 — 충족 (`markdown.test.ts` 중첩 혼합 리스트·문단/인용문/코드 `\t` 보존, `textIndent.test.ts` 5개 케이스, `InlineFileViewer.test.tsx` 미리보기 중첩 DOM·편집기 `\t`/`Shift+Tab` 회귀 테스트 통과)
	2. 관련 추가 문제 가능성을 검토하여 확인 요청 — 충족 (편집기 Enter 자동 들여쓰기, 마크다운 파서 인접 버그, 미리보기 외부 링크 OS 브라우저 연동 3건을 도출·보고 후 사용자 지시에 따라 `docs/Problems/Unsolved.md`에 등록)
- extra: 완료 기준 외 추가 개선 사항
	1. 없음 (사용자 지시에 따라 기존 이슈 완료 기준만 구현하고 모든 추가 항목은 `docs/Problems/Unsolved.md`로 분리 등록)

### 탐색기 포커스·모달·팝오버·탭 전환 5건 일괄 수정
- date: 12/11, 12/11
- content: 체크박스 단축키 차단, 내부 모달/편집 포커스 유실, 팝오버 `Esc` 이중 전파, 동일 경로 탭 전환 상태 잔존, 버튼 클릭 후 포커스 잔류 문제 5건을 통합 해결
	1. **체크박스 단축키 차단**: `ExplorerPane.isEditableOrDialogTarget` 및 `keybindingRouter.isEditableElement`에서 `checkbox`/`radio`/`button` 등 non-text `<input>`을 편집 요소에서 제외.
	2. **내부 모달/편집 포커스 복원 및 자동 포커스**: `ConflictModal`·`ConfirmDeleteModal`에 `tabIndex={-1}` 및 마운트 시 자동 포커스 추가; `AddressBar` 편집 종료, `FileTable` 이름 변경 종료, `ContextMenu`/`FavoriteModal`/`ConflictModal`/`ConfirmDeleteModal` 닫힘 후 `restoreFocus()`(모달·편집 요소 보호 가드 포함)로 탐색기 포커스 복원.
	3. **팝오버 `Esc` 이중 전파 차단**: `ContextMenu`, `DriveBar` 즐겨찾기 메뉴, `ShellMenuPopover`, `LayoutPickerDropdown`의 `Escape` 리스너를 `capture: true`로 전환하고 `preventDefault()`/`stopPropagation()` 적용 (`ShellMenuPopover` 닫힘 시 활성 터미널 포커스 복원).
	4. **동일 경로 탭 전환 리셋**: `ExplorerPane` 상태 리셋 effect 의존성을 `[tab.id, tab.path]`로 확장하고 `setEditingAddress(false)` 추가.
	5. **버튼 클릭 후 포커스 잔류 방지**: `DriveBar`, `AddressBar`, `PaneHeader`, `FileTable`(컬럼 정렬·폴더 펼치기 chevron) 액션 버튼에 `onMouseDown={(e) => e.preventDefault()}` 적용해 마우스 클릭 시 포커스 갇힘을 방지하면서도 키보드 `Tab` 접근성은 유지.
- goal: 5건의 완료 기준 모두 충족
	1. 체크박스 클릭 후 탐색기 단축키 정상 작동 — 충족 (`keybindingRouter.test.ts` 및 `ExplorerFocus.test.tsx` 검증 통과)
	2. 내부 모달 자동 포커스(`Esc` 닫기) 및 모달/편집 종료 후 탐색기 포커스 복원 — 충족 (`ExplorerCreate.test.tsx`, `ExplorerFocus.test.tsx` 통과)
	3. 팝오버 `Esc` 시 하위 패널/터미널 비전파 — 충족 (`ExplorerFocus.test.tsx` `ContextMenu` `Esc` 시 필터바 유지 검증 통과)
	4. 동일 경로 탭 전환 시 로컬 UI 상태 초기화 — 충족 (`ExplorerFocus.test.tsx` 동일 경로 `tab-a`→`tab-b` 전환 시 필터바 초기화 검증 통과)
	5. 버튼 마우스 클릭 시 포커스 잔류·오동작 방지 및 키보드 접근성 유지 — 충족 (`ExplorerFocus.test.tsx` `mousedown` `defaultPrevented` 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. 없음

### 인라인 편집기 자동 들여쓰기·마크다운 파서 보강·외부 링크 OS 브라우저 연동 3건
- date: 12/11, 12/11
- content: 인라인 편집기 `Enter` 자동 들여쓰기, 마크다운 파서 인접 문법 4종 보강, 미리보기 외부 링크의 OS 기본 브라우저 연동을 구현
	1. **편집기 `Enter` 자동 들여쓰기**: `src/domain/explorer/textIndent.ts`에 `applyAutoIndentNewline`을 추가하고 `InlineFileViewer.tsx`에서 선행 `\t`/공백이 있는 줄에서 `Enter` 시 커서 앞 들여쓰기를 자동 유지 (`execCommand('insertText')` 우선 적용으로 Undo 보존).
	2. **마크다운 파서 인접 문법 보강**: `markdown.ts`에 문단 직후 빈 줄 없는 GFM 테이블 감지, `~~~` 및 4개 이상 백틱 코드 펜스, 테이블 컬럼 정렬(`:---`, `:---:`, `---:`) 및 이스케이프 파이프(`\|`) 분리, `__bold__`/`_italic_`(단어 내부 `snake_case` 보호)·백슬래시 이스케이프(`\*` 등)·안전 스킴 이미지(`![alt](https://...)`) 지원 추가 및 `MarkdownPreview.tsx`/`viewer.css` 반영.
	3. **외부 링크 OS 브라우저 연동**: `MarkdownPreview`에 `onOpenExternal` 콜백을 연결하고, Rust `FsAdapter::resolve_open_target`에서 `http://`/`https://` URL의 슬래시(`/`)가 백슬래시(`\`)로 변형되지 않도록 보정해 Windows `ShellExecuteW`로 OS 기본 브라우저 실행을 보장.
- goal: 3건의 완료 기준 모두 충족
	1. `Enter` 입력 시 선행 `\t`/공백 자동 유지 — 충족 (`textIndent.test.ts` 및 `InlineFileViewer.test.tsx` 통과)
	2. 마크다운 4종 인접 구문의 안전한(XSS-free) 파싱·렌더링 — 충족 (`markdown.test.ts` 및 `InlineFileViewer.test.tsx` 통과)
	3. 안전한 외부 링크(`http://`, `https://`) 클릭 시 OS 기본 브라우저 연동 — 충족 (`InlineFileViewer.test.tsx` `onOpenExternal` 호출 및 Rust `fs_adapter::tests::resolve_open_target_preserves_http_urls_and_normalizes_local_paths` 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. 없음

### 프로그램 종료 시 백그라운드 터미널이 모두 강제종료되는 문제
- date: 12/11, 12/11
- content: 일반 ConPTY 세션을 `QTerminal.exe` 프로세스와 분리된 경량 영속 데몬(`qterminal-pty-daemon.exe`)으로 이관하여 앱 종료 후에도 백그라운드 터미널과 추적 상태가 유지되도록 개선
	1. 신규 크레이트 `crates/qterminal-pty-daemon`(보호 DACL Named Pipe 서버, `data_dir` 해시 기반 Named Mutex 단일 인스턴스, 세션별 256KB UTF-8 안전 `OutputRingBuffer` + 분리 상태 OSC 추적, Win32 Job Object 프로세스 트리 완전 종료, 무세션 유예 자동 종료) 및 `qterminal-infra::DaemonPipeTransport` 구현.
	2. `qterminal-core::TerminalManager`에 `PersistentPtyTransportPort`(`list_sessions`, `attach`, `detach`, `update_binding`, `kill_all`, `has_active_elevated_sessions`) 연동 및 `src-tauri` IPC·사이드카 번들링(`build.rs`, `tauri.conf.json`, `scripts/package-release.ps1`) 반영.
	3. 앱 재실행 시 `reconcilePersistedSessions`로 `session.json` 탭에 자동 재바인딩(`terminal_attach` 링버퍼 리플레이)하고, 미매칭/분리(`Detached`) 세션은 `BackgroundTerminalsModal`에서 조회·재연결·직접 종료 가능하도록 구현.
	4. 프리셋 적용(`preset.apply`) 시 워크스페이스 탭에 바인딩된 세션만 정리하고 이미 분리된(`Detached`) 세션은 추적 리스트에 유지하여 사용자가 직접 종료·관리할 수 있도록 반영.
- goal: 다음 기준 모두 충족
	1. 백그라운드 터미널 종료는 단축키, 탭 종료 등의 수단으로 종료 가능하게 함 — 충족 (탭 `×` / `Ctrl+Shift+W`, 신규 전용 단축키 `Ctrl+Shift+K`(`terminal.killActive`), `keepAliveOnSwitch` off 전환 종료 지원)
	2. 백그라운드 터미널 추적 리스트에 사용자가 접근하여 직접 종료 가능하게 함 — 충족 (`BackgroundTerminalsModal`: 하단 상태 바 클릭 / `Ctrl+Shift+M` / 커맨드 팔레트 접근, 개별 이동·재연결·종료 및 전체 종료 지원, `BackgroundTerminalsModal.test.tsx` 통과)
	3. 프로그램이 꺼져도 백그라운드 터미널 추적은 지속되어야 함 — 충족 (`daemon_persistence_integration.rs`에서 클라이언트 완전 해제 후 재접속·세션 생존 확인·링버퍼 리플레이·명시적 종료 검증 통과, `terminal.test.ts` `reconcilePersistedSessions` 단위 테스트 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. 관리자(UAC) 터미널(`qterminal-elevated-helper`) 실행 중 창 닫기 시 보안상 함께 종료됨을 안내하는 확인 다이얼로그(`ElevatedCloseConfirmModal`) 추가(일반 백그라운드 터미널만 실행 중일 때는 확인 없이 즉시 닫히고 데몬에서 유지).
	2. 창 종료 직전 `beforeunload` 세션 즉시 저장 플러시 및 `terminal:sessions-changed` 실시간 상태 바/분리 세션 강조 배지 반영.

### 새 탭 버튼 위치에 대한 불편
- date: 12/11, 12/11
- content: `.qt-pane-tabbar__tabs`의 `flex: 1` 속성 때문에 `+` 버튼이 패널 우측 끝으로 밀리던 레이아웃을 브라우저 형식으로 수정
	1. `src/features/layout/layout.css`에서 `.qt-pane-tabbar__tabs`를 `flex: 0 1 auto; min-width: 0; overflow-x: auto;`로 변경하여 탭이 적을 때는 마지막 탭 바로 오른쪽에 `+` 버튼이 위치하고, 탭이 넘칠 때는 탭 목록만 가로 스크롤되며 `+` 버튼이 탭 스트립 끝에 고정되도록 개선.
	2. `src/features/layout/PaneTabBar.tsx`에서 `role="tablist"`를 `.qt-pane-tabbar__tabs`로 정리하고 `+`/`×` 버튼에 `onMouseDown={(e) => e.preventDefault()}`를 추가.
- goal: 완료 기준 충족
	1. 새 탭 버튼을 마지막 탭의 오른쪽으로 둘 것(브라우저 형식) — 충족 (`PaneTabBar.test.tsx` DOM 순서·ARIA·mousedown 포커스 방지 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. `+`/`×` 버튼 클릭 시 버튼에 포커스가 남지 않도록 `mousedown` 기본 동작 차단 추가.

### 필터 입력 백스페이스 오류
- date: 12/11, 12/11
- content: 필터 바 오픈 시 포커스가 `.qt-explorer` 컨테이너에 남아 `Backspace`가 상위 폴더 이동으로 처리되던 오류를 수정하고, `Ctrl+Alt+F` 명시적 필터 활성화로 전환
	1. `ExplorerPane.tsx`의 type-ahead(단일 문자 즉시 필터 오픈) 분기를 제거하고, `explorer.openFilter`(`Control+Alt+KeyF`, `explorer` 컨텍스트, 기존 단축키 및 `TERMINAL_RESERVED_SIGNALS`와 충돌 0건 확인) 커맨드를 `commandRegistry` 및 `explorerStore.filterFocusRequest`에 연결.
	2. `ExplorerFilterBar.tsx`를 분리하고, `filterOpen` 커밋 직후 `useEffect`에서 `filterInputRef.current.focus()` + `select()`를 보장하여 `activeEl === container` 조기 return으로 포커스가 누락되던 근본 원인 해결.
	3. 필터 `<input>`의 `onKeyDown`에서 `e.stopPropagation()`으로 `Backspace` 및 편집 키의 상위 전파를 차단하고 `Esc` 시 필터 초기화 및 탐색기 포커스 복귀.
- goal: 다음 기준 모두 충족
	1. 백스페이스가 입력에 정상적 반영 — 충족 (`ExplorerFocus.test.tsx`에서 필터 `<input>` 자동 포커스 및 `Backspace` 입력 시 상위 폴더 미이동 검증 통과)
	2. 필터 입력 기능은 입력에 바로 반응하지 않고, `ctrl + alt + f`에 반응하여 입력창이 뜨고 자동 포커스 — 충족 (`keybindingRouter.test.ts`에서 `explorer` 컨텍스트 전용 `Ctrl+Alt+F` 매칭 검증, `ExplorerFocus.test.tsx`에서 일반 문자 미반응·`Ctrl+Alt+F` 오픈 및 자동 포커스 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. `ExplorerFilterBar.tsx` 모듈 분리 및 필터 바 우측 닫기(`✕`) 버튼 추가.

### 터미널 포커스 이동 시 TUI 새로고침 및 강제 상단 스크롤 현상
- date: 12/13, 12/13
- content: 같은 화면 내 패널 간 포커스 이동(`Alt+방향키`/클릭) 및 탭/세션 전환 시 `agy` 등 TUI가 새로고침되거나 위로 강제 스크롤되던 복합 원인 3건을 일괄 수정
	1. `src/features/layout/layout.css`에서 `.qt-pane`(`border: 1px`) ↔ `.qt-pane--focused`(`border: 2px`) 전환 시 뷰포트가 ±2px 변하던 레이아웃 시프트를 제거하고, `border-color` + `::after` 1px 내부 오버레이로 0px 시프트 포커스 강조로 전환.
	2. `src/features/terminal/TerminalInstancePool.ts` 및 `TerminalPane.tsx`에서 `lastSentSize` 기반 리사이즈 중복 차단, `proposeDimensions()` 사전 비교, `ResizeObserver` 0/동일 픽셀 스킵, `focus()` 멱등화, 그리고 `detach()`/`mount()` 간 `viewportY`/`wasAtBottom` 스크롤 스냅샷·복원 구현.
	3. Rust 백엔드 3개 트랜스포트(`qterminal-pty-daemon/src/session_host.rs`, `qterminal-infra/src/terminal/local_conpty.rs`, `qterminal-elevated-helper/src/pty_host.rs`)에도 `last_size` 동일 크기 ConPTY `resize()` 중복 억제 적용.
- goal: 다음 기준 모두 충족
	1. 포커스 테두리 변경 시 뷰포트 레이아웃 시프트 0px 보장 — 충족 (`layout.css` `border` 두께 고정 + `::after` 오버레이)
	2. FE(`TerminalInstancePool`) 및 BE(daemon/local/elevated PTY) 양단에서 동일 `(cols, rows)` resize 중복 호출 차단 — 충족 (`TerminalInstancePool.test.ts` 동일 크기 반복 `fit()`/재마운트 시 `onResize` 0회 검증 + Rust 3개 호스트 반영 및 워크스페이스 클리피/테스트 통과)
	3. `detach()`/`mount()` 시 스크롤 위치 보존 및 `focus()` 멱등화 + 회귀 테스트 추가 — 충족 (`TerminalInstancePool.test.ts` `scrollToBottom`/`scrollToLine` 복원 및 중복 `focus()` 1회 제한 검증 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. 없음 (함께 요청된 분할 템플릿 22종 및 루트 내 즐겨찾기 기능은 별도 기능 개선으로 구현).

### v0.2.0 NSIS 설치 시 `qterminal-pty-daemon` 실행/잠금으로 설치 중단
- date: 12/13, 12/13
- content: 기존 QTerminal 설치본 위에 v0.2.0 NSIS 인스톨러(`QTerminal_0.2.0_x64-setup.exe`)를 실행할 때 백그라운드 영속 데몬(`qterminal-pty-daemon.exe`)이 실행 상태로 바이너리를 잠가 설치가 중단되던 문제 수정
	1. `src-tauri/nsis/hooks.nsh`에 `NSIS_HOOK_PREINSTALL` 및 `NSIS_HOOK_PREUNINSTALL` 훅을 추가하여, 설치/제거 직전에 `qterminal.exe` 종료 확인 후 `qterminal-pty-daemon.exe`를 콘솔 창 노출 없이(`nsExec::ExecToStack` + `taskkill /F /T`) 종료하고 `CheckIfAppIsRunning`으로 `qterminal-pty-daemon.exe` 및 `qterminal-elevated-helper.exe` 파일 잠금 해제를 검증하도록 보강.
	2. `src-tauri/tauri.conf.json`의 `bundle.windows.nsis.installerHooks`에 `"nsis/hooks.nsh"` 연결.
- goal: 다음 기준 모두 충족
	1. `src-tauri/nsis/hooks.nsh` 훅 추가 및 `tauri.conf.json` 연결 — 충족 (`target/release/nsis/x64/installer.nsi` 40행 `!include "...\src-tauri\nsis\hooks.nsh"` 및 `makensis` 무경고 컴파일 확인)
	2. `QTerminal_0.2.0_x64-setup.exe` 재빌드 및 `dist-release/0.2.0v/` 갱신 — 충족 (`QTerminal_0.2.0_x64-setup.exe` `3.08 MiB` 갱신 완료)
- extra: 완료 기준 외 추가 개선 사항
	1. 관리자 헬퍼(`qterminal-elevated-helper.exe`) 실행 중 설치/제거 시에도 사전 잠금 확인(`CheckIfAppIsRunning`)이 동작하도록 함께 보호.

### 특정 TUI(`agy`, `claude code`, `neovim` 등) 진입 시 탭/세션 리스트 터미널 이름 미변경 오류
- date: 2026-12-16, 2026-12-16
- content: PowerShell/Bash/CMD 터미널에서 `agy`, `claude`, `nvim` 등 TUI 앱 진입 시 탭 제목과 세션 리스트의 터미널 이름이 변경되지 않던 4가지 복합 원인을 수정
	1. `crates/qterminal-infra/src/terminal/shell_init.rs`에서 PowerShell `-Command` 시점에 `PSReadLine`이 아직 미로드 상태여서 `Enter` 훅이 등록되지 않던 문제를 수정 — `global:prompt` 최초 호출 시 지연 바인딩(`__qterminal_bind_psreadline`)하고 PowerShell/Git Bash/WSL 모두 표준 `OSC 633;E;<cmd>` + `OSC 133;C`를 방출하도록 개선.
	2. `crates/qterminal-core/src/terminal/osc_parser.rs`에 `OscEvent::CommandLine` (`OSC 633;E`) 파서를 추가하고, `title_tracker.rs`에서 `on_user_input`의 CSI/SS3 이스케이프 시퀀스(방향키·브래킷 붙여넣기) 소비, `C:\...\nvim.exe`·`C:\...\agy.exe`·`C:\path\file - NVIM` 등 Windows 경로형 TUI 타이틀 정규화, 실행 중 `command_title`이 ConPTY 기본 타이틀이나 폴더명 OSC 타이틀에 덮어씌워지지 않도록 분리 보존.
	3. `src/stores/terminalStore.ts`의 `syncFromBackendSessions`에서 `dto.title ?? null`로 백엔드 초기화(`None`)를 정확히 반영하도록 수정하고, `BackgroundTerminalsModal.tsx`에도 감지된 세션 타이틀을 표시.
- goal: 다음 기준 모두 충족
	1. PowerShell/Git Bash/WSL에서 `OSC 633;E` 및 `OSC 133;C` 안정 방출·파싱 — 충족 (`osc_parser::tests::parses_osc_633_e_command_line` 및 `shell_init` 테스트 통과)
	2. `agy`, `claude`, `nvim`, CSI 입력, ConPTY 경로 타이틀, 프롬프트 복귀 회귀 테스트 통과 — 충족 (`title_tracker` 4종 단위 테스트 및 `SessionListPane.test.tsx` 회귀 테스트 통과)
- extra: 완료 기준 외 추가 개선 사항
	1. `btop`, `htop`, `yazi`, `k9s`, `helix`, `lazygit` 등 주요 TUI 앱 정규화 매핑 함께 추가.
	2. 함께 요청된 **백그라운드 터미널 Windows Terminal(`wt.exe`) 실시간 핸드오프 기능**(`qterminal-pty-daemon --attach-console` Raw VT 콘솔 브릿지 + `terminal_popout_wt` + `PaneHeader`/`PaneContextMenu`/`SessionListPane`/`BackgroundTerminalsModal` `↗ WT` 버튼)을 병행 구현.
