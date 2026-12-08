# QTerminal Project Progress (Living Snapshot)

> **규칙**: 이 파일은 **덮어쓰기(Snapshot)** 방식으로 관리하며 **120줄 이하**를 유지합니다.
> 시간순 일기·수정 파일 나열·로그 전문 금지. 재발견 비용이 큰 사실과 다음 착수 지점만 기록합니다.

---

## 1. 현재 상태 (Current Status)

* **현재 단계**: **Phase 0~6 전체 완료 (v0.1.0 릴리즈 패키징 및 자동 검증 완료)**
* **기준 커밋**: `d33c424` (Initial commit) 이후 Phase 0~6 구현 미커밋 상태
* **최종 Exit Gate**: Phase 6 통과 (2026-12-08)
  * `cargo test --workspace --offline`: **134 passed** (`qterminal-protocol` 70, `qterminal-core` 42, `qterminal-infra` 19 [크래시 격리 3 포함], `qterminal-elevated-helper` 2, `src-tauri` 1)
  * `cargo clippy --workspace --all-targets --offline -- -D warnings`: 경고 0건 통과
  * `ts-rs` 60 bindings (`export_bindings` 61 passed) + `pnpm typecheck` / `pnpm build`: 청크 경고 0건 통과 (`vendor-xterm` 446KB, `vendor-react` 224KB, `index` 134KB)
  * `pnpm lint` (ESLint 계층 경계 포함): 에러·경고 0건 통과
  * `pnpm test` (Vitest 9 files / **45 passed** — `nfr.test.tsx` 3 포함): 통과
  * **릴리즈 패키징 & NFR 실측**:
    * NSIS 설치본: `dist-release/QTerminal_0.1.0_x64-setup.exe` (**2.77 MiB**, `qterminal-elevated-helper.exe` 사이드카 포함)
    * 포터블 패키지: `dist-release/QTerminal-0.1.0-windows-x64-portable.zip` (**4.0 MB**, `portable.flag` 포함)
    * 릴리즈 바이너리 실측 (`scripts/measure-nfr.ps1`): 콜드 스타트 **911.9 ms** (목표 ≤1500 ms), 메인 프로세스 Working Set **35.82 MB** (Private 7.2 MB), 10,000개 항목 정렬/필터/색상 매칭 **≤47 ms** (목표 ≤100 ms), 모드 전환 **<5 ms** (목표 ≤50 ms)

---

## 2. Phase 로드맵 현황

* [x] **Phase 0**: 워크스페이스 스캐폴드 & 가드레일 구축 (`Cargo.toml` 5 crates, Tauri v2, `ts-rs`, ESLint 경계, 토큰/i18n)
* [x] **Phase 1**: 분할 트리 레이아웃 · 패널 탭 · Command Registry · ScanCode 단축키
* [x] **Phase 2**: 파일 탐색기 엔진 & Windows OS 통합 (`CF_HDROP`, 휴지통, `notify`, `qt-icon://`, 가상 스크롤)
* [x] **Phase 3**: ConPTY 터미널 엔진 · 쉘 드롭다운 · `xterm.js` Pool · WebGL 예산 · Broadcast
* [x] **Phase 4**: 양방향 OSC 경로 동기화 · 드래그앤드롭 · UAC Elevated Helper & Named Pipe
* [x] **Phase 5**: 프리셋 · 외부 프로그램 생명주기 · 설정 UI · 영속 저장소/마이그레이션
* [x] **Phase 6**: 성능 NFR 계측/하드닝 · NSIS/포터블 패키징 · 크래시 격리 최종 검증

---

## 3. 다음 착수 작업 (Next Concrete Actions)

1. 아래 **사용자 수동 검증 대기 항목 (Manual Smoke Queue)**을 실제 Windows 데스크톱 세션에서 확인(`dist-release/QTerminal_0.1.0_x64-setup.exe` 또는 포터블 `.zip` 실행).
2. `powershell -ExecutionPolicy Bypass -File scripts\measure-nfr.ps1`를 일반 데스크톱 세션(CIM/WMI 허용)에서 실행해 WebView2 자식 프로세스 포함 유휴/4터미널 메모리 최종 확인.
3. 수동 스모크 통과 후 전체 구현 스냅샷 커밋 및 v0.1.0 태그/배포.

---

## 4. 명세 대비 Delta & 구현 함정 메모 (최대 10줄)

* **로컬 툴체인**: `rustc 1.100.0`, `node v26.13.1`, `pnpm 12.21.0`, WebView2 `158.0.4370.61`, VS 2022 Community MSVC `14.44.35207`.
* **pnpm v12 빌드 스크립트 정책**: `package.json`의 `pnpm.*` 필드는 무시됨 → `pnpm-workspace.yaml`의 `allowBuilds: { esbuild: true }` 사용.
* **샌드박스 내 MSVC 링커 탐색**: `vswhere`/COM 조회 제한으로 `link.exe not found` 발생 시 `vcvars64.bat` 로드 후 `cargo --offline` 실행.
* **Windows ConPTY 외부 강제종료/EOF 함정**: `child.wait()` 직후 `writer`와 `master`를 둘 다 `take()`로 drop해야 외부 `TerminateProcess` 시에도 ConPTY 리더 파이프가 지연 없이 EOF를 전달함.
* **Windows Named Pipe Overlapped & 샌드박스 DACL**: 단일 양방향 Named Pipe 동시 `ReadFile`/`WriteFile` 데드락 방지를 위해 `FILE_FLAG_OVERLAPPED` + 방향별 이벤트 필수. 운영(`ElevatedPipeTransport::new`)은 엄격 DACL 강제.
* **Tauri v2 WebView2 가속키 차단**: `WebviewWindowBuilder::browser_accelerator_keys(cfg!(debug_assertions))`로 Release 차단 / Debug 허용.
* **사이드카 `externalBin` 동기화**: `src-tauri/build.rs`가 `target/<profile>/qterminal-elevated-helper.exe`를 `src-tauri/binaries/qterminal-elevated-helper-x86_64-pc-windows-msvc.exe`로 자동 동기화하며, 릴리즈 패키징은 `pnpm package:release` (`scripts/package-release.ps1`) 사용.
* **FE 계층 주입 패턴**: `features/layout` ↔ `features/explorer`·`features/terminal` 직접 임포트 금지 → `App.tsx`에서 `renderPaneBody` 주입 및 `src/shared/backend/useBackend.ts` 사용.
* **`ts-rs` `BTreeMap` 임포트**: `#[ts(type = "Record<string, T>")]`는 `import type { T }` 생성을 생략하므로 복합 값 타입의 `BTreeMap`에는 기본 매핑(`{ [key in string]?: T }`)을 사용.

---

## 5. 사용자 수동 검증 대기 항목 (Manual Smoke Queue)

* **Phase 1**: 한글 103/106 키보드 IME 조합 중 단축키 오작동 없음, `Lang1`/`Lang2` 통과, ``Ctrl + ` `` 모드 전환, `Ctrl+Alt+1~4` / `Ctrl+Alt+Arrows` 포커스 이동, `Ctrl+Shift+Enter` Zoom 복원, 분할선 드래그·더블클릭(0.5 복원).
* **Phase 2**: 외부 Windows 탐색기 ↔ QTerminal 간 `Ctrl+C`/`Ctrl+X`/`Ctrl+V`(`CF_HDROP`) 양방향 복붙, `Delete`/`Shift+Delete`, `F2` 스마트 이름 변경, `qt-icon://` 아이콘, 우클릭 `Windows 탐색기에서 보기`.
* **Phase 3**: PowerShell/CMD/Git Bash/WSL 쉘 전환(`Ctrl+Shift+S`), 한글 출력, 유지 중 터미널 전환 속도(≤50ms), `Ctrl+C` 쉘 인터럽트 / `Ctrl+Shift+C`/`V` 복붙, `Ctrl+Shift+B` 브로드캐스트.
* **Phase 4**: 터미널 `cd` ↔ 탐색기 양방향 OSC 동기화(에코 루프 없음), `vim`/`python` 실행 중 탐색기 이동 시 stdin 미주입 + `⏳ 동기화 대기` 배지, `Ctrl+Shift+L` 동기화 잠금, 내부/외부 드래그앤드롭, 관리자 쉘 UAC 승인/취소.
* **Phase 5**: `Ctrl+Shift+P` 커맨드 팔레트 프리셋 전환/편집/삭제, 미신뢰 프리셋 시작 명령어 확인 모달, 외부 프로그램 N개 실행(`skip_if_running`/`keep`/`close_graceful`/`terminate`), 설정 모달(테마/밀도/폰트/한·영 i18n/파일 색상/단축키 녹화+충돌 경고/커스텀 쉘), 앱 재시작 시 `session.json` 복원.
* **Phase 6**: NSIS 설치본(`QTerminal_0.1.0_x64-setup.exe`) 설치·제거 및 포터블(`.zip` + `portable.flag`) `./data/` 저장 확인, 일반 세션에서 WebView2 포함 유휴(≤150MB)/4터미널(≤300MB) 메모리 실측.
