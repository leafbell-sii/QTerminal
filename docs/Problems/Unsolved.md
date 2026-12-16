# 미해결 문제.md

## 프로세스
- 프롬프트로 문제 건의 시
	- `##본문` 에서 확인, 없다면 새로 추가
- 문제 해결 시 
	- 해결 문제 `docs\Problems\Solved.md`에 작성
		- 작성 시 완료 기준을 지켰는지, 완료 기준과 상관없이 추가한 기능은 무엇인지 작성
		- 해결 방식에 따라 문제 N개를 합치거나 분리하여 작성하는 것 허용
	- 해결한 문제를 현재 파일에서 삭제

## 형식

```
### [문제사항]
- date: [date], [date]// 발견한 날짜 기록, 해결한 날짜 기록
- content: [핵심 오류]
	1. [기타1]
	2. [기타2]
	...
- goal: [완료 기준]
	1. [기타1]
	2. [기타2]
	...
```

## 본문

### v0.3.0 Pure Rust + Slint 앱 가동 복구 및 v0.2.1 기능 패리티 (Stage 1~2 완료, Stage 3 대기)
- date: 2026-12-16, -
- content: v0.3.0 초기 스켈레톤의 가동 불능 결함(Stage 1 완료) 및 핵심 일상 기능(Stage 2 완료) 구현 후, 나머지 고급 패리티(Stage 3) 진행 예정.
	1. [완료 — Stage 1] 가용 Windows 폰트 자동 해석, SVG/Path 벡터 아이콘 교체, `space-between` 겹침 제거, 증분 ViewModel 갱신, 타이틀바 드래그·더블클릭 최대화·`resize-border-width`·`window-state.json` 복원·`.ico` 임베딩, 터미널 DSR 응답·HiDPI·커서 반전·쉘 폴백.
	2. [완료 — Stage 2] 탐색기 OS 아이콘(`icon_bridge`), 주소창 직접 입력·히스토리·컬럼 정렬·인라인 필터(`Ctrl+Alt+F`)·우클릭 컨텍스트 메뉴·`F2` 이름변경/생성 모달·인바운드 파일 드롭; 터미널 마우스 선택/클립보드 복붙·IME Preedit 오버레이·역방향 CWD 동기화·동기화 잠금·쉘/UAC 메뉴(`Ctrl+Shift+S`)·브로드캐스트 배너(`Ctrl+Shift+B`)·백그라운드 터미널 관리(`Ctrl+Shift+M`); 패널 멀티탭(`Ctrl+T`/`Ctrl+Shift+W`/`Ctrl+Tab`), 워크스페이스 닫기/순환, `session.json` 저장·복원.
	3. [대기 — Stage 3] 드라이브/즐겨찾기 팝오버, 썸네일 격자, 인라인 뷰어 편집·이미지 프리뷰, `SessionListPane`, 프리셋 에디터/신뢰 확인 모달, 설정 6탭 완성, 동적 i18n 바인딩, NFR 계측.
- goal: Stage 2 실기 확인 후 Stage 3을 완료하여 `tauri-v0.2.1-parity-catalog.md` 패리티를 달성한다.
	1. Stage 2 실기 확인: 탐색기·터미널·멀티탭·세션 복원 정상 동작.
	2. Stage 3 완료: 고급 기능·i18n·NFR 계측 및 최종 Exit Gate 통과.
