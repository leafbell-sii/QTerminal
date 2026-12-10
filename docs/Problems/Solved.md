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
