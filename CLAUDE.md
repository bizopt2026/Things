# 띵즈 (Things) — Claude 작업 안내

혼자 쓰는 할 일·일정 앱. 개요는 [README.md](README.md), 제품 원칙은 [PRODUCT.md](PRODUCT.md), 화면 규칙은 [DESIGN.md](DESIGN.md).

## 구조와 데이터

| 경로 | 내용 |
|---|---|
| `packages/core` | 모델(`model.ts`), 리스트 규칙(`lists.ts`), 오늘·예정(`views.ts`), 태그 상속(`tags.ts`), 날짜 해석(`parse/`), 반복, 동기화(`sync/`) |
| `packages/server` | Hono + SQLite 동기화 서버 |
| `packages/web` | React PWA. 쓰기 규칙은 `src/store/actions.ts` |
| `packages/mcp` | 회사 PC의 Claude Code용 MCP 서버(stdio) — 아래 |
| `apps/windows` | Tauri Windows 껍데기 |

- 저장: 서버의 SQLite `ops` 표에 필드 단위 변경 기록(put/del, HLC 도장)이 쌓이고, 다시 적용해 현재 상태를 만든다. 모든 기기가 전체 데이터를 들고 `POST /api/sync`로 주고받는다.
- 할 일(Todo): 제목, 메모, 상태(open/done/canceled), 시작(when), 마감(deadline: 날짜 또는 시각), 위치(수신함/영역/프로젝트+머리글), 태그(계층, 프로젝트·영역에서 상속), 체크리스트, 반복, 리마인더, 휴지통(`trashedAt`).
- 테스트: `npm test`(core·server·web·mcp), `npm run typecheck`, `npm run e2e`.

## 띵즈 MCP (`packages/mcp`)

회사 PC의 Claude Code가 사내망 안의 띵즈 서버에서 할 일을 조회하고, 켜 두면 추가·완료·마감 변경까지 하는 로컬 MCP 서버.

- **stdio 전용**: Claude Code가 자식 프로세스로 띄워 표준 입출력으로만 대화한다. 포트를 열지 않고 외부 주소도 없다.
- **앱과 같은 길**: 띵즈 서버에 연결된 기기 하나로 동작한다. 읽기는 `GET /api/state`, 쓰기는 `POST /api/sync`. DB 파일은 열지 않는다. 쓰기 규칙은 웹 앱 `actions.ts`와 같다(완료 시 반복 할 일의 다음 회차 생성, 마감 변경 시 자동 알림 이동). `actions.ts`를 바꾸면 `packages/mcp/src/write.ts`도 맞춘다.
- **기본은 조회만**: `THINGS_ALLOW_WRITE=1`일 때만 쓰기 도구가 등록된다. 삭제·휴지통·취소 도구는 없다.
- 결과는 짧은 한국어 텍스트. 목록은 기본 20건(최대 100), 넘치면 "외 N건". 할 일 끝의 `[a1b2c3d4]`가 id(앞 8자리).

### 도구

| 도구 | 쓰기 | 하는 일 |
|---|---|---|
| `list_todos` | | `view`: `today`(오늘, 저녁 포함) · `due_soon`(오늘부터 `days`일, 기본 7일 이내 마감) · `overdue`(지난 마감) · `done`(완료 기록). `tag`·`project`·`area`로 거르기(하위 태그·상속 태그 포함), `limit` |
| `search_todos` | | 제목·메모·체크리스트 키워드 검색. `include_done`으로 완료·취소 포함. 휴지통 제외 |
| `get_todo` | | 단건 상세: 상태, 시작·마감, 위치, 태그, 반복, 체크리스트, 링크, 메모 |
| `list_tags` | | 태그(계층)·영역·진행 중인 프로젝트 이름 |
| `today_summary` | | 오늘 할 일 + 지난 마감 + 이번 주(일요일까지) 마감 + 마감이 된 프로젝트. 일정(캘린더)은 넣지 않음 |
| `add_todo` | ✓ | 제목, 마감(`deadline`), 시작(`when`), 태그(이미 있는 것만 — 없으면 비슷한 이름 안내), 메모, `project`/`area`. 기본 위치 수신함, 목록 맨 위 |
| `complete_todo` | ✓ | 완료. 반복 할 일이면 다음 회차를 만든다. 이미 완료·휴지통이면 거절 |
| `set_deadline` | ✓ | 마감 변경, `clear: true`로 없애기 |

날짜는 `2026-12-15`, `2026-12-15 15:00`, `오늘`, `내일`, `금요일`, `다음주 월`, `내일 오후 3시`처럼 앱의 빠른 입력(Alt+N)과 같은 해석기로 읽는다. 시작(`when`)에는 시각을 넣지 않는다.

### 회사 PC에 등록하기

준비: Node 22, 이 저장소 클론, 저장소 루트에서 `npm ci`. 띵즈 서버는 사내망의 Node 서버(`npm start -w packages/server`, 기본 포트 8787)라고 가정한다. 아래 `<사내 서버>`와 경로는 실제 값으로 바꾼다.

1. 띵즈 앱 설정에서 **기기 연결 코드 만들기**로 6자리 코드를 받는다(10분 유효).
2. 코드로 MCP를 기기로 연결해 토큰을 받는다(PowerShell):
   ```powershell
   $env:THINGS_URL = "http://<사내 서버>:8787"
   node C:\work\Things\packages\mcp\bin\things-mcp.mjs pair 123456
   ```
   토큰이 한 줄 나오고, 기기 id가 함께 표시된다(연결을 끊을 때 필요하니 적어 둔다).
3. Claude Code에 등록한다. 조회만:
   ```powershell
   claude mcp add things --scope user -e THINGS_URL=http://<사내 서버>:8787 -e THINGS_TOKEN=<토큰> -- node C:\work\Things\packages\mcp\bin\things-mcp.mjs
   ```
   추가·완료·마감 변경까지 쓰려면 `-e THINGS_ALLOW_WRITE=1`을 더한다:
   ```powershell
   claude mcp add things --scope user -e THINGS_URL=http://<사내 서버>:8787 -e THINGS_TOKEN=<토큰> -e THINGS_ALLOW_WRITE=1 -- node C:\work\Things\packages\mcp\bin\things-mcp.mjs
   ```
   바꿀 때는 `claude mcp remove things --scope user` 후 다시 등록한다. 확인: `claude mcp list`, Claude Code 안에서 `/mcp`.
4. 선택 환경변수: `TIME_ZONE`(기본 `Asia/Seoul`), `THINGS_DEVICE_NAME`(pair 때 기기 이름, 기본 `Claude Code (MCP)`).

주의
- 토큰은 Claude Code 설정 파일(`~/.claude.json`)에 그대로 저장된다. 회사 PC 계정 밖으로 나가지 않게 한다.
- 연결 끊기: 앱에는 아직 기기 목록 화면이 없다. 다른 기기 토큰으로 `DELETE /api/devices/<기기 id>`를 부르면 토큰이 무효가 된다.
- 띵즈 서버가 Cloudflare에 있으면(`docs/deploy.md`) `THINGS_URL`만 그 주소로 바꾸면 똑같이 동작하지만, 사내망 원칙에서는 사내 Node 서버를 쓴다.

### 사용 예시 (Claude Code에서)

- "오늘 할 일 요약해 줘" → `today_summary`
- "업무 영역에서 마감 지난 것 보여 줘" → `list_todos { view: "overdue", area: "업무" }`
- "#회의 태그로 2주 안에 마감인 것" → `list_todos { view: "due_soon", tag: "회의", days: 14 }`
- "예산 관련 할 일 찾아 줘, 끝난 것도" → `search_todos { query: "예산", include_done: true }`
- "a1b2c3d4 자세히" → `get_todo { id: "a1b2c3d4" }`
- "금요일 3시까지 '분기 보고서 제출' 추가하고 #회사 태그 붙여 줘, 메모는 '재무팀 양식'" → `add_todo { title: "분기 보고서 제출", deadline: "금요일 오후 3시", tags: ["회사"], notes: "재무팀 양식" }`
- "보고서 제출 완료 처리해 줘" → `search_todos`로 id 확인 후 `complete_todo`
- "a1b2c3d4 마감을 다음주 월요일로 미뤄 줘" → `set_deadline { id: "a1b2c3d4", deadline: "다음주 월" }`

출력 예:
```
12/11(금) 요약
■ 오늘 할 일 1건
• 주간 회의 준비 — 시작 12/11(금) · 마감 12/11(금) 17:00 · 업무 · #회의 · 반복 [3f9c2a1b]
■ 지난 마감 1건
• 계약서 검토 — 마감 12/9(수) (지남) · 업무 › 연말 보고 [8d0e4b77]
■ 이번 주 마감 (~12/13(일)) 0건
(없음)
```

### 개발

- 코드: `src/read.ts`(목록·검색·요약·표시), `src/write.ts`(쓰기 규칙), `src/dates.ts`(날짜 입력), `src/client.ts`(서버 API), `src/server.ts`(도구 등록), `src/main.ts`(stdio 진입점, `pair`).
- 테스트: `npm test -w packages/mcp`. `test/server.test.ts`는 메모리 SQLite의 실제 띵즈 서버 앱에 MCP 클라이언트로 도구를 불러 확인하고, stdio 진입점도 띄워 본다.

<!-- handoff:learnings:begin -->
## Session Learnings (auto-updated by handoff)

### Implicit Rules
- Stack: npm workspaces, TypeScript ESM, vitest, Hono server, Temporal polyfill, tsx
- MCP env: THINGS_URL, THINGS_TOKEN, THINGS_ALLOW_WRITE=1, TIME_ZONE (default Asia/Seoul), THINGS_DEVICE_NAME
- Main pushes auto-deploy to Cloudflare Workers (Workers Builds)
- User wants Things on intranet only; no cloud/public endpoints for new work
- When changing web actions.ts write rules, update packages/mcp/src/write.ts too
- User-facing text in Korean

### Key Decisions
- Decision: MCP acts as paired device using only GET /api/state and POST /api/sync — Reason: user forbade direct DB writes; same path as apps keeps sync/HLC semantics
- Decision: write rules mirrored in packages/mcp/src/write.ts from packages/web/src/store/actions.ts (complete creates next repeat occurrence; set_deadline moves 60-min auto reminder) — Reason: web store is browser-bound; user forbade touching existing code
- Decision: write tools not registered unless THINGS_ALLOW_WRITE=1; server instructions explain switch — Reason: default read-only per user
- Decision: no delete/trash/cancel tools — Reason: user rule
- Decision: add_todo accepts only existing tags, suggests similar names — Reason: user confirmed, avoids typo tags
- Decision: today_summary excludes calendar events — Reason: user confirmed
- Decision: dates parsed via core parseQuickEntry (deadline read as '…까지'); when rejects times — Reason: reuse app parser; a time makes an event in app
- Decision: client stamps HLC after max stamp in replica (receive) — Reason: writes must win over newer device stamps despite clock skew
- Decision: bin/things-mcp.mjs registers tsx/esm/api — Reason: run .ts from any cwd without build step
- Decision: pair command prints token to stdout and device id to stderr — Reason: app lacks device revoke UI; id needed for DELETE /api/devices/:id

<!-- handoff:learnings:end -->
