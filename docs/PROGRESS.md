# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **v0.1.2 릴리즈 빌드·패키징 완료** (미해결 이슈 **0건** → [Unsolved.md](Problems/Unsolved.md) / 해결 기록 → [Solved.md](Problems/Solved.md))
* **버전**: `0.1.2` (`Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `Cargo.lock` 동기화 완료)
* **배포 산출물** (`dist-release\0.1.2v\`): `QTerminal_0.1.2_x64-setup.exe` (2.82 MB), `QTerminal-0.1.2-windows-x64-portable.zip` (4.05 MB)
* **기준 커밋**: `57d36a2` (`fix: 오류 수정, 0.1.1v`) 이후 v0.1.2 변경사항 전체 미커밋 상태
* **최종 Exit Gate**: 통과 (2026-12-11)
  * `cargo test --workspace --offline`: **147 passed** (`qterminal-protocol` 75, `qterminal-core` 44, `qterminal-infra` 25, `qterminal-elevated-helper` 2, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 65 bindings (`export_bindings` 66 passed) + `pnpm typecheck` / `pnpm build`: 청크 경고 0건 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 17 files / **70 passed** — 우클릭 생성·모달/팝오버/체크박스/버튼 포커스·터미널 단일 붙여넣기·키보드 패널 이동·마크다운 `\t`/확장 문법/자동 들여쓰기/외부 링크 회귀 포함): 통과

---

## 2. Phase 로드맵 & 릴리즈 마일스톤 현황

* [x] **Phase 0~6**: 워크스페이스, 분할 트리, 파일 탐색기, ConPTY 터미널, OSC/DnD/UAC, 프리셋/설정, NFR/패키징
* [x] **v0.1.1**: 즐겨찾기 영구 저장/관리, 폴더 트리 접기 안정화, 인라인 뷰어 한글 인코딩(CP949/UTF-16), 양방향 파일 DnD(포인터 내부 DnD + Win32 OLE 외부 끌어내기)
* [x] **v0.1.2**:
  * **우클릭 생성 & 모달/포커스 안정화**: 우클릭 대상 폴더 자동 생성·자동 펼침, 모달 키 격리·자동 포커스·닫힘 후 포커스 복귀, 키보드 패널 이동(`Ctrl+Alt+화살표/1..4`) DOM 포커스 동기화, 체크박스·팝오버 `Esc`·버튼 포커스 유지 방지, 동일 경로 탭 전환 초기화
  * **터미널 `Ctrl+Shift+V` 단일 붙여넣기**: `xterm-helper-textarea` 컨텍스트 판정·`repeat` 가드·150ms 네이티브 paste 가드로 이중 입력 차단
  * **인라인 마크다운 뷰어/에디터 개선**: `\t` 4칸 탭스톱 보존·다단계 중첩 리스트·확장 문법(`~~~`/다중 백틱 펜스, 정렬·이스케이프 테이블, `__`/`_`, 이미지), 에디터 `Tab`/`Shift+Tab`/`Enter` 자동 들여쓰기(Undo 유지), 외부 링크 기본 브라우저 연동
  * **문제 저장소 워크플로우 및 패키징 구조 개선**: `docs/Problems/` 도입, `scripts/package-release.ps1` 버전별 하위 폴더(`dist-release\<version>v\`) 출력 적용

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. `dist-release\0.1.2v\` 산출물(설치본 또는 포터블)로 실제 Windows 데스크톱 수동 스모크 검증.
2. 수동 검증 통과 후 v0.1.2 변경사항 커밋 및 릴리즈 태그 정리.
3. 신규 이슈·개선 요청 접수 시 `docs/Problems/Unsolved.md` 등록 후 워크플로우 진행.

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

* **v0.1.2 신규/수정 핵심**: 우클릭 생성·모달 키 격리, 터미널 `Ctrl+Shift+V` 단일 붙여넣기, 키보드 패널 이동·체크박스·팝오버 `Esc`·버튼 포커스, 마크다운 `\t`/중첩 리스트/확장 문법/`Tab`·`Enter` 들여쓰기/외부 링크 브라우저 열기.
* **기존 핵심 스모크**: 한글 103/106 IME, `CF_HDROP` 양방향 복붙, 4종 쉘 + 양방향 OSC 동기화, UAC 관리자 쉘, 프리셋/외부앱, NSIS/포터블 패키징.
