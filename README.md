# 띵즈 (Things)

혼자 매일 쓰는 할 일·일정 앱. iPhone(홈 화면 웹앱)과 회사 Windows PC(Tauri 껍데기, Chrome 웹앱)를 한 서버로 동기화하고, 회사 Outlook 일정과 카카오 톡캘린더 일정을 가져와 보여 주며, 업무 시간에 걸친 개인 일정은 Outlook에 “바쁨”으로 막아 둡니다.

- Things 같은 리스트: 수신함 · 오늘(+오늘 저녁) · 예정 · 언제든지 · 언젠가 · 완료 기록 · 프로젝트/영역/머리글 · 태그 · 휴지통 (이름 바꾸기·삭제는 되돌리기 가능)
- 특정 시각 마감과 리마인더, 반복
- 캘린더 시간 블로킹: 오늘 타임라인과 주간 뷰(`/week`, Alt+4)에 할 일을 끌어 놓기
- 빠른 입력: 앱 안 `Alt+N`, Windows 껍데기 `Ctrl+Alt+T`(앞에 있는 Chrome·Edge 페이지와 Outlook 메일 링크를 붙임), iPhone 단축어(`/add?title=…`), 열쇠로 지키는 `POST /api/quick`(설정 › 단축어 입력. 회의 전사본을 솔박스로 보내는 단축어: [docs/meeting-shortcut.md](docs/meeting-shortcut.md))
- 솔박스 연동: 업무 영역의 할 일을 끝내면 “솔박스에 기록”으로 사내 솔박스의 활동 기록 쓰기 화면을 내용이 채워진 채 연다(설정 › 솔박스, 회사 PC에만 저장)
- 오프라인 우선: 모든 기기에 전체 데이터, 필드 단위 병합(HLC), 웹 푸시 알림

## 구조

| 경로 | 내용 |
|---|---|
| `packages/core` | 모델, 리스트 규칙, 날짜 해석, 반복, 동기화(복제본·HLC) |
| `packages/server` | Hono + SQLite 동기화 서버, 웹 푸시, Outlook·카카오 가져오기·바쁨 쓰기 |
| `packages/web` | React PWA |
| `packages/mcp` | 회사 PC Claude Code용 로컬 MCP 서버(stdio, 기본 조회 전용): 등록과 사용은 [CLAUDE.md](CLAUDE.md#띵즈-mcp-packagesmcp) |
| `apps/windows` | Tauri 2 Windows 껍데기(트레이, 전역 단축키, 설정 › 버전과 업데이트의 버튼으로 앱 업데이트: [docs/deploy.md](docs/deploy.md)) |
| `docs/` | 설계, 구현 계획, [배포 안내(Cloudflare 무료)](docs/deploy.md), [M0 회사 환경 점검표](docs/m0-company-environment-checklist.md) |

## 개발

```bash
npm ci
npm test            # core · server · web 단위 테스트
npm run typecheck
npm run e2e         # Playwright (vite dev + 실제 동기화 서버 + 빌드본)
npm run build:web
cd apps/windows && cargo test -p shell-core
```

로컬 실행: `PORT=8799 ADMIN_SECRET=dev-secret-0123456789 npm start -w packages/server`와 `npm run dev -w packages/web`(`/api`는 8799로 프록시)을 띄우고 설정에서 서버 주소와 비밀번호로 연결합니다.

배포는 [Cloudflare 무료 배포](docs/deploy.md)(PC·도메인 불필요), 회사 PC에서 무엇이 되는지는 [M0 점검표](docs/m0-company-environment-checklist.md)부터 보세요.
