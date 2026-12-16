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

### v0.3.0 Pure Rust + Slint 앱 가동 복구 및 v0.2.1 기능 패리티 (Stage 1 완료, 실기 확인 및 Stage 2~3 대기)
- date: 2026-12-16, -
- content: v0.3.0 초기 스켈레톤의 가동 불능 결함(Stage 1 완료) 및 v0.2.1 대비 미연결 UI 기능(Stage 2~3 예정).
	1. [완료 — Stage 1] 가용 Windows 폰트 자동 해석(`Malgun Gothic` + `Cascadia Mono`/`Consolas`), SVG/Path 벡터 아이콘 교체, `space-between` 겹침 제거, 증분 ViewModel 갱신, 타이틀바 전체 드래그·더블클릭 최대화·`resize-border-width: 6px`·`window-state.json` 복원·`.ico` 임베딩, 터미널 DSR(`Event::PtyWrite`) 응답·HiDPI 래스터라이징·`swash` 포맷 분기·커서 반전·쉘 자동 폴백, 탐색기 `show_hidden` 수정.
	2. [대기 — Stage 2~3] 사용자 Stage 1 실기 검증 후 탐색기(OS 아이콘/주소창/컬럼 정렬/우클릭 메뉴/DnD), 터미널(선택 복붙/IME Preedit/쉘 메뉴/UAC/영속 데몬/브로드캐스트), 패널 멀티탭, 프리셋/설정 6탭/i18n 바인딩 순차 구현.
- goal: Stage 1 실기 정상 가동 확인 후 Stage 2~3을 거쳐 v0.2.1 기능 패리티를 달성한다.
	1. Stage 1 실기 확인: 글자 깨짐·겹침 0건, 창 이동/리사이즈/복원 정상, 4분할 탐색기 + 인라인 터미널 정상 동작.
	2. Stage 2~3 완료: `tauri-v0.2.1-parity-catalog.md` 핵심 항목 구현 및 Exit Gate 통과.
