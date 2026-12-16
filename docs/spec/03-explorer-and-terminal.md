# 03. 파일 탐색기 및 터미널 엔진 명세

> 본 문서는 Windows OS 경계에서 발생하는 엣지케이스(디렉토리 핸들 잠금, GDI 아이콘 누수, WebGL 컨텍스트 한계, OSC 133 실행 중 보호, UIPI/UAC Named Pipe 보안)를 포함하여 탐색기·터미널 코어 엔진의 정확한 동작을 규정합니다.

---

## 1. 파일 탐색기 엔진 (`ExplorerService` + `features/explorer`)

### 1.1 디렉토리 탐색 및 가상 스크롤
* **비동기 읽기**: `explorer_list_dir`는 블로킹 스레드 풀(`tokio::task::spawn_blocking`)에서 실행하여 메인 IPC 스레드를 막지 않습니다.
* **가상화**: 프론트엔드 파일 목록은 `@tanstack/react-virtual`을 사용하여 DOM 노드를 가시 영역(+overscan 10행)으로 제한합니다. 10,000개 항목 폴더에서도 초기 렌더 ≤ 100ms, 스크롤 60fps를 유지합니다.
* **정렬**:
  * 기본: `foldersFirst = true`, 자연수 정렬(Natural Sort: `file2.txt` < `file10.txt`, 대소문자 비구분).
  * 지원 컬럼: `이름(Name)`, `크기(Size)`, `유형/확장자(Ext)`, `수정일(Modified)`.
* **빠른 필터 (`Ctrl + Alt + F`)**:
  * 탐색기 컨텍스트에서 `Ctrl + Alt + F`(`Control+Alt+KeyF`) 입력 시 패널 하단에 경량 인라인 필터 바가 열리고 자동 포커스되어 부분 일치 필터링합니다(일반 문자 입력에 바로 반응하지 않음). `Backspace` 등 편집 키는 필터 입력창에 격리되며, `Esc` 또는 닫기 버튼으로 필터 해제 및 목록 포커스 복귀.
* **경로 바(Address Bar) & 히스토리**:
  * 브레드크럼 클릭으로 상위 경로 즉시 이동, 빈 공간 클릭 또는 `Ctrl+L`로 직접 경로 입력 모드 전환(Windows 환경변수 `%USERPROFILE%`, UNC 경로 `\\server\share`, `\\wsl.localhost\<distro>\...` 지원).
  * 탭별 뒤로/앞으로 히스토리 스택(최대 100개) 유지.

### 1.2 파일 조작 및 Windows 클립보드 (`CF_HDROP`)
* **선택 모델**: 단일 클릭 선택, `Ctrl+클릭` 토글, `Shift+클릭` 범위 선택, `Ctrl+A` 전체 선택, 키보드 `ArrowUp/Down/Home/End/PageUp/PageDown` + `Shift` 범위 확장.
* **클립보드 양방향 호환 (`WinClipboardAdapter`)**:
  * **복사(`Ctrl+C`) / 잘라내기(`Ctrl+X`)**: Win32 `CF_HDROP` (이중 널 종료 UTF-16 `DROPFILES`)와 `RegisterClipboardFormatW("Preferred DropEffect")` (`DROPEFFECT_COPY = 1`, `DROPEFFECT_MOVE = 2`)를 동시에 기록합니다. 잘라내기된 항목은 붙여넣기/해제 전까지 반투명(`opacity: 0.5`)으로 표시합니다.
  * **붙여넣기(`Ctrl+V`)**: Windows 클립보드에서 `CF_HDROP`와 `Preferred DropEffect`를 읽어, 외부 Windows 탐색기나 바탕화면에서 복사한 파일도 QTerminal 패널에 그대로 복사/이동합니다.
  * **이름 충돌 처리**: 대상에 동일 이름이 있으면 충돌 해결 모달(덮어쓰기 / 건너뛰기 / 자동 이름 변경 `foo (1).txt` + "모두 적용" 체크박스) 표시.
* **삭제**:
  * `Delete`: Windows 휴지통으로 이동(`trash` 크레이트 / `IFileOperation`).
  * `Shift+Delete`: 영구 삭제 확인 모달 후 영구 삭제.
* **이름 변경(`F2`)**: 인라인 입력 활성화. 파일은 확장자를 제외한 파일명 본체(stem)만 자동 선택하고, 폴더 및 dotfile(`.gitignore`)은 전체 선택합니다. Windows 금지 문자(`\ / : * ? " < > |`) 입력 시 즉시 인라인 검증 에러 표시.
* **기본 앱 실행 & OS 탐색기 연동**:
  * 더블클릭 / `Enter`: 폴더면 이동, 파일이면 `ShellExecuteW("open")`.
  * 커스텀 우클릭 메뉴: 열기, 이 폴더에서 터미널 열기, 복사/잘라내기/붙여넣기, 경로 복사, 이름 변경, 삭제, 새 폴더/파일, 구분선, **`Windows 탐색기에서 보기(explorer /select)`**.

### 1.3 실시간 폴더 변경 감시 (`WatcherAdapter`) — Windows 핸들 잠금 방지
* `notify` 크레이트(`ReadDirectoryChangesW`)를 사용하되 **비재귀(NonRecursive)** 모드로 현재 열려 있는 탭 경로만 감시합니다.
* **디바운싱**: 파일 생성/수정 폭주 시 `watchId`당 **100ms 디바운스** 후 `fs:dir-changed` 1회 발행.
* **핸들 잠금 방지 (필수 구현 규칙)**:
  * Windows에서 감시 중인 디렉토리는 열린 핸들 때문에 삭제/이름변경 시 `ERROR_SHARING_VIOLATION`이 발생할 수 있습니다.
  * QTerminal 내부에서 `delete_items` / `move_items` / `rename_item` 실행 직전, 대상 경로 및 하위 경로에 걸린 모든 `watchId`를 일시 해제(unwatch)하고 작업 완료 후 살아있는 경로만 재등록합니다.
  * 외부 프로그램에 의해 감시 중인 폴더가 삭제된 경우, 감시 에러를 크래시시키지 않고 존재하는 가장 가까운 상위 폴더로 자동 폴백 이동 + 토스트 알림.

### 1.4 확장자/유형별 색상 구분 & OS 아이콘 캐시
* **색상 구분 (`FileColorMatcher`)**:
  * `settings.explorer.enableFileColorCoding == true`일 때 `file-colors.json`의 활성 규칙을 위에서 아래로 평가하여 파일명 텍스트 색상 및 굵기 적용.
  * 설정 화면에서 규칙 추가/수정/순서 변경/켜기·끄기 가능.
* **OS 아이콘 (`IconCacheAdapter` + `qt-icon://`)**:
  * 일반 파일: 디스크 I/O 없이 확장자만으로 `SHGetFileInfoW(..., SHGFI_USEFILEATTRIBUTES | SHGFI_ICON | SHGFI_SMALLICON)` 호출 (`iconKey = "ext:<ext>"`).
  * 폴더: `iconKey = "dir"` 1회 추출 후 재사용.
  * `.exe`, `.lnk`, `.ico`: 경로별 개별 아이콘 추출(`iconKey = "file:<hash>"`), 최대 512개 LRU 캐시.
  * 추출한 `HICON`은 32-bit BGRA → PNG 변환 직후 **반드시 `DestroyIcon` 호출**하여 GDI 핸들 누수 차단.

### 1.5 Git 상태 표시 (`GitStatusPort` / `GitCliAdapter`)
* **비동기 분리 조회**: 모든 탐색기 창에서 `explorer_get_git_status(path)`를 `explorer_list_dir`와 분리해 비동기 호출합니다. 상위 디렉토리에 `.git`이 없으면 `git.exe`를 실행하지 않고 즉시 `isRepo: false`를 반환합니다.
* **잠금 경합 방지 & 캐싱**: `git --no-optional-locks -c core.quotepath=false status --porcelain=v1 -z -b --ignored=matching -uall` (`CREATE_NO_WINDOW`)를 사용하며, 동일 레포 루트당 `400ms` 단기 캐시로 다중 분할 창 중복 실행을 통합합니다.
* **표시 및 자동 갱신**: 기존 확장자별 파일명 색상을 보존한 채 파일 옆 Git 배지(`M`/`A`/`D`/`R`/`U`/`!`), 변경 파일이 포함된 상위 폴더 집계 점(`●`), `.gitignore` 항목 흐림(`opacity: 0.55`), 주소창 브랜치 배지(`⎇ <branch>`)를 표시합니다. 경로 변경, 폴더 감시, 창 포커스 복귀, 터미널 명령 완료(`executing → idle`) 시 디바운스 재조회합니다.

---

## 2. 터미널 & 쉘 엔진 (`TerminalManager` + `features/terminal`)

### 2.1 쉘 자동 탐지 (`ShellDiscoveryAdapter`)
앱 시작 시(및 설정에서 새로고침 시) 아래 순서로 사용 가능한 쉘을 탐지합니다.

| ShellKind | ID 규칙 | 탐지 방법 |
| :--- | :--- | :--- |
| `pwsh` | `auto:pwsh` | `PATH` 내 `pwsh.exe` 및 `%ProgramFiles%\PowerShell\7\pwsh.exe` |
| `windows_powershell` | `auto:winps` | `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` |
| `cmd` | `auto:cmd` | `%SystemRoot%\System32\cmd.exe` |
| `git_bash` | `auto:gitbash` | 레지스트리 `HKLM\SOFTWARE\GitForWindows\InstallPath` + `%ProgramFiles%\Git\bin\bash.exe` |
| `wsl` | `auto:wsl:<distro>` | 레지스트리 `HKCU\Software\Microsoft\Windows\CurrentVersion\Lxss` 하위 키 `DistributionName` 열거 (서브프로세스 지연 회피, 실패 시 `wsl.exe --list --quiet` 폴백) |
| `custom` | `custom:<uuid>` | `settings.json`의 `customShellProfiles` (사용자 지정 실행파일, 인자, 환경변수 프로필) |

### 2.2 ConPTY 출력 스트리밍 및 `xterm.js` 수명 관리
* **출력 배칭(Coalescing)**: PTY 리더 스레드는 원시 바이트를 최대 **16ms** 또는 **16KB** 단위로 모아 `Channel<PtyStreamEvent::Output>`으로 전송합니다. (대량 로그 출력 시 UI 프리즈 방지)
* **UTF-8 경계 보존**: 청크 분할 시 멀티바이트(한글 등) UTF-8 시퀀스가 중간에 잘리지 않도록 최대 3바이트 잔여 버퍼를 유지한 뒤 Base64 인코딩합니다.
* **스크롤백 상한**: `xterm.js` 생성 시 `scrollback: settings.terminal.scrollbackLines` (기본 `5000`) 적용.
* **세션 유지(Keep-alive) · 영속 데몬(`qterminal-pty-daemon`) · 종료**:
  * 일반(비관리자) ConPTY 세션은 경량 독립 데몬(`qterminal-pty-daemon.exe`, 보호 DACL Named Pipe + 세션별 256KB UTF-8 링버퍼 + Job Object 프로세스 트리 정리)이 소유하여, QTerminal 창을 실수로 닫거나 프로세스가 종료되어도 백그라운드 터미널과 추적 상태가 유지됩니다. 재실행 시 기존 세션은 탭에 자동 재바인딩(`terminal_attach`)되거나 분리(`Detached`) 상태로 **백그라운드 터미널 추적 리스트(`Ctrl+Shift+M` / 상태 바 클릭)**에 표시되어 직접 재연결·종료할 수 있습니다.
  * 탭의 `keepAliveOnSwitch == true` (기본값): 탐색기로 전환 시 PTY 프로세스와 `TerminalInstancePool` 내 xterm 인스턴스를 유지합니다. 패널 헤더에 녹색 점 인디케이터(실행 중 표시)를 표시합니다.
  * `keepAliveOnSwitch == false`: 탐색기 전환 시 `terminal_kill`을 호출하여 PTY를 정리합니다.
  * 명시적 종료 수단: 탭 닫기(`×` / `Ctrl+Shift+W`), 현재 탭 터미널 즉시 종료(`Ctrl+Shift+K`), 백그라운드 터미널 추적 리스트에서 개별/전체 종료.
  * 관리자(UAC) 터미널(`qterminal-elevated-helper`)은 보안상 본체 종료 시 워치독으로 정리되므로, 관리자 터미널이 실행 중일 때 창 닫기 시 확인 다이얼로그를 표시합니다.
* **WebGL 컨텍스트 예산 관리**:
  * 가시 상태의 터미널 패널에만 `@xterm/addon-webgl`을 활성화합니다(최대 4개).
  * 탭이 숨겨지거나 탐색기 모드로 전환되면 `webglAddon.dispose()`를 호출해 GPU/WebGL 컨텍스트를 즉시 반환합니다. `webglAddon.onContextLoss` 발생 시 자동으로 Canvas/DOM 기본 렌더러로 무중단 폴백합니다.

### 2.3 브로드캐스트 입력 (`Ctrl + Shift + B`)
* 토글 활성화 시 앱 최상단에 고대비 경고 배너 표시: `[BROADCAST ON] 가시 터미널 N개에 동시 입력 중 · Ctrl+Shift+B로 해제`.
* **안전 대상 규칙**:
  * 기본 전송 대상은 **현재 화면에 보이는(Visible) 터미널 모드 패널의 활성 탭**으로 한정합니다.
  * 탐색기 모드로 가려져 있거나 비활성 탭에 숨어 있는 백그라운드 터미널에는 **절대 브로드캐스트하지 않습니다** (보이지 않는 쉘에 실수로 파괴적 명령 입력 방지).
  * 사용자가 패널 헤더의 브로드캐스트 체크박스로 특정 가시 터미널을 대상에서 제외할 수 있습니다.
* 프론트엔드는 대상 `sessionIds[]`를 모아 단일 `terminal_write({ sessionIds, data })` 호출로 전송합니다.

---

## 3. 양방향 경로 동기화 (`CWD Sync`) 엔진

### 3.1 비침습 쉘 통합 부트스트랩 (`enableOscCwdSync == true`)
사용자의 `$PROFILE`, `.bashrc`, `.zshrc`를 **절대 수정하지 않고**, 앱이 생성한 읽기 전용 init 스크립트(`<DATA_DIR>/shell-init/`)를 세션 시작 인자로 주입합니다.

| 쉘 | 주입 방식 | 방출 시퀀스 |
| :--- | :--- | :--- |
| **PowerShell (`pwsh` / `winps`)** | `-NoLogo -NoExit -Command ". '<init.ps1>'"` (기존 `prompt` 함수를 래핑해 Starship/Oh-My-Posh 유지) | `OSC 9;9;"<ProviderPath>" BEL` + `OSC 133;A/B/C` |
| **Git Bash** | `--login -i` + 임시 rcfile 래퍼(사용자 `~/.bashrc` 먼저 source 후 `PROMPT_COMMAND`에 훅 추가) | `OSC 9;9;"$(cygpath -w "$PWD")" BEL` + `OSC 133;A/B/C` |
| **WSL (Bash/Zsh)** | `wsl.exe -d <distro> --cd "<winPath>" -- bash --rcfile "<init>"` (Zsh는 `ZDOTDIR` 래퍼) | `OSC 7;file://wsl/<distro><urlEncodedPwd> BEL` + `OSC 133;A/B/C` |
| **CMD** | `cmd.exe /K "prompt $E]9;9;$P$E\$E]133;A$E\$P$G$E]133;B$E\"` | `OSC 9;9;<path> ST` + `OSC 133;A/B` |

* **OSC 파서 (`qterminal-core::osc`)**: PTY 출력 스트림에서 `BEL(\x07)` 및 `ST(\x1b\\)` 종결자를 모두 지원하는 상태 머신 파서로 `OSC 9;9`, `OSC 7`, `OSC 133`을 추출합니다. (분할된 청크에 걸쳐 들어오는 시퀀스도 상태 유지 파싱)
* **WSL 경로 양방향 변환 (`WslPathTranslator`)**:
  * `/mnt/<drive>/<rest>` ↔ `<DRIVE>:\<rest>`
  * 기타 리눅스 경로 `/home/user/proj` ↔ `\\wsl.localhost\<distro>\home\user\proj`

### 3.2 동기화 방향별 동작 및 무한 루프·명령 오염 방지

```mermaid
sequenceDiagram
  participant E as Explorer Tab
  participant M as TerminalManager (Rust)
  participant S as Running Shell (ConPTY)

  Note over E,S: [방향 1] 터미널 cd -> 탐색기 갱신
  S->>M: OSC 9;9 "C:\Projects\api"
  M->>M: 경로 정규화 + 직전 Sync 에코 여부 확인
  alt syncLocked == false && 경로 변경됨
    M->>E: Channel PtyStreamEvent::CwdChanged("C:\Projects\api")
    E->>E: 탐색기 목록 갱신 (역방향 cd 재전송 금지)
  end

  Note over E,S: [방향 2] 탐색기 이동 -> 터미널 cd
  E->>M: terminal_sync_cd(sessionId, "C:\Projects\web")
  M->>M: promptState 확인 (OSC 133)
  alt promptState == idle
    M->>S: shellProvider.format_cd_command("C:\Projects\web") + "\r"
    M->>M: 500ms 에코 억제 토큰 기록
  else promptState == executing (vim, npm dev 등 실행 중)
    M-->>E: { applied: false, reason: "busy_foreground" }
    E->>E: stdin 주입 금지! 헤더에 "동기화 대기" 배지 표시
  end
```

* **핵심 안전장치**: 포그라운드에서 `vim`, `ssh`, `npm run dev`, `python` 등이 실행 중(`promptState == executing`)일 때 탐색기 폴더를 이동해도 **절대 `cd` 문자열을 stdin에 타이핑하지 않습니다.** 사용자가 나중에 프롬프트로 돌아오거나 배지를 클릭할 때 안전하게 동기화합니다.
* **잠금 토글 (`Ctrl + Shift + L`)**: `syncLocked == true`인 탭은 양방향 자동 동기화를 모두 중단하고 헤더에 자물쇠 아이콘을 표시합니다.

---

## 4. 관리자 권한(UAC) 쉘 아키텍처 (`qterminal-elevated-helper`)

Windows UIPI 정책상 본체가 관리자 권한이면 일반 탐색기에서 드래그앤드롭이 차단되므로, **본체는 항상 일반(Medium Integrity) 권한을 유지**하고 관리자 쉘만 별도 상승 헬퍼 프로세스로 분리합니다.

### 4.1 실행 및 보안 핸드셰이크 흐름
1. **지연 기동(Lazy Spawn)**: 사용자가 쉘 드롭다운에서 "관리자 권한으로 실행"을 최초 선택할 때만 헬퍼를 기동합니다(앱 시작 시 UAC 팝업 금지).
2. **Named Pipe 서버 생성 (본체 측)**:
   * CSPRNG 32바이트 16진수 이름 `\\.\pipe\qterminal-elevated-<hex>` 생성.
   * Windows DACL을 **현재 로그인 사용자 SID + `BUILTIN\Administrators` 전용**으로 제한(`Everyone`/`Authenticated Users` 접근 불가).
3. **헬퍼 상승 실행**:
   * 본체가 `ShellExecuteExW(lpVerb="runas", lpFile="qterminal-elevated-helper.exe", lpParameters="--pipe <name> --parent-pid <pid>", nShow=SW_HIDE)` 호출.
   * UAC 거부 시(`ERROR_CANCELLED = 1223`) 즉시 파이프를 닫고 `AppError::UacCancelled` 반환(앱 정상 유지).
4. **인증 및 토큰 검증**:
   * 헬퍼가 파이프에 접속하면 본체는 `GetNamedPipeClientProcessId` + `OpenProcessToken` + `QueryFullProcessImageNameW`로 **(a) 동일 사용자 SID**, **(b) `TokenElevation == true`**, **(c) 실행 파일 경로가 `qterminal-elevated-helper.exe`와 일치**하는지 검증한 뒤 `AuthHello { protocolVersion, parentPid }` 핸드셰이크를 완료합니다.
   * *보안 원칙*: 민감한 비밀값은 타 프로세스가 열람 가능한 CLI 인자로 전달하지 않습니다.
5. **부모 워치독 & 세션 재사용**:
   * 헬퍼 내부 워치독 스레드가 `OpenProcess(SYNCHRONIZE, false, parent_pid)`에 `WaitForSingleObject(INFINITE)`를 겁니다. 본체가 정상 종료되거나 크래시되면 헬퍼는 즉시 모든 상승 ConPTY 자식 프로세스를 정리하고 자동 종료됩니다.
   * 이미 실행 중인 헬퍼가 있으면 추가 관리자 탭 생성 시 UAC를 다시 띄우지 않고 기존 파이프를 재사용합니다.
6. **UI 표시**: 관리자 권한 터미널 패널 헤더에는 명확한 **방패 아이콘 + 강조 라벨(Admin)** 을 표시합니다.

---

## 5. 드래그앤드롭 (Drag & Drop) 및 경로 이스케이프

### 5.1 지원 시나리오
| 출발지 | 도착지 | 동작 |
| :--- | :--- | :--- |
| 내부 탐색기 패널 A | 내부 탐색기 패널 B (폴더 행 또는 배경) | 동일 드라이브 기본 **이동**, 타 드라이브 기본 **복사** (`Ctrl`=강제 복사, `Shift`=강제 이동) |
| 내부 탐색기 패널 | 내부 터미널 패널 | `terminal_format_drop_paths`로 쉘 맞춤 이스케이프 후 커서 위치에 입력 (**개행 `\r` 미포함**) |
| 외부 Windows 탐색기 | 내부 탐색기 패널 | Tauri `onDragDropEvent`로 OS 경로 수신 → 복사/이동 수행 |
| 외부 Windows 탐색기 | 내부 터미널 패널 | Tauri `onDragDropEvent`로 OS 경로 수신 → 쉘 맞춤 이스케이프 후 터미널 입력 |

### 5.2 쉘별 경로 이스케이프 규칙 (`PathEscapeEngine` — `qterminal-core`)
다중 파일 드롭 시 각 경로를 이스케이프한 뒤 공백(` `)으로 연결하고 끝에 공백 1칸을 붙여 이어서 인자를 입력하기 편하게 합니다.

| 쉘 종류 | 입력 예시 (`C:\My Docs\it's ok.txt`) | 이스케이프 출력 |
| :--- | :--- | :--- |
| **PowerShell** | `C:\My Docs\it's ok.txt` | `'C:\My Docs\it''s ok.txt'` (공백/메타문자 없으면 무따옴표 가능) |
| **CMD** | `C:\My Docs\a&b.txt` | `"C:\My Docs\a&b.txt"` (공백 및 `& \| < > ^ ( ) %` 포함 시 큰따옴표) |
| **Git Bash** | `C:\My Docs\it's ok.txt` | `'/c/My Docs/it'\''s ok.txt'` |
| **WSL** | `C:\My Docs\it's ok.txt` | `'/mnt/c/My Docs/it'\''s ok.txt'` |
| **WSL (네이티브 경로)** | `\\wsl.localhost\Ubuntu\home\a b` | `'/home/a b'` |
