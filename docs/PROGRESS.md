# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **v0.1.1 릴리즈 준비 완료** (Phase 0~6 + UX 1차 7건 + 버그 수정/즐겨찾기/양방향 DnD 4건 완료)
* **버전**: `0.1.1` (`Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json` 동기화 완료)
* **기준 커밋**: `d33c424` (Initial commit) 이후 전체 구현 미커밋 상태
* **최종 Exit Gate**: 통과 (2026-12-08)
  * `cargo test --workspace --offline`: **146 passed** (`qterminal-protocol` 75, `qterminal-core` 44, `qterminal-infra` 24 [UTF-16/CP949 디코딩·Win32 OLE DnD 포함], `qterminal-elevated-helper` 2, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 65 bindings (`export_bindings` 66 passed) + `pnpm typecheck` / `pnpm build`: 청크 경고 0건 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 11 files / **51 passed** — 즐겨찾기 CRUD·트리 접기 레이스 회귀 포함): 통과

---

## 2. Phase 로드맵 & 릴리즈 마일스톤 현황

* [x] **Phase 0~6**: 워크스페이스, 분할 트리, 파일 탐색기, ConPTY 터미널, OSC/DnD/UAC, 프리셋/설정, NFR/패키징
* [x] **v0.1.1 UX 개선 & 핵심 버그 수정**:
  * **즐겨찾기 추가/수정/삭제 & 영구 저장**: `settings.json`(`explorer.favorites`) 동기화, 주소창 `☆/★` 즉시 토글, `DriveBar` 우클릭 수정·순서이동·삭제 및 `+` 추가, 폴더 우클릭 추가, `설정 → 즐겨찾기` 탭 일괄 관리
  * **폴더 트리 접기 오류 수정**: `ExplorerPane`의 `loadDirectory` 의존성 순환(`tree` 객체 의존) 및 무한 감시자 재등록 제거 + `useExplorerTree.refreshExpandedFolders`가 비동기 완료 시 사용자 접기 상태를 덮어쓰지 않도록 수정
  * **인라인 파일 뷰어 수정 & 한글 인코딩 지원**: 동일 의존성 루프로 인한 `setViewingEntry(null)` 즉시 초기화 제거 + `FsAdapter::read_file_preview` UTF-16 LE/BE BOM 및 Windows ANSI(CP949 `MultiByteToWideChar`) 디코딩 보완
  * **양방향 파일 드래그앤드롭 완전 구현**: 포인터 이벤트 기반 내부 DnD(패널↔패널·폴더 행·경로 바·즐겨찾기 칩·터미널 쉘 이스케이프 경로입력, `Ctrl`/`Shift` 실시간 고스트 배지, 충돌 모달, 교차 패널 즉시 갱신) + Tauri 네이티브 외부→내부 폴더 하이라이트/갱신 보강 + 창 이탈 시 Win32 OLE `DoDragDrop`(`SHCreateShellItemArrayFromIDLists` + `IDropSource`)로 외부 Windows 탐색기 끌어내기 지원

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. 실행 중인 `QTerminal.exe` 종료 후 `pnpm package:release`로 `v0.1.1` 설치본(`dist-release/QTerminal_0.1.1_x64-setup.exe`) 및 포터블 ZIP(`dist-release/QTerminal-0.1.1-windows-x64-portable.zip`) 패키징.
2. 실제 Windows 데스크톱 세션에서 v0.1.1 Manual Smoke Queue(즐겨찾기·폴더 접기·인라인 뷰어·양방향 DnD) 최종 확인.
3. 수동 검증 통과 후 v0.1.1 커밋 및 태그 생성.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Tauri v2 Windows 드래그앤드롭 구조**: `dragDropEnabled=true`(기본값)는 WebView2 HTML5 DnD를 차단하므로, 외부→내부 수신용 Tauri `onDragDropEvent`는 유지하고 내부 DnD는 포인터 이벤트(`usePointerFileDrag`), 내부→외부 송신은 메인 STA 스레드 Win32 OLE `DoDragDrop`으로 분리 구현.
* **`windows 0.62` COM `#[implement]`**: proc-macro가 `::windows_core::` 절대 경로를 생성하므로 `qterminal-infra`에 `windows-core` 직접 의존 필요(`BOOL`은 `windows::core::BOOL`).
* **`ExplorerPane` 이펙트 격리 원칙**: `useExplorerTree` 객체 자체를 `useCallback`/`useEffect` deps에 넣지 않고 안정 콜백만 분해; 뷰어/필터/이름변경 초기화는 `[tab.path]` 전용 effect로 분리.
* **인라인 뷰어 인코딩**: UTF-16 LE/BE BOM 및 ANSI(CP949) 파일은 원본 인코딩 보호를 위해 읽기 전용으로 열람되며 푸터에 인코딩 표시.
* **Tauri v2 Windows 커스텀 스킴 URL**: WebView2에서는 `http://qt-icon.localhost/...` 형식 사용.
* **CSS 디자인 토큰**: 모든 컴포넌트 CSS는 `tokens.css`의 `--bg-app`/`--bg-surface`/`--bg-elevated`/`--border-subtle`/`--border-default`만 사용.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **v0.1.1 신규/수정 4종**: 즐겨찾기 추가(`☆`/`+`/폴더 우클릭)·수정/순서이동/삭제(`DriveBar` 우클릭·설정 탭)·재시작 유지, 폴더 `▸`/`▾` 반복 펼치기/접기, 인라인 뷰어(`Alt+클릭`/`👁`/우클릭, UTF-8 및 한글 CP949/UTF-16 `.txt`, `Ctrl+S` 저장, `Esc` 닫기), 양방향 DnD(내부 패널↔패널·폴더·경로바·즐겨찾기·터미널, 외부 탐색기→QTerminal, QTerminal→외부 탐색기/바탕화면).
* **기존 핵심 스모크**: 한글 103/106 IME, `CF_HDROP` 양방향 복붙, 4종 쉘 + 양방향 OSC 동기화, UAC 관리자 쉘, 프리셋/외부앱, NSIS/포터블 패키징.
