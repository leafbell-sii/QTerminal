# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 0~6 완료 + 실사용 UX 피드백 4건 & 탐색기 신규 기능 3건 반영 완료**
* **기준 커밋**: `d33c424` (Initial commit) 이후 전체 구현 미커밋 상태
* **최종 Exit Gate**: 통과 (2026-12-08)
  * `cargo test --workspace --offline`: **141 passed** (`qterminal-protocol` 73, `qterminal-core` 44 [v1→v2 색상 마이그레이션 포함], `qterminal-infra` 21 [파일 미리보기/저장·크래시 격리 포함], `qterminal-elevated-helper` 2, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 63 bindings (`export_bindings` 64 passed) + `pnpm typecheck` / `pnpm build`: 청크 경고 0건 통과
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 10 files / **49 passed** — 트리·마크다운·9종 레이아웃·NFR 포함): 통과

---

## 2. Phase 로드맵 & 추가 마일스톤 현황

* [x] **Phase 0~6**: 워크스페이스, 분할 트리, 파일 탐색기, ConPTY 터미널, OSC/DnD/UAC, 프리셋/설정, NFR/패키징
* [x] **UX 폴리싱 & 탐색기 확장 (v0.1.1-dev)**:
  * CSS 토큰 정합성 복구(우클릭 메뉴·쉘 드롭다운·모달 완전 불투명화 + 뷰포트 클램핑)
  * VS Code 스타일 내장 SVG 아이콘(`FileIcon`, 열린/닫힌 폴더 + 확장자별) & Windows `http://qt-icon.localhost` URL 수정
  * 파일 텍스트 색상 14개 규칙 세분화(`.txt`, `.md`, `.c/.h/.cpp`, `.rs`, `.ts/.js`, `.py` 등) + 라이트 테마 명도 보정 + `file-colors.json` v1→v2 자동 마이그레이션
  * Windows 11 Snap 스타일 3×3 레이아웃 드롭다운(`LayoutPickerDropdown`) + **좌2·우1** 포함 9종 템플릿
  * VS Code 스타일 폴더 인라인 트리 펼치기(`▸`/`▾` 지연 로딩·들여쓰기 가이드·`ArrowLeft`/`ArrowRight`, 더블클릭 이동 유지)
  * 항상 표시 체크박스 + 헤더 전체선택 + 지속형 일괄 작업 바(복사·잘라내기·휴지통/영구 삭제·해제, 조상 경로 중복 제거)
  * `Alt+Click` / 행 호버 `👁` / 우클릭 인라인 파일 뷰어 & 경량 에디터(`Ctrl+S` 저장, 한글 IME 보호, 마크다운 미리보기↔편집, 이미지 미리보기, 바이너리/2MB 초과 가드)

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. 실제 Windows 데스크톱 세션에서 `pnpm tauri dev` 또는 `pnpm package:release` 빌드본으로 신규 7개 UX 항목 및 Manual Smoke Queue 검증.
2. 일반 데스크톱 세션에서 `powershell -ExecutionPolicy Bypass -File scripts\measure-nfr.ps1` 실행해 WebView2 포함 유휴/4터미널 메모리 최종 확인.
3. 수동 검증 통과 후 전체 구현 스냅샷 커밋 및 태그/릴리즈.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **샌드박스 내 MSVC 링커 탐색**: `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Tauri v2 Windows 커스텀 스킴 URL**: WebView2에서는 `qt-icon://localhost/...`가 실패하고 `http://qt-icon.localhost/...` 형식이어야 함(`iconUrl.ts` 수정 완료).
* **CSS 디자인 토큰**: 모든 컴포넌트 CSS는 `tokens.css`의 `--bg-app`/`--bg-surface`/`--bg-elevated`/`--border-subtle`/`--border-default`만 사용(`--color-*`/`--bg-surface-elevated` 금지).
* **Windows ConPTY 외부 강제종료/EOF**: `child.wait()` 직후 `writer`와 `master`를 둘 다 `take()`로 drop해야 `TerminateProcess` 시에도 리더가 즉시 EOF 수신.
* **인라인 뷰어 트리거 & 다중 선택**: `Ctrl+Click`은 기존 다중 선택 유지, 인라인 뷰어/에디터는 `Alt+Click` · 행 호버 `👁` · 우클릭 메뉴로 진입.
* **파일 색상 스키마 v2**: `FILE_COLORS_SCHEMA_VERSION = 2`. v1 기본 7종 규칙만 v2 14종으로 자동 업그레이드하고 사용자 커스텀 규칙은 보존.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **신규 UX 7종**: VS Code 스타일 SVG 아이콘(다크/라이트), 상단 Snap 레이아웃 드롭다운(좌2·우1 등 9종), 우클릭 메뉴·쉘 드롭다운 불투명성, `.txt`/`.c`/`.md`/`.rs` 등 텍스트 색상 구분, 폴더 `▸` 트리 펼치기 & 더블클릭 워크스페이스 이동, 체크박스 일괄 삭제 바(다른 행 클릭 시 체크 유지), `Alt+Click`/`👁` 인라인 뷰어·편집·`Ctrl+S` 저장·마크다운 미리보기·이미지 미리보기.
* **기존 핵심 스모크**: 한글 103/106 IME, `CF_HDROP` 외부 탐색기 양방향 복붙, 4종 쉘 + 양방향 OSC 동기화, UAC 관리자 쉘, 프리셋/외부앱, NSIS/포터블 패키징.
