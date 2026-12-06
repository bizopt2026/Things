# M2 동기화 + 서버 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 두 기기의 오프라인 편집이 개인 서버를 거쳐 같은 상태로 수렴하게 하고, 서버가 리마인더·일정 알림을 정시에 웹 푸시로 보낸다.

**Architecture:** 동기화 규칙(HLC, 작업 로그, 필드 단위 LWW 병합)은 `@todo/core`의 `sync/`에 둔다. 서버도 클라이언트도 같은 `applyOp`를 쓴다. 서버(`@todo/server`)는 Hono + better-sqlite3로 만든다. 작업 로그를 순번(seq)과 함께 저장하고, 기기 토큰으로 인증하며, WebSocket으로 "변경 있음"을 알린다. 시작할 때 로그를 재생해 메모리에 상태를 만들고, 매분 알림 대상을 계산해 web-push로 보낸다.

**Tech Stack:** Node 22, TypeScript, Hono + @hono/node-server, better-sqlite3, ws, web-push, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-personal-todo-app-design.md` (§5.1, §5.10 리마인더, §5.11 동기화)

## Global Constraints

- 동기화: 필드 단위 마지막 쓰기 우선(HLC 기준). 삭제는 tombstone이다. 같은 작업을 두 번 적용하거나 순서를 바꿔 적용해도 결과가 같아야 한다. — spec §5.11
- 서버는 HTTPS 뒤에서 동작하는 것을 전제로 한다(TLS는 리버스 프록시가 담당). 모든 API는 `/api` 아래에 두고, `/api/health`와 기기 등록을 뺀 나머지는 `Authorization: Bearer <device token>`을 요구한다.
- 토큰은 서버에 SHA-256 해시로만 저장한다.
- 리마인더는 서버가 정시에 웹 푸시로 보낸다. 완료된 할 일의 리마인더는 보내지 않는다. 같은 알림은 한 번만 보낸다. — spec §5.10
- 일정 알림 기본값은 10분 전이다(`CalendarEvent.alertMinutes`).
- 백업: 서버 DB를 하루 한 번 `backups/` 폴더에 복사하고 7개까지 보관한다. — spec §5.11
- 사용자는 1명이다.

## Review Focus

1. **오프라인 상태에서 두 기기가 같은 할 일을 고침:** 제목은 A가, 날짜는 B가 고치면 두 변경이 모두 남아야 한다. 같은 필드를 고치면 HLC가 늦은 쪽이 이긴다. → Task 1 테스트.
2. **한쪽에서 삭제하고 다른 쪽에서 수정:** 삭제가 더 늦으면 삭제가 이긴다. 수정이 더 늦어도 이미 삭제된 항목은 되살아나지 않는다. → Task 1 테스트.
3. **기기 시계가 틀림(몇 분 빠르거나 느림):** HLC가 받은 시각 중 가장 큰 값을 따라가므로, 시계가 느린 기기에서 나중에 한 편집이 앞선 편집에 지면 안 된다. → Task 1 테스트.
4. **서버 재시작 직후의 알림:** 재시작 직후에 이미 보낸 알림을 다시 보내면 안 된다. 서버가 꺼져 있던 동안 놓친 알림은 15분 이내 것만 보낸다. → Task 4 테스트.
5. **만료된 푸시 구독(404/410):** 해당 구독을 지우고, 다른 기기로의 발송은 계속한다. → Task 4 테스트.

---

## File Structure

```
packages/core/src/sync/hlc.ts        # HLC 생성·수신·비교
packages/core/src/sync/replica.ts    # Op, Replica, applyOp, emptyReplica
packages/core/src/alerts.ts          # dueAlerts(state, from, to)
packages/server/src/db.ts            # SQLite 스키마와 저장소 함수
packages/server/src/auth.ts          # 기기 등록·페어링·토큰 검사
packages/server/src/app.ts           # Hono 앱(라우트 조립), createApp(deps)
packages/server/src/hub.ts           # 메모리 Replica + WebSocket 알림
packages/server/src/push.ts          # VAPID, 구독 저장, 발송, 알림 스케줄러
packages/server/src/backup.ts        # 일일 백업
packages/server/src/main.ts          # 실행 진입점(환경 변수 읽기)
packages/server/Dockerfile
```

---

### Task 1: 코어 동기화 — HLC와 Replica

**Files:**
- Create: `packages/core/src/sync/hlc.ts`, `packages/core/src/sync/replica.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/sync.test.ts`

**Interfaces:**
- Consumes: `State`, 각 개체 타입(M1 `model.ts`)
- Produces:

```ts
// hlc.ts — "MMMMMMMMMMMMMMM-CCCCC-deviceId" (ms 15자리, counter 5자리, 0 채움): 문자열 비교 = 시간 순서
type Hlc = string;
interface Clock { ms: number; counter: number; device: string }
newClock(device: string): Clock
tick(c: Clock, nowMs: number): [Clock, Hlc]          // 로컬 이벤트
receive(c: Clock, remote: Hlc, nowMs: number): Clock // 원격 스탬프 반영
// replica.ts
type Collection = 'areas' | 'projects' | 'headings' | 'todos' | 'tags' | 'events' | 'blocks' | 'external';
type Op =
  | { kind: 'put'; collection: Collection; id: string; fields: Record<string, unknown>; hlc: Hlc }
  | { kind: 'del'; collection: Collection; id: string; hlc: Hlc };
interface Replica { state: State; meta: Record<string, { fields: Record<string, Hlc>; deleted?: Hlc }> } // key `${collection}:${id}`
emptyReplica(): Replica
applyOp(r: Replica, op: Op): Replica      // 순수 함수, 입력을 바꾸지 않는다
applyOps(r: Replica, ops: Op[]): Replica
```

  - `put`: 각 필드마다 기존 필드 HLC보다 클 때만 쓴다. 항목이 없으면 만든다(`id`는 항상 `id`로 채운다). `deleted`가 있으면 무시한다.
  - `del`: `deleted = max(deleted, hlc)`로 두고 상태에서 항목을 뺀다. 삭제는 되돌릴 수 없다(같은 id 재사용 금지, 새 항목은 새 id).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tick is monotonic even when the wall clock goes backwards`
  - `receive adopts a remote stamp from the future so the next tick sorts after it`
  - `concurrent edits to different fields both survive` (A: title, B: when)
  - `same field: later HLC wins regardless of apply order` (모든 순열 적용 → 같은 `state`)
  - `delete beats earlier put and later put does not resurrect`
  - `applying an op twice equals applying once`
  - `slow-clock device edit after receiving remote op wins` (B 시계가 5분 느려도 A의 op를 receive한 뒤 tick한 편집이 이긴다)
- [ ] **Step 2: `npm test` → FAIL** → **Step 3: 구현** → **Step 4: `npm test && npm run typecheck` → PASS**
- [ ] **Step 5: 커밋** — `feat(core): HLC and field-level LWW replica`

---

### Task 2: 코어 알림 계산

**Files:**
- Create: `packages/core/src/alerts.ts`
- Test: `packages/core/test/alerts.test.ts`

**Interfaces:**
- Consumes: M1 `expandEventOccurrences`, `State`
- Produces:

```ts
interface Alert { key: string; at: ZonedStr; title: string; body: string; url: string }
dueAlerts(state: State, from: Temporal.Instant, to: Temporal.Instant): Alert[]  // at ∈ (from, to]
```

  - 할 일 리마인더: 열린 할 일의 `reminders`마다 하나. `key = r:${todoId}:${at}`, `title = 할 일 제목`, `body = '리마인더'` 또는 시각 마감이 있으면 `'마감 HH:MM'`, `url = /todo/${id}`.
  - 일정: 각 회차 시작에서 `alertMinutes`만큼 앞선 시각. `alertMinutes === null`이면 없음. `key = e:${eventId}:${occurrenceStart}`, `body = 'HH:MM 시작'`(일정의 현지 시각), `url = /today`.
  - `at` 오름차순으로 정렬한다.

- [ ] **Step 1: 실패하는 테스트** — `todo reminder inside window`, `done todo reminder skipped`, `event 10 min alert for weekly occurrence`, `alertMinutes null → none`, `window is (from, to] exclusive of from`
- [ ] **Step 2–4: FAIL → 구현 → PASS**
- [ ] **Step 5: 커밋** — `feat(core): due alert computation`

---

### Task 3: 서버 — 저장소, 인증, 동기화 API, WebSocket

**Files:**
- Create: `packages/server/{package.json,tsconfig.json,vitest.config.ts}`, `src/db.ts`, `src/auth.ts`, `src/hub.ts`, `src/app.ts`
- Test: `packages/server/test/api.test.ts`

**Interfaces:**
- Consumes: Task 1 `Op`, `applyOps`, `emptyReplica`
- Produces:

```ts
// db.ts
openDb(file: string): Db   // ':memory:' 허용. 테이블: ops(seq PK AUTOINCREMENT, device, op JSON), devices(id, name, token_hash, created_at),
                           // pair_codes(code, expires_at), kv(key PK, value), push_subs(endpoint PK, device, sub JSON), sent_alerts(key PK, sent_at)
// app.ts
interface Deps { db: Db; adminSecret: string; now: () => number; onChange?: () => void }
createApp(deps: Deps): Hono
```

  - 라우트(요청·응답 JSON):
    - `GET /api/health` → `{ ok: true }`
    - `POST /api/devices` `{ name, secret? , code? }` → `{ deviceId, token }`. `secret === adminSecret`이거나, 유효하고 만료되지 않은 `code`가 있어야 한다. 코드는 한 번 쓰면 지운다. 실패하면 401.
    - `POST /api/pair` (인증 필요) → `{ code }`: 6자리 숫자, 10분 유효.
    - `POST /api/sync` (인증) `{ since: number, ops: Op[] }` → `{ seq: number, ops: Op[] }`. 받은 op를 저장한 뒤 `seq > since`인 모든 op(자기 것 포함)를 돌려준다. 클라이언트 쪽 적용이 멱등이므로 자기 op가 돌아와도 괜찮다. 한 번에 최대 5000개, 더 있으면 `more: true`.
    - `GET /api/state` (인증) → `{ seq, replica }` — 새 기기의 첫 동기화용.
    - `DELETE /api/devices/:id` (인증) → 기기 토큰 폐기.
  - `hub.ts`: `createHub(db)` → `{ replica(): Replica; append(ops): number; subscribe(fn) }`. 시작할 때 저장된 op를 모두 재생한다. `append` 뒤에 구독자에게 알린다. WebSocket 경로 `/api/ws?token=...`는 연결된 클라이언트에 `{"type":"changed","seq":N}`을 보낸다.

- [ ] **Step 1: 실패하는 테스트** (`app.request()`로 호출, `:memory:` DB)
  - `health is public`, `sync without token → 401`
  - `register with admin secret, then wrong secret → 401`
  - `pair code registers a second device once; reused code → 401; expired (now + 11min) → 401`
  - `device A pushes op, device B syncs since 0 and receives it; B since=seq gets nothing new`
  - `state endpoint returns replica with applied ops`
  - `revoked device token → 401`
  - `hub rebuilds replica from db on restart` (같은 파일 DB로 새 hub를 만든다)
- [ ] **Step 2–4: FAIL → 구현 → PASS** (`npm test` 루트에서 두 워크스페이스 모두)
- [ ] **Step 5: 커밋** — `feat(server): storage, device auth, sync API, websocket notify`

---

### Task 4: 서버 — 웹 푸시와 알림 스케줄러

**Files:**
- Create: `packages/server/src/push.ts`
- Modify: `packages/server/src/app.ts`
- Test: `packages/server/test/push.test.ts`

**Interfaces:**
- Consumes: Task 2 `dueAlerts`, Task 3 `Db`, `Hub`
- Produces:

```ts
type Sender = (sub: PushSubscriptionJSON, payload: string) => Promise<{ statusCode: number }>
ensureVapid(db: Db): { publicKey: string; privateKey: string }   // 없으면 생성해 kv에 저장
createScheduler(deps: { db: Db; hub: Hub; send: Sender; now: () => number }): { runOnce(): Promise<number> } // 보낸 수
```

  - 라우트: `GET /api/push/key` → `{ publicKey }`, `POST /api/push/subscribe` (인증) `{ subscription }`, `DELETE /api/push/subscribe` `{ endpoint }`.
  - `runOnce`: 마지막 실행 시각(kv `alerts_last_run`, 없으면 now − 1분)과 now 사이의 `dueAlerts`를 구한다. 다만 시작점은 `now − 15분`보다 이르지 않게 한다. `sent_alerts`에 없는 것만 모든 구독에 보낸 뒤 기록한다. 404/410 응답을 받으면 그 구독을 지운다. `main.ts`가 60초마다 호출한다.
  - payload: `JSON.stringify({ title, body, url, tag: key })`.

- [ ] **Step 1: 실패하는 테스트** (가짜 `send`가 호출을 기록한다)
  - `sends a due reminder once across two runs`
  - `after restart (new scheduler, same db) does not resend`
  - `missed alert older than 15 minutes is not sent; 10-minute-old one is`
  - `410 removes the subscription and other subscriptions still receive`
  - `subscribe requires auth; key endpoint returns the same key twice`
- [ ] **Step 2–4: FAIL → 구현 → PASS**
- [ ] **Step 5: 커밋** — `feat(server): web push and alert scheduler`

---

### Task 5: 실행 진입점, 백업, 정적 파일 제공, Docker

**Files:**
- Create: `packages/server/src/backup.ts`, `packages/server/src/main.ts`, `packages/server/Dockerfile`, `packages/server/README.md`
- Test: `packages/server/test/backup.test.ts`

**Interfaces:**
- Produces: `backupDb(db: Db, dir: string, now: Date, keep = 7): string` — `todo-YYYY-MM-DD.sqlite`로 저장(better-sqlite3 `backup`), 오래된 것부터 지워 7개만 남긴다. 같은 날 다시 부르면 덮어쓴다.
- `main.ts` 환경 변수: `PORT`(기본 8787), `DATA_DIR`(기본 `./data`), `ADMIN_SECRET`(필수, 없으면 종료), `WEB_DIR`(정적 웹앱 경로, 있으면 `/` 아래로 제공하고 SPA 폴백), `VAPID_SUBJECT`(기본 `mailto:admin@localhost`).
- README: 실행 방법, 리버스 프록시(HTTPS) 필요, 첫 기기 등록 방법.

- [ ] **Step 1: 실패하는 테스트** — `backup writes a dated file`, `keeps only 7 newest`, `same day overwrites`
- [ ] **Step 2–4: FAIL → 구현 → PASS**
- [ ] **Step 5: 스모크 실행** — `ADMIN_SECRET=x DATA_DIR=$(mktemp -d) PORT=8799 node --import tsx packages/server/src/main.ts &` 실행 후 `curl -s localhost:8799/api/health` → `{"ok":true}`, 프로세스 종료.
- [ ] **Step 6: 커밋** — `feat(server): entrypoint, backups, static hosting, Dockerfile`
