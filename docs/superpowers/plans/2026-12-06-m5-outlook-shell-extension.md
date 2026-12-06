# M5 Outlook · Windows 껍데기 · Chrome 확장 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 회사 Outlook 일정을 가져와 보여 주고, 업무 시간에 걸친 개인 일정과 시간 블록을 Outlook에 "바쁨"으로 쓰며, Windows에서 전역 단축키 Quick Entry(Tauri 껍데기 또는 Chrome 확장)를 제공한다. 주간 캘린더 뷰와 M0 회사 환경 점검표를 더한다.

**Architecture:** 서버에 `outlook/` 모듈을 두어 Graph(위임 권한, 인증 코드 + PKCE) 또는 ICS 구독 주소에서 일정을 가져와 `external` 컬렉션에 서버 발신 op로 넣고, 개인 일정·블록을 Graph에 바쁨 일정으로 맞춘다(대응표는 SQLite). 웹 설정 화면이 연결 단계·업무 시간을 다룬다. Windows 껍데기는 Tauri 2로 서버의 웹앱을 싣고, Chrome 확장은 MV3로 `/add` 창을 연다.

**Tech Stack:** 기존 TypeScript 모노레포(core/server/web), Hono, better-sqlite3, Microsoft Graph REST(fetch), Tauri 2(Rust), Chrome MV3, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-personal-todo-app-design.md` (§3 제약, §5.1, §5.5–5.8, §6 M0·M3·M5)

## Global Constraints

- Outlook에 쓰는 일정: 제목은 "바쁨"(또는 설정한 고정 문구), 본문·장소 없음, 민감도 Private, 표시 상태 Busy. 개인 일정의 실제 제목은 절대 쓰지 않는다(§5.7, 반목표).
- 업무 시간 기본 평일 09:00–18:00(`DEFAULT_WORK_HOURS`), 설정에서 변경.
- 가져오기 범위 지난 7일 ~ 앞으로 60일, 15분 주기(§5.7).
- 사용자가 Outlook에서 직접 지운 바쁨 일정은 다시 만들지 않는다.
- 회사 일정은 읽기 전용으로만 표시한다.
- Outlook 토큰은 서버에만 두고 저장 시 암호화한다(ADMIN_SECRET에서 유도한 키, AES-256-GCM).
- 전역 단축키 기본 Ctrl+Alt+Space(§5.8). 링크 첨부는 최선 노력, 실패 시 조용히 생략.
- 기존 규칙: TypeScript 5, 문구는 한국어, 모델 식별자를 산출물에 넣지 않는다.

## Review Focus

1. **Outlook에서 사용자가 지운 바쁨 일정:** 다음 동기화에서 다시 생기면 안 된다(404 → 기억). → Task 2 테스트.
2. **개인 일정 제목 유출:** 어떤 경로(생성·수정·반복 회차)로도 Graph 요청 본문에 실제 제목·장소·메모가 들어가면 안 된다. → Task 2 테스트.
3. **토큰 만료·취소:** refresh 실패 시 연결 상태가 "다시 연결 필요"로 바뀌고 가져오기·쓰기가 멈추며 오류를 반복해 쏟지 않는다. → Task 1 테스트.
4. **ICS의 Windows 시간대 이름과 종일 일정:** `TZID=Korea Standard Time`, `VALUE=DATE`가 정확한 시각·종일로 들어와야 한다. → Task 1 테스트.
5. **이 앱이 만든 바쁨 일정을 회사 일정으로 다시 가져오기:** 가져오기에서 제외돼 Today에 중복 표시되면 안 된다. → Task 2 테스트.

---

### Task 1: Outlook 가져오기 — Graph 인증, ICS, external 반영

**Files:** Create `packages/server/src/outlook/{crypto.ts,graph.ts,ics.ts,importer.ts,routes.ts}`; Modify `main.ts`, `app.ts`(PUBLIC_PATHS에 `/api/outlook/callback`); Test `packages/server/test/outlook-import.test.ts`, `ics.test.ts`

**Interfaces:**
- Produces: `sealToken(secret, json): string`, `openToken(secret, sealed): unknown`; `GraphClient { calendarView(startIso, endIso): Promise<GraphEvent[]>; createEvent(body): Promise<{id}>; updateEvent(id, body): Promise<void>; deleteEvent(id): Promise<void> }` (404는 `GraphNotFound` 오류); `parseIcs(text, from, to): ExternalEvent[]`; `importExternal(hub, events: ExternalEvent[], ownIds: Set<string>): number`(바뀐 op 수); kv 키 `outlook.conn` = `{ level: 1|2|3, tokens?, icsUrl?, status: 'ok'|'reauth'|'error', lastImport?: number, writeWarned?: boolean }`, `outlook.settings` = `{ workHours: WorkHours, busySubject: string }`.
- Routes: `GET /api/outlook` → 상태(토큰 없이), `POST /api/outlook/connect {access:'write'|'read'}` → `{ url }`(인가 주소, state·PKCE 저장), `GET /api/outlook/callback?code&state`(공개, 창에 "연결됨, 이 창을 닫으세요"), `POST /api/outlook/ics {url}`, `PUT /api/outlook/settings`, `DELETE /api/outlook`, `POST /api/outlook/refresh`.
- 환경 변수: `MS_CLIENT_ID`, `MS_TENANT`(기본 `organizations`), `PUBLIC_URL`(리다이렉트 주소 바탕). 없으면 Graph 연결 버튼이 비활성·안내를 보인다.

- [ ] **Step 1: 실패하는 테스트** — `seal/open round-trips and rejects a tampered blob`; `connect returns a Microsoft authorize URL with PKCE and the requested scopes`(write → `Calendars.ReadWrite offline_access`, read → `Calendars.Read offline_access`); `callback exchanges the code (fake token endpoint), stores sealed tokens, sets level 1 when ReadWrite was granted and 2 when only Read`; `refresh failure marks status reauth and stops importing`; `import maps Graph events into external ops and removes vanished ones`; `import skips events whose id is in the busy map (our own)`; `ICS: TZID=Korea Standard Time 09:00 → +09:00, VALUE=DATE → allDay, weekly RRULE with EXDATE expands inside the window`.
- [ ] **Step 2–4:** 구현. Graph·토큰 엔드포인트는 `fetchImpl` 주입으로 시험한다. 서버 발신 op는 기기 이름 `server`의 HLC로 `hub.append`. 주기 실행은 main의 기존 분 단위 타이머에 15분 간격으로 얹는다.
- [ ] **Step 5: 커밋** — `feat(server): outlook import via graph or ics`

### Task 2: "바쁨" 쓰기 — 개인 일정·블록 → Graph

**Files:** Create `packages/server/src/outlook/busy.ts`; DB 테이블 `outlook_busy(source_key primary key, graph_id, start, end, user_deleted integer)`; Test `packages/server/test/outlook-busy.test.ts`

**Interfaces:**
- Consumes: core `shouldMarkBusy`, `busyPayload`, `expandEventOccurrences`, `GraphClient`.
- Produces: `wantedBusy(state, wh, from, to): { key: string; start: ZonedStr; end: ZonedStr }[]`(key = `event:<id>:<start>` 또는 `block:<id>`), `reconcileBusy(db, graph, wanted, subject): Promise<{ created; updated; deleted }>`.

- [ ] **Step 1: 실패하는 테스트** — `a personal event during work hours is created as Busy/Private with the fixed subject and no body or location`(요청 본문 전체를 검사해 제목·장소·메모가 없음을 확인); `an evening event is not written; outlookBusy 'on' forces it, 'off' suppresses it`; `a time block is written as busy`; `moving the event updates the Outlook event; deleting it deletes the Outlook event`; `a 404 on update marks user_deleted and the next reconcile does not recreate it`; `level 2/3 never calls Graph writes and the status says 쓰기 불가`.
- [ ] **Step 2–4:** 구현. 가져오기 직후, 그리고 op 수신 후 30초 디바운스로 reconcile.
- [ ] **Step 5: 커밋** — `feat(server): mirror personal events and blocks to outlook as busy`

### Task 3: 웹 — Outlook 설정, 반영 표시, 주간 뷰

**Files:** Create `packages/web/src/ui/settings/OutlookSection.tsx`, `src/ui/week/WeekView.tsx`; Modify `Settings.tsx`, `EventEditor.tsx`, `Timeline.tsx`, `App.tsx`, `nav`; Test `e2e/outlook.spec.ts`, `e2e/week.spec.ts`

- 설정의 Outlook 구역: 현재 단계("1단계 · 읽기와 바쁨 쓰기" 등)와 마지막 가져오기 시각, "회사 계정 연결(읽기·쓰기)", "읽기만 연결", "ICS 주소로 연결" 입력, 업무 시간(요일 토글·시작·끝), 바쁨 문구, "연결 끊기". 쓰기가 안 되는 단계면 한 번 안내한다.
- 일정 편집기: 단계가 1이 아니고 이 일정이 바쁨 대상이면 "Outlook에 반영 안 됨"을 보인다.
- 블록: 연결된 할 일이 완료되면 블록에 완료 표시(취소선·흐림) — spec §5.5.
- 주간 뷰 `/week`(Alt+7, 사이드바 Upcoming 아래): 월–일 7열 타임라인(07–22시), 일정·회사 일정·블록, 할 일 행을 끌어 놓으면 블록, 일정 클릭 → 편집기.

- [ ] **Step 1: 실패하는 e2e** — `settings shows outlook level and saves work hours`(서버 API는 e2e 서버의 실제 라우트, Graph 미설정 → ICS로 연결), `event editor warns 반영 안 됨 at level 3`, `week view shows an event on its weekday column and a todo dropped on Wed 10:00 becomes a block`, `a block whose todo is done renders as done`.
- [ ] **Step 2–4 → Step 5: 커밋** — `feat(web): outlook settings, busy status and week view`

### Task 4: Windows 껍데기 (Tauri 2)

**Files:** Create `apps/windows/`(`src-tauri/{Cargo.toml,tauri.conf.json,src/main.rs,src/active_url.rs,capabilities/default.json}`, `index.html` 첫 실행 서버 주소 입력), `.github/workflows/windows-shell.yml`

- 메인 창: 저장된 서버 주소의 `/today`를 연다(첫 실행이면 주소 입력 화면). 닫기 → 트레이로 숨김.
- 전역 단축키 Ctrl+Alt+Space(설정 파일로 변경): 작은 Quick Entry 창(560×220, 테두리 없음, 항상 위)에 `/add?close=1&url=<활성 브라우저 주소>&title=<창 제목>`. 저장 후 창이 닫히면 숨긴다.
- 활성 창 URL: Windows UI Automation으로 Chrome·Edge 주소창 값을 읽는다(최선 노력, 실패 시 생략). Outlook 데스크톱 선택 메일은 이번 범위에서 제외(Ruling).
- 트레이: 열기 / 빠른 입력 / 로그인 시 실행 / 종료. 네이티브 알림은 웹 푸시로 대신한다(Chrome·WebView2가 받음).
- CI: `windows-latest`에서 `tauri build`(NSIS 설치 파일) 후 산출물 업로드.

- [ ] **Step 1: 실패하는 테스트** — Rust 단위 테스트 `quick_entry_url encodes url and title and adds close=1`, `normalize_server strips trailing slash and requires http(s)`.
- [ ] **Step 2–4:** 구현, `cargo test`(호스트), `cargo check --target x86_64-pc-windows-msvc`(가능하면), CI 빌드 통과.
- [ ] **Step 5: 커밋** — `feat(windows): tauri shell with global quick entry and tray`

### Task 5: Chrome 확장 (MV3)

**Files:** Create `apps/chrome-extension/{manifest.json,background.js,options.html,options.js,addUrl.js}`; Test `apps/chrome-extension/test/addUrl.test.ts`, `packages/web/e2e/extension.spec.ts`

- 단축키 `Ctrl+Shift+Y`(기본 제안, chrome://extensions/shortcuts에서 바꿀 수 있음)와 툴바 버튼: 현재 탭 제목·주소를 담아 `/add?close=1&title=&url=` 팝업 창(560×260)을 연다.
- 오른쪽 클릭 메뉴 "할 일에 추가": 페이지·링크·선택한 글(선택 글은 제목, 페이지 주소는 링크).
- 옵션: 서버 주소(저장 전 `/api/health` 확인).

- [ ] **Step 1: 실패하는 테스트** — `addUrl builds /add with close=1 and encoded title/url`, `selection text becomes title and page url the link`; e2e: 확장을 불러온 Chromium에서 서비스 워커의 동작을 호출하면 `/add?…` 창이 열리고 저장하면 할 일이 링크와 함께 생긴다.
- [ ] **Step 2–4 → Step 5: 커밋** — `feat(extension): chrome quick add with current tab link`

### Task 6: M0 점검표와 배포 안내

**Files:** Create `docs/m0-company-environment-checklist.md`, `docs/deploy.md`; Modify 루트 `README.md`

- M0 점검표(한국어, 체크박스): (1) 껍데기 설치·실행·전역 단축키 (2) Chrome 웹앱 설치·확장 설치 (3) 회사 네트워크에서 서버 접속 (4) Graph 읽기/쓰기 동의, ICS 게시 — 각 항목에 확인 방법, 결과별 다음 단계(Windows 1/2/3, Outlook 1/2/3).
- 배포 안내: 서버 실행(Docker/Node), HTTPS(Cloudflare Tunnel 또는 Tailscale Funnel 예시), 환경 변수, Azure 앱 등록(리다이렉트 URI, 위임 권한), iPhone 홈 화면 추가·알림, 백업.
- [ ] **Step 1: 문서 작성, 링크·명령 확인 → Step 2: 커밋** — `docs: m0 checklist and deploy guide`
