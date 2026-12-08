# 카카오 톡캘린더 가져오기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 서버가 카카오 로그인(OAuth)으로 받은 토큰으로 톡캘린더 REST API를 불러, 사용자의 카카오 일정을 Outlook 일정과 나란히 `external` 컬렉션에 읽기 전용으로 가져온다.

**Architecture:** `packages/server/src/kakao/`에 Outlook 모듈과 같은 구조로 OAuth 클라이언트(`api.ts`)와 동기화·라우트(`routes.ts`)를 둔다. `importExternal`을 출처 접두어(`o:` / `k:`)별로 범위를 나눠, 두 출처가 서로의 일정을 지우지 않게 한다. 웹은 외부 일정의 id 접두어로 "Outlook"/"카카오" 태그와 안내 문구를 고르고, 설정에 카카오 연결 섹션을 둔다.

**Tech Stack:** TypeScript, Hono, SQLite(node·Durable Object), Temporal polyfill, React, Vitest, Playwright.

**Spec:** 별도 스펙 없음. 이 계획의 "결정 사항"이 스펙이며, 상위 설계는 `docs/superpowers/specs/2026-12-06-personal-todo-app-design.md`. 카카오 API 사실은 2026-12-08 공식 문서(developers.kakao.com `talkcalendar/rest-api`, `talkcalendar/common`, `kakaologin/rest-api`)에서 확인.

## 결정 사항

- 혼자 쓰는 앱이므로 사용자 본인이 카카오 앱의 **멤버**다. 문서상 사용 권한 신청 없이도 앱 멤버는 톡캘린더 API를 쓸 수 있으므로 **"추가 기능 신청"은 하지 않는다**(쿼터가 부족하면 그때 신청).
- 범위: **읽기 전용 가져오기만**. 카카오 일정을 Outlook "바쁨"으로 반영하는 일은 이 계획 밖(후속 과제).
- 가져오는 창은 Outlook과 같다: `IMPORT_BACK_DAYS = 7`, `IMPORT_AHEAD_DAYS = 60` (오늘 기준, `d.zone`).
- 구독 캘린더(공휴일·스포츠 등)는 **가져오지 않는다**: `filter=SUBSCRIBE`로 받은 캘린더 id의 일정은 버린다.
- 반복 일정은 목록 API가 회차별 id(`<eventid>_<시작>`)로 펼쳐 주므로 **그 id를 그대로 sourceId로 쓴다**. 서버에서 RRULE을 펼치지 않는다.
- 위치는 목록 응답(EventBrief)에 없으므로 **가져오지 않는다**(상세 API 호출 N회를 피함).
- 음력 일정(`lunar`)도 목록 응답의 `start_at`/`end_at`을 그대로 쓴다.
- PKCE는 문서에서 확인되지 않아 쓰지 않는다. `state`로 CSRF를 막고, `client_secret`은 설정돼 있으면 보낸다.

## Global Constraints

- 동의 항목(scope): `talk_calendar` 하나.
- Authorize: `GET https://kauth.kakao.com/oauth/authorize` (`response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`).
- Token: `POST https://kauth.kakao.com/oauth/token`, `application/x-www-form-urlencoded;charset=utf-8`. 교환: `grant_type=authorization_code, client_id, redirect_uri, code[, client_secret]`. 갱신: `grant_type=refresh_token, client_id, refresh_token[, client_secret]`.
- 갱신 응답에 `refresh_token`이 **없을 수 있다**(만료 1개월 넘게 남은 경우). 없으면 기존 refresh token을 유지한다.
- 일정 목록: `GET https://kapi.kakao.com/v2/api/calendar/events?from=…&to=…&time_zone=…&limit=1000`, `from`/`to`는 RFC3339 UTC(`2026-12-01T00:00:00Z`), **`to - from` ≤ 31일**. 다음 페이지는 응답의 `has_next`/`after_url`을 그대로 따라간다.
- 캘린더 목록: `GET https://kapi.kakao.com/v2/api/calendar/calendars?filter=SUBSCRIBE` → `subscribe_calendars[].id`.
- 환경 변수: `KAKAO_CLIENT_ID`(REST API 키), `KAKAO_CLIENT_SECRET`(선택). 리디렉션 URI: `${PUBLIC_URL}/api/kakao/callback`.
- KV 키: `kakao.conn`, `kakao.pending`. 외부 일정 row id 접두어: Outlook `o:`(기존 그대로), 카카오 `k:`.
- 토큰은 기존 `sealToken`/`openToken`(`packages/server/src/outlook/crypto.ts`)으로 암호화해 저장한다. 평문 저장 금지.
- 화면 문구는 한국어, 기존 Outlook 섹션의 말투를 따른다.

## Review Focus

1. **한쪽 출처를 끊거나 비우면 다른 쪽 일정이 사라지는 문제**: Outlook 연결 해제(`DELETE /api/outlook`)나 ICS 가져오기가 `k:` 일정을 건드리면 안 되고, 반대도 마찬가지 → Task 1 테스트.
2. **31일 제한을 넘는 요청**: 68일 창을 한 번에 요청하면 API가 거절한다. 구간이 31일 이하로 나뉘고 경계 일정이 중복되지 않아야 한다 → Task 3 테스트 `splits the window into ≤31-day chunks`.
3. **갱신 응답에 refresh_token이 빠진 경우** 기존 토큰을 잃으면 다음 갱신에서 연결이 끊긴다 → Task 2 테스트.
4. **refresh token 만료·동의 철회**(`invalid_grant`, API 401): 연결을 `reauth`로 표시하고 기존 카카오 일정은 그대로 둔다(빈 목록으로 덮어쓰지 않음) → Task 3 테스트.
5. **종일 일정의 날짜 밀림**: UTC 자정으로 오는 종일 일정이 서울 기준 하루 밀리지 않아야 한다 → Task 2 테스트 `all-day event stays on its date`.

---

### Task 0: 실제 API 응답 확인 (수동, 코드 없음)

문서 일부(목록 응답 필드, 종일 일정의 시각 표기, 구독 캘린더 포함 여부)는 요약본으로만 확인됐다. 구현 전에 실제 응답으로 고정한다.

- [ ] **Step 1:** [Kakao Developers](https://developers.kakao.com)에서 앱 생성 → 카카오 로그인 활성화 → 리디렉션 URI 등록(`https://<배포 주소>/api/kakao/callback`, 로컬은 `http://localhost:8799/api/kakao/callback`) → 동의 항목 `talk_calendar` 설정 → REST API 키와 클라이언트 시크릿 확인.
- [ ] **Step 2:** 톡캘린더에 시험 일정 4개를 만든다: 시간 일정 1개, 종일 일정 1개, 매주 반복 일정 1개, 음력 일정 1개. 구독 캘린더(예: 공휴일) 1개를 구독해 둔다.
- [ ] **Step 3:** 브라우저로 authorize URL을 열어 code를 받고, curl로 토큰 교환 후 `GET /v2/api/calendar/events?from=…&to=…&limit=1000`와 `GET /v2/api/calendar/calendars?filter=SUBSCRIBE`를 호출한다.
- [ ] **Step 4:** 응답의 개인 정보(제목, 이메일 등)를 가짜 값으로 바꿔 `packages/server/test/fixtures/kakao-events.json`, `packages/server/test/fixtures/kakao-calendars.json`으로 저장한다. 아래 내용을 확인해 이 계획의 "결정 사항"과 다르면 고친다: `events[].id`, `title`, `calendar_id`, `time.start_at`, `time.end_at`, `time.all_day`, `has_next`, `after_url`, 종일 일정의 `end_at`이 배타적(다음 날 0시)인지 여부.
- [ ] **Step 5:** Commit

```bash
git add packages/server/test/fixtures/kakao-*.json docs/superpowers/plans/2026-12-08-kakao-talk-calendar-import.md
git commit -m "test: record Kakao Talk Calendar API fixtures"
```

---

### Task 1: 외부 일정을 출처별로 나눠 가져오기

**Files:**
- Modify: `packages/server/src/outlook/importer.ts:25-51` (`importExternal`)
- Modify: `packages/server/src/outlook/routes.ts:186` (`DELETE /api/outlook`)
- Test: `packages/server/test/outlook-import.test.ts`

**Interfaces:**
- Produces: `export type ExternalSource = 'o:' | 'k:'` 와 `importExternal(hub: Hub, events: (Omit<ExternalEvent,'id'> & { sourceId: string })[], now: number, prefix: ExternalSource = 'o:'): number` — row id는 `prefix + sha1(sourceId)[0..20]`, 삭제 대상은 id가 `prefix`로 시작하는 기존 row뿐.

- [ ] **Step 1: 실패하는 테스트 작성** (`outlook-import.test.ts`에 추가)

```ts
test('each source replaces only its own external rows', () => {
  const { hub } = setup();
  const ev = (t: string) => ({ title: t, start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false });
  importExternal(hub, [{ ...ev('회의'), sourceId: 'g1' }], 1, 'o:');
  importExternal(hub, [{ ...ev('저녁 약속'), sourceId: 'k1' }], 2, 'k:');
  importExternal(hub, [], 3, 'o:');
  expect(hub.replica().state.external.map((e) => e.title)).toEqual(['저녁 약속']);
  expect(hub.replica().state.external[0]!.id.startsWith('k:')).toBe(true);
});
```

그리고 `DELETE /api/outlook` 후에도 `k:` row가 남는지 확인하는 라우트 테스트 `outlook disconnect keeps kakao events`를 같은 파일에 추가한다.

- [ ] **Step 2:** `npm test -w packages/server -- outlook-import` → FAIL (`'o:'` 빈 가져오기가 `k:` row를 지움).
- [ ] **Step 3:** `importExternal`에 `prefix` 인자를 추가한다. `current`는 id가 `prefix`로 시작하는 row만 담고, `rowId`의 `'o:'`를 `prefix`로 바꾼다. 기존 호출은 기본값 `'o:'`로 그대로 동작한다(기존 Outlook row id는 바뀌지 않음).
- [ ] **Step 4:** `npm test -w packages/server` → 전부 PASS.
- [ ] **Step 5:** Commit — `git commit -m "fix: scope external import by source so calendars don't erase each other"`

---

### Task 2: 카카오 OAuth·API 클라이언트

**Files:**
- Create: `packages/server/src/kakao/api.ts`
- Test: `packages/server/test/kakao-api.test.ts`

**Interfaces:**
- Consumes: Task 0 fixture.
- Produces:
  - `interface KakaoConfig { clientId: string; redirectUri: string; clientSecret?: string }`
  - `interface KakaoTokens { access: string; refresh: string; expiresAt: number; refreshExpiresAt?: number }`
  - `class KakaoAuthError extends Error {}`
  - `kakaoAuthorizeUrl(cfg: KakaoConfig, state: string): string`
  - `exchangeKakaoCode(cfg, code: string, f: typeof fetch, now: number): Promise<KakaoTokens>`
  - `refreshKakaoTokens(cfg, t: KakaoTokens, f, now): Promise<KakaoTokens>`
  - `interface KakaoEvent { id: string; title?: string; calendar_id?: string; time: { start_at: string; end_at: string; time_zone?: string; all_day?: boolean; lunar?: boolean } }`
  - `interface KakaoClient { listEvents(fromUtc: string, toUtc: string, zone: string): Promise<KakaoEvent[]>; subscribedCalendarIds(): Promise<Set<string>> }`
  - `kakaoClient(getToken: () => Promise<string>, f: typeof fetch): KakaoClient`
  - `fromKakao(e: KakaoEvent, zone: string): Omit<ExternalEvent, 'id'>`

- [ ] **Step 1: 실패하는 테스트 작성** — 가짜 `fetch`로 요청을 기록하는 방식(`outlook-import.test.ts`의 `fakeMs`와 같은 형태):
  - `authorize url carries talk_calendar scope and state`: URL 호스트 `kauth.kakao.com`, `scope=talk_calendar`, `response_type=code`, `state` 일치.
  - `exchange sends client_secret only when configured`: 본문에 `grant_type=authorization_code`, `code`, `redirect_uri`; `clientSecret` 없으면 `client_secret` 없음.
  - `refresh keeps the old refresh token when the response omits it`: 응답 `{ access_token: 'a2', expires_in: 43199 }` → 결과 `refresh === 기존값`, `expiresAt === now + 43199_000`.
  - `invalid_grant on refresh throws KakaoAuthError`: 400 `{ error: 'invalid_grant' }` → `KakaoAuthError`. 500 → 일반 `Error`.
  - `listEvents follows after_url until has_next is false`: 첫 응답 `{ events:[e1], has_next:true, after_url:'https://kapi.kakao.com/v2/api/calendar/events?next_page_token=T' }`, 둘째 `{ events:[e2], has_next:false }` → `[e1,e2]`, 둘째 요청 URL이 `after_url` 그대로.
  - `api 401 throws KakaoAuthError`.
  - `timed event converts to the zone`: fixture의 시간 일정 → `start`가 `Asia/Seoul` zoned 문자열, `allDay: false`.
  - `all-day event stays on its date`: fixture의 종일 일정 → `start`의 날짜가 카카오에서 보이는 날짜와 같고, `allDay: true`, `end`는 Task 0에서 확인한 배타적 끝 규칙을 따름.
  - `missing title becomes (제목 없음)`.
- [ ] **Step 2:** `npm test -w packages/server -- kakao-api` → FAIL (모듈 없음).
- [ ] **Step 3:** `api.ts` 구현. 토큰 요청은 `graph.ts`의 `token()`과 같은 오류 분류를 쓴다(`invalid_grant`·`invalid_client`·`unauthorized_client`만 `KakaoAuthError`, 나머지는 재시도 가능한 `Error`). API 호출은 `Authorization: Bearer`, 401 → `KakaoAuthError`, 그 밖의 실패 → `Error`. 페이지 따라가기는 최대 50회. `fromKakao`는 `start_at`/`end_at`을 `Temporal.Instant`로 읽어 `zone`으로 바꾸고, 종일 일정은 `fromGraph`처럼 날짜의 자정 zoned 값으로 만든다.
- [ ] **Step 4:** `npm test -w packages/server -- kakao-api` → PASS.
- [ ] **Step 5:** Commit — `git commit -m "feat: Kakao OAuth and Talk Calendar client"`

---

### Task 3: 카카오 동기화와 라우트

**Files:**
- Create: `packages/server/src/kakao/routes.ts`
- Modify: `packages/server/src/app.ts:10` (`PUBLIC_PATHS`에 `'/api/kakao/callback'` 추가)
- Test: `packages/server/test/kakao-import.test.ts`

**Interfaces:**
- Consumes: Task 1 `importExternal(..., 'k:')`, Task 2 전부, `sealToken`/`openToken`, `IMPORT_BACK_DAYS`/`IMPORT_AHEAD_DAYS`(outlook/routes.ts에서 import).
- Produces:
  - `interface KakaoDeps { db: Db; hub: Hub; adminSecret: string; cfg?: KakaoConfig; fetchImpl: typeof fetch; now: () => number; zone: string }`
  - `interface KakaoConn { sealed: string; status: 'ok' | 'reauth' | 'error'; lastImport?: number; lastError?: string }`
  - `createKakaoSync(d: KakaoDeps): { importNow(): Promise<number> }`
  - `kakaoRoutes(d: KakaoDeps, onChange?: () => void): (app: Hono<Env>) => void`
  - `importWindows(today: Temporal.PlainDate, zone: string): [fromUtc: string, toUtc: string][]` (export, 테스트용)
  - 라우트: `GET /api/kakao` → `{ configured: boolean, connected: boolean, status, lastImport, lastError }`; `POST /api/kakao/connect` → `{ url }`; `GET /api/kakao/callback`(공개); `POST /api/kakao/refresh` → `{ imported }`; `DELETE /api/kakao` → `{ ok: true }`.

- [ ] **Step 1: 실패하는 테스트 작성** (`outlook-import.test.ts`의 `setup` 패턴, 가짜 kauth·kapi):
  - `splits the window into ≤31-day chunks`: `importWindows(2026-12-08, 'Asia/Seoul')`가 2026-12-01 00:00 KST부터 2027-02-06 00:00 KST까지를 빈틈·겹침 없이 덮고, 각 구간이 31일 이하.
  - `connect → callback stores sealed tokens and imports`: connect의 `state`로 callback 호출 → 200 HTML, `kakao.conn`에 `sealed`가 있고 평문 access token이 DB 문자열에 없음, `external`에 `k:` 일정이 생김.
  - `callback rejects a wrong or expired state` (10분 TTL, Outlook과 같음).
  - `events from subscribed calendars are skipped`.
  - `recurring occurrences keep distinct rows`: `e1_20261208T010000Z`, `e1_20261215T010000Z` → row 2개.
  - `expired refresh marks reauth and keeps existing events`: 첫 가져오기 성공 → 시간을 넘겨 갱신이 `invalid_grant` → `status: 'reauth'`, `k:` 일정 수 그대로.
  - `a failing chunk keeps existing events`: 두 번째 구간이 500 → `status: 'error'`, 기존 일정 그대로(부분 결과로 덮어쓰지 않음).
  - `disconnect removes only kakao events`: Outlook `o:` 일정 하나를 미리 넣어 두고 `DELETE /api/kakao` → `o:`만 남음, `kakao.conn`은 null.
  - `connect without KAKAO_CLIENT_ID returns 400`.
- [ ] **Step 2:** `npm test -w packages/server -- kakao-import` → FAIL.
- [ ] **Step 3:** `routes.ts` 구현. `outlook/routes.ts`의 `serial` 큐·`connectedGraph`·`page()` 흐름을 따른다(큐 맵은 카카오 전용으로 따로 둔다). `importNow`는 모든 구간을 받은 뒤에만 `importExternal(hub, events, now, 'k:')`를 한 번 부른다. 회차 id가 구간 경계에서 두 번 나오면 id로 중복 제거한다. 토큰 갱신은 `expiresAt - 60_000 <= now`일 때. 봉인 해제 실패 시 `reauth` + "서버 비밀번호가 바뀌어 다시 연결해야 합니다". 콜백 성공 문구: 제목 "카카오에 연결했습니다", 본문 "이 창을 닫고 앱으로 돌아가세요."
- [ ] **Step 4:** `npm test -w packages/server` → 전부 PASS.
- [ ] **Step 5:** Commit — `git commit -m "feat: import Kakao Talk Calendar events"`

---

### Task 4: 서버 배선과 배포 문서

**Files:**
- Modify: `packages/server/src/main.ts` (deps 생성, `extras`에 `kakaoRoutes`, 15분 주기에 `kakaoSync.importNow()`)
- Modify: `packages/server/worker/index.ts:14-23` (`Env`에 `KAKAO_CLIENT_ID?`, `KAKAO_CLIENT_SECRET?`), `:58-70`(deps·routes), `:127`(15분 tick에서 가져오기)
- Modify: `docs/deploy-cloudflare.md:62` 표, `docs/deploy.md` 환경 변수 절, `README.md` 첫 문단("회사 Outlook 일정과 카카오 톡캘린더 일정을 가져와 보여 주며")
- Test: `npm run typecheck`

**Interfaces:**
- Consumes: Task 3 `createKakaoSync`, `kakaoRoutes`, `KakaoDeps`.

- [ ] **Step 1:** `main.ts`: `cfg`는 `env.KAKAO_CLIENT_ID`가 있을 때만 `{ clientId, clientSecret: env.KAKAO_CLIENT_SECRET, redirectUri: \`${publicUrl}/api/kakao/callback\` }`. 시작 시 1회와 15분마다 가져오기, 오류는 `console.error('kakao', e)`.
- [ ] **Step 2:** worker: Outlook처럼 `get cfg()`로 공개 주소를 늦게 읽는다. `tick()`의 15분 분기에서 Outlook 다음에 `await this.kakao.importNow()`를 별도 `try`로 감싼다(한쪽 실패가 다른 쪽을 막지 않게).
- [ ] **Step 3:** 문서: 표에 `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` 행 추가(리디렉션 URI `https://<주소>/api/kakao/callback`, 동의 항목 `talk_calendar`). `wrangler secret put KAKAO_CLIENT_ID` 예시, Task 0 Step 1의 카카오 앱 설정 순서, "본인이 앱 멤버라 사용 권한 신청은 필요 없음"을 적는다.
- [ ] **Step 4:** `npm run typecheck && npm test -w packages/server` → 오류 없음, PASS.
- [ ] **Step 5:** Commit — `git commit -m "feat: wire Kakao import into node and Cloudflare servers"`

---

### Task 5: 웹 화면 — 출처 태그와 설정 섹션

**Files:**
- Modify: `packages/core/src/views.ts` (헬퍼 추가) + `packages/core/src/index.ts` export
- Modify: `packages/web/src/ui/today/EventEditor.tsx:13,22-23` (`showOutlook()` → `showExternal(id: string)`)
- Modify: `packages/web/src/ui/today/Timeline.tsx:143-147,165-166`, `packages/web/src/ui/upcoming/UpcomingView.tsx:72-74`
- Create: `packages/web/src/sync/kakao.ts`, `packages/web/src/ui/settings/KakaoSection.tsx`
- Modify: `packages/web/src/ui/settings/Settings.tsx:28` (Outlook 섹션 아래에 카카오 섹션)
- Test: `packages/core/test/views.test.ts`(있는 파일에 추가), `packages/web/e2e/kakao.spec.ts`

**Interfaces:**
- Consumes: Task 3 라우트 응답 형태.
- Produces: `externalSourceLabel(id: string): 'Outlook' | '카카오'` (core). 웹 `KakaoStatus { configured: boolean; connected: boolean; status: 'ok'|'reauth'|'error'|null; lastImport: number|null; lastError: string|null }`, `useKakao()`, `connectKakao(conn): Promise<string>`, `importKakaoNow(conn)`, `disconnectKakao(conn)`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - core: `expect(externalSourceLabel('k:abc')).toBe('카카오'); expect(externalSourceLabel('o:abc')).toBe('Outlook');`
  - e2e `kakao.spec.ts`(`outlook.spec.ts`의 `pair()` 재사용): 설정의 `region` "카카오 톡캘린더"에 "연결 안 됨"이 보이고, e2e 서버에는 `KAKAO_CLIENT_ID`가 없으므로 "카카오 계정 연결" 버튼이 비활성이며 "서버에 KAKAO_CLIENT_ID를 설정하면 연결할 수 있습니다" 문구가 보인다.
- [ ] **Step 2:** `npm test -w packages/core` 와 `npm run e2e -- kakao` → FAIL.
- [ ] **Step 3:** 구현.
  - 타임라인·예정 화면의 태그와 `title`의 고정 문자열 `Outlook`을 `externalSourceLabel(id)`로 바꾼다.
  - 외부 일정 클릭 안내: `k:` → "카카오 일정은 카카오톡에서 고칩니다", 그 밖 → 기존 "Outlook 일정은 Outlook에서 고칩니다".
  - `KakaoSection`: 상태 줄(연결 안 됨 / 연결됨 · 마지막 가져오기 … / 다시 연결 필요 / 가져오기 실패), "카카오 계정 연결" 버튼(`OutlookSection`의 `window.open` 팝업 흐름과 같게), "지금 가져오기", "연결 끊기"(`ConfirmSheet`로 확인, 문구 "카카오 일정을 이 앱에서 지웁니다. 카카오톡의 일정은 그대로입니다.").
  - 페어링 전에는 `Settings.tsx`의 `NeedsSync`를 `title="카카오 톡캘린더"`로 재사용한다.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run e2e -- kakao outlook` → PASS.
- [ ] **Step 5:** Commit — `git commit -m "feat: show Kakao events and add Kakao settings section"`

---

### Task 6: 실제 계정으로 끝까지 확인 (수동)

- [ ] **Step 1:** 로컬 서버를 `KAKAO_CLIENT_ID=… KAKAO_CLIENT_SECRET=… PORT=8799 ADMIN_SECRET=dev-secret-0123456789 npm start -w packages/server`로 띄우고, 웹 설정에서 카카오 연결.
- [ ] **Step 2:** Task 0의 시험 일정 4개가 오늘·주간·예정 화면에 "카카오" 태그로 나오고, 종일 일정 날짜가 맞고, 반복 일정 회차가 모두 보이며, 구독 캘린더 일정은 없는지 확인한다.
- [ ] **Step 3:** 카카오톡에서 일정 하나를 지우고 "지금 가져오기" → 앱에서도 사라짐. Outlook 일정은 그대로.
- [ ] **Step 4:** 카카오 계정 설정에서 앱 연결을 끊고 "지금 가져오기" → "다시 연결 필요"가 뜨고 기존 일정은 남아 있음.
