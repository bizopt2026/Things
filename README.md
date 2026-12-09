# 띵즈 (Things)

혼자 매일 쓰는 할 일·일정 앱. iPhone(홈 화면 웹앱)과 회사 Windows PC(Chrome 웹앱, Tauri 껍데기, Chrome 확장)를 한 서버로 동기화하고, 회사 Outlook 일정과 카카오 톡캘린더 일정을 가져와 보여 주며, 업무 시간에 걸친 개인 일정은 Outlook에 “바쁨”으로 막아 둡니다.

- Things 같은 리스트: 수신함 · 오늘(+오늘 저녁) · 예정 · 언제든지 · 언젠가 · 완료 기록 · 프로젝트/영역/머리글 · 태그 · 휴지통 (이름 바꾸기·삭제는 되돌리기 가능)
- 특정 시각 마감과 리마인더, 반복
- 캘린더 시간 블로킹: 오늘 타임라인과 주간 뷰(`/week`, Alt+4)에 할 일을 끌어 놓기
- 빠른 입력: 앱 안 `Alt+N`, Windows 껍데기 `Ctrl+Alt+T`, Chrome 확장 `Ctrl+Shift+Y`, iPhone 단축어(`/add?title=…`)
- 솔박스 연동: 업무 영역의 할 일을 끝내면 “솔박스에 기록”으로 사내 솔박스의 활동 기록 쓰기 화면을 내용이 채워진 채 연다(설정 › 솔박스, 회사 PC에만 저장)
- 오프라인 우선: 모든 기기에 전체 데이터, 필드 단위 병합(HLC), 웹 푸시 알림

## 구조

| 경로 | 내용 |
|---|---|
| `packages/core` | 모델, 리스트 규칙, 날짜 해석, 반복, 동기화(복제본·HLC) |
| `packages/server` | Hono + SQLite 동기화 서버, 웹 푸시, Outlook·카카오 가져오기·바쁨 쓰기 |
| `packages/web` | React PWA |
| `apps/windows` | Tauri 2 Windows 껍데기(트레이, 전역 단축키) |
| `apps/chrome-extension` | Chrome MV3 확장 |
| `docs/` | 설계, 구현 계획, [처음 설치·설정 안내](docs/setup-guide.md), [배포 안내](docs/deploy.md), [Cloudflare 무료 배포](docs/deploy-cloudflare.md), [M0 회사 환경 점검표](docs/m0-company-environment-checklist.md) |

## 개발

```bash
npm ci
npm test            # core · server · web · extension 단위 테스트
npm run typecheck
npm run e2e         # Playwright (vite dev + 실제 동기화 서버 + 빌드본)
npm run build:web
cd apps/windows && cargo test -p shell-core
```

로컬 실행: `PORT=8799 ADMIN_SECRET=dev-secret-0123456789 npm start -w packages/server`와 `npm run dev -w packages/web`(`/api`는 8799로 프록시)을 띄우고 설정에서 서버 주소와 비밀번호로 연결합니다.

처음이라면 [처음 설치·설정 안내](docs/setup-guide.md)를 순서대로 따라 하세요. 배포는 [Cloudflare 무료 배포](docs/deploy-cloudflare.md)(PC·도메인 불필요)나 [docs/deploy.md](docs/deploy.md)(직접 운영하는 서버), 회사 PC에서 무엇이 되는지는 [M0 점검표](docs/m0-company-environment-checklist.md)부터 보세요.
