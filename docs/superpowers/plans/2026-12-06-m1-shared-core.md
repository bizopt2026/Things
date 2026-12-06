# M1 공유 코어(TypeScript) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 웹앱과 서버가 함께 쓰는 순수 TypeScript 코어 패키지 `@todo/core`를 만든다. 내용은 데이터 모델, 시간 규칙, 리스트 계산(Inbox~Logbook, Today 타임라인, Upcoming), 한/영 자연어 빠른 입력 해석, 반복 규칙, 캘린더 규칙(시간 블록, Outlook "바쁨", 기본 알림)이다.

**Architecture:** 부수 효과 없는 함수만 둔다. 저장·네트워크·UI는 없다. 모든 함수는 `now`(Temporal.Instant)와 `zone`(IANA 시간대)을 인자로 받는다. 날짜는 직렬화 가능한 문자열로 저장하고, 계산할 때만 Temporal로 바꾼다. 동기화(작업 로그, HLC)는 M2 계획에서 다룬다.

**Tech Stack:** Node 22, npm workspaces, TypeScript(strict, ESM), Vitest, `@js-temporal/polyfill`.

**Spec:** `docs/superpowers/specs/2026-12-06-personal-todo-app-design.md` (§4.2, §5.2–§5.8, §5.10, §5.11 시간대)

## Global Constraints

- 패키지 경로 `packages/core`, 이름 `@todo/core`, 진입점 `packages/core/src/index.ts`에서 모든 공개 API를 re-export한다.
- 런타임 의존성은 `@js-temporal/polyfill` 하나만 둔다. 브라우저와 Node에서 모두 동작해야 한다(Node 전용 API 금지).
- 날짜만 있는 값은 `"YYYY-MM-DD"`(떠 있는 날짜, 기기의 현지 날짜를 따름)로 저장한다. 시각이 있는 값은 `"2026-12-11T15:00:00+09:00[Asia/Seoul]"` 형식(절대 시각 + 입력 당시 시간대)으로 저장한다. — spec §5.11
- 자연어 해석의 기준 시간대는 입력한 기기의 현재 시간대(`zone` 인자)다. — spec §5.11
- 기본값(spec): 마감 임박 = 2시간 이내, 시각 마감 리마인더 = 1시간 전, 일정 알림 = 10분 전, 시간 블록 기본 길이 = 1시간, 업무 시간 = 평일(월–금) 09:00–18:00.
- 체크리스트는 중첩하지 않는다. 계층은 Area → Project → Heading → To-do → Checklist까지만 둔다.
- 한 주의 시작은 월요일이다("다음주"의 기준).

## Review Focus

1. **해외에서 쓰거나 서머타임이 있는 시간대:** 시각이 있는 값은 같은 절대 시각을 유지해야 하고, 날짜만 있는 값은 현지 날짜를 따라야 한다. → Task 1, Task 5 테스트.
2. **월말 반복(31일, 2월 29일):** "매월 31일"은 짧은 달에 그 달 마지막 날로 맞춘다. 반복이 사라지거나 다음 달로 넘어가면 안 된다. → Task 6 테스트.
3. **띄어쓰기 없는 한국어 입력** ("금3pm까지", "내일오후3시"): 정상적으로 해석돼야 한다. → Task 5 테스트.
4. **제목 속 숫자·요일 단어 오인식** ("Q3 보고서", "금요일 회의록 정리", "3월 결산"): 날짜로 잘못 먹히면 안 된다. 날짜 토큰은 단어 경계에서만 인식하고, "금요일 회의록"처럼 요일 뒤에 명사가 바로 붙는 경우도 요일로 해석하되, 해석 구간(span)을 돌려줘서 화면에서 취소할 수 있게 한다. → Task 4 테스트.
5. **연말 날짜 넘김** ("12/24"를 12월 26일에 입력, "1/3"을 12월에 입력): 다음 해로 해석해야 한다. → Task 4 테스트.

---

## File Structure

```
package.json                      # npm workspaces 루트
tsconfig.base.json
packages/core/
  package.json  tsconfig.json  vitest.config.ts
  src/index.ts                    # 공개 API re-export
  src/time.ts                     # 시간 원시 타입·변환·마감 상태
  src/model.ts                    # 도메인 타입
  src/lists.ts                    # Inbox/Today/Evening/Anytime/Someday/Logbook 분류
  src/views.ts                    # Today 타임라인, Upcoming 묶음
  src/parse/dates.ts              # 날짜 토큰 해석
  src/parse/times.ts              # 시각 토큰 해석
  src/parse/quickEntry.ts         # 빠른 입력 전체 해석
  src/recurrence.ts               # 할 일·일정 반복
  src/calendar.ts                 # 시간 블록, Outlook 바쁨, 기본 알림
  test/*.test.ts                  # 소스 파일마다 하나
```

---

### Task 1: 작업 공간 + 시간 원시 타입

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`(node_modules, dist), `packages/core/{package.json,tsconfig.json,vitest.config.ts}`, `packages/core/src/time.ts`, `packages/core/src/index.ts`
- Test: `packages/core/test/time.test.ts`

**Interfaces:**
- Produces:
  - `type DateStr = string` (`"YYYY-MM-DD"`), `type ZonedStr = string` (Temporal.ZonedDateTime의 `toString()` 형식)
  - `type Deadline = { kind: 'date'; date: DateStr } | { kind: 'at'; at: ZonedStr }`
  - `type DeadlineState = 'normal' | 'soon' | 'overdue'`
  - `todayIn(now: Temporal.Instant, zone: string): DateStr`
  - `toZoned(s: ZonedStr): Temporal.ZonedDateTime`, `toDate(s: DateStr): Temporal.PlainDate`
  - `deadlineDate(d: Deadline, zone: string): DateStr` — `at`이면 `zone`의 현지 날짜로 바꾼 값
  - `deadlineState(d: Deadline, now: Temporal.Instant, zone: string): DeadlineState`
  - `SOON_THRESHOLD_MINUTES = 120`
  - npm 스크립트: 루트 `npm test`(= 모든 워크스페이스 vitest run), `npm run typecheck`(= `tsc --noEmit -p packages/core`)

- [ ] **Step 1: 작업 공간 파일을 만들고 `npm install -D typescript vitest` 및 `npm install -w packages/core @js-temporal/polyfill`를 실행한다**

- [ ] **Step 2: 실패하는 테스트 작성**

```ts
// packages/core/test/time.test.ts
import { Temporal } from '@js-temporal/polyfill';
import { todayIn, deadlineDate, deadlineState } from '../src/time';
const at = (s: string) => Temporal.Instant.from(s);

test('todayIn uses the zone local date', () => {
  expect(todayIn(at('2026-12-06T16:00:00Z'), 'Asia/Seoul')).toBe('2026-12-07');
  expect(todayIn(at('2026-12-06T16:00:00Z'), 'America/New_York')).toBe('2026-12-06');
});
test('timed deadline keeps its instant across zones', () => {
  const d = { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' } as const;
  expect(deadlineDate(d, 'Asia/Seoul')).toBe('2026-12-11');
  expect(deadlineDate(d, 'America/New_York')).toBe('2026-12-11'); // 01:00 EST
  expect(deadlineDate(d, 'America/Los_Angeles')).toBe('2026-12-10'); // 22:00 PST
});
test('deadlineState thresholds', () => {
  const d = { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' } as const;
  expect(deadlineState(d, at('2026-12-11T03:00:00Z'), 'Asia/Seoul')).toBe('normal'); // 3h before
  expect(deadlineState(d, at('2026-12-11T04:00:00Z'), 'Asia/Seoul')).toBe('soon');   // exactly 2h
  expect(deadlineState(d, at('2026-12-11T06:00:01Z'), 'Asia/Seoul')).toBe('overdue');
  const day = { kind: 'date', date: '2026-12-11' } as const;
  expect(deadlineState(day, at('2026-12-10T05:00:00Z'), 'Asia/Seoul')).toBe('normal');
  expect(deadlineState(day, at('2026-12-11T05:00:00Z'), 'Asia/Seoul')).toBe('soon');   // due today
  expect(deadlineState(day, at('2026-12-11T15:30:00Z'), 'Asia/Seoul')).toBe('overdue'); // next local day
});
```

- [ ] **Step 3: `npm test`를 실행해 실패하는지 확인** — 예상: FAIL, "Cannot find module '../src/time'"

- [ ] **Step 4: `src/time.ts`에 위 Interfaces를 구현하고 `index.ts`에서 re-export한다**
  - 날짜만 있는 마감: 오늘이면 `soon`(Things처럼 당일 마감은 빨강), 지났으면 `overdue`.
  - 시각 마감: 남은 시간이 0보다 크고 `SOON_THRESHOLD_MINUTES` 이하이면 `soon`, 0 미만이면 `overdue`.

- [ ] **Step 5: `npm test && npm run typecheck` 실행** — 예상: PASS, 타입 오류 0

- [ ] **Step 6: 커밋** — `git commit -m "feat(core): workspace scaffold and time primitives"`

---

### Task 2: 도메인 모델 + 기본 리스트 분류

**Files:**
- Create: `packages/core/src/model.ts`, `packages/core/src/lists.ts`
- Test: `packages/core/test/lists.test.ts`

**Interfaces:**
- Consumes: Task 1의 `DateStr`, `ZonedStr`, `Deadline`, `todayIn`, `deadlineDate`
- Produces (`model.ts`):

```ts
type Id = string;
type Status = 'open' | 'done' | 'canceled';
type When =
  | { kind: 'none' }
  | { kind: 'date'; date: DateStr; evening: boolean }
  | { kind: 'someday' };
type Location =
  | { kind: 'inbox' }
  | { kind: 'area'; areaId: Id }
  | { kind: 'project'; projectId: Id; headingId?: Id };
interface Area { id: Id; title: string; order: string; tagIds: Id[] }
interface Project { id: Id; title: string; notes: string; areaId?: Id; when: When;
  deadline?: Deadline; tagIds: Id[]; status: Status; order: string; completedAt?: ZonedStr }
interface Heading { id: Id; projectId: Id; title: string; order: string; archived: boolean }
interface ChecklistItem { id: Id; title: string; done: boolean; order: string }
interface Link { url: string; title: string }
interface Todo { id: Id; title: string; notes: string; location: Location; when: When;
  deadline?: Deadline; tagIds: Id[]; checklist: ChecklistItem[]; reminders: ZonedStr[];
  repeat?: TodoRepeat; status: Status; completedAt?: ZonedStr; order: string; links: Link[] }
interface Tag { id: Id; title: string; parentId?: Id; shortcut?: string }
type OutlookBusy = 'auto' | 'on' | 'off';
interface CalendarEvent { id: Id; title: string; start: ZonedStr; end: ZonedStr; allDay: boolean;
  location?: string; notes: string; repeat?: EventRepeat; alertMinutes: number | null; outlookBusy: OutlookBusy }
interface TimeBlock { id: Id; todoId: Id; start: ZonedStr; end: ZonedStr }
interface ExternalEvent { id: Id; title: string; start: ZonedStr; end: ZonedStr; allDay: boolean; location?: string }
interface State { areas: Area[]; projects: Project[]; headings: Heading[]; todos: Todo[]; tags: Tag[];
  events: CalendarEvent[]; blocks: TimeBlock[]; external: ExternalEvent[] }
interface Ctx { now: Temporal.Instant; zone: string }
```

  (`TodoRepeat`, `EventRepeat`는 Task 6에서 정의하며, 여기서는 `recurrence.ts`에서 import한다. Task 2에서는 빈 타입 자리표시자 파일로 먼저 만든다.)

- Produces (`lists.ts`):
  - `effectiveWhen(todo: Todo, state: State): When` — 프로젝트 소속이면 프로젝트의 `when`을 따른다. 프로젝트가 `someday`면 `someday`, 프로젝트 날짜가 할 일 날짜보다 늦으면 프로젝트 날짜를 쓴다.
  - `isInbox(t, state, ctx): boolean` — 열림 상태 && `location.kind==='inbox'` && 유효 When이 `none`
  - `isToday(t, state, ctx): boolean` — 열림 && (유효 When 날짜 ≤ 오늘 || 마감 날짜 ≤ 오늘)
  - `isEvening(t, state, ctx): boolean` — `isToday` && When이 `{date: 오늘, evening: true}` (지난 날의 저녁 항목은 일반 Today로 간다)
  - `isAnytime(t, state, ctx): boolean` — 열림 && Inbox 아님 && 유효 When이 `none`이거나 날짜 ≤ 오늘 (Today 항목 포함, Things와 같음)
  - `isSomeday(t, state, ctx): boolean` — 열림 && 유효 When이 `someday`
  - `logbook(state): Todo[]` — `done`·`canceled`, `completedAt` 내림차순

- [ ] **Step 1: 실패하는 테스트 작성** — 헬퍼 `todo(partial)`로 기본값을 채운 픽스처를 쓴다. `ctx = { now: 2026-12-07T01:00Z, zone: 'Asia/Seoul' }` (현지 2026-12-07 10:00).
  - `inbox item with a date leaves Inbox and appears in Today`
  - `overdue when (2026-12-01) is in Today`
  - `deadline today with future when (2026-12-20) is in Today`
  - `evening flag today → isEvening; evening flag yesterday → isToday but not isEvening`
  - `todo in someday project is Someday even with its own date`
  - `todo dated 12-08 in project dated 12-10 is not Anytime on 12-07 and not Today`
  - `done and canceled todos appear in no list except logbook; logbook sorted newest first`

- [ ] **Step 2: `npm test` 실행** — 예상: FAIL(모듈 없음)

- [ ] **Step 3: `model.ts`, `lists.ts` 구현**

- [ ] **Step 4: `npm test && npm run typecheck`** — 예상: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): domain model and list membership rules"`

---

### Task 3: Today 타임라인과 Upcoming 묶음

**Files:**
- Create: `packages/core/src/views.ts`
- Test: `packages/core/test/views.test.ts`

**Interfaces:**
- Consumes: Task 2 전체, Task 6의 `expandEventOccurrences`, `nextTodoOccurrence` (Task 6보다 먼저 실행한다면 반복 없는 일정만 테스트하고, 반복 테스트는 Task 6 Step에서 이 파일에 추가한다)
- Produces:

```ts
type TimelineItem =
  | { kind: 'event'; event: CalendarEvent; start: ZonedStr; end: ZonedStr }
  | { kind: 'external'; event: ExternalEvent }
  | { kind: 'block'; block: TimeBlock; todo: Todo };
interface TodayView { allDay: TimelineItem[]; timeline: TimelineItem[]; todos: Todo[]; evening: Todo[] }
buildToday(state: State, ctx: Ctx): TodayView
interface UpcomingDay { date: DateStr; timeline: TimelineItem[]; todos: Todo[]; deadlines: Todo[]; repeats: Todo[] }
buildUpcoming(state: State, ctx: Ctx, days: number): UpcomingDay[]   // 내일부터 days일, 빈 날은 생략
```

  - 타임라인은 시작 시각 오름차순이고, 같은 시각이면 `external` → `event` → `block` 순이다.
  - `todos`/`evening` 정렬: `order` 오름차순(문자열 비교, 분수 인덱스).
  - 종일 항목은 `allDay`로 분리한다.
  - 일정이 `zone` 기준으로 오늘과 겹치면 Today에 들어간다(자정을 넘기는 일정 포함).
  - Upcoming `todos`: 유효 When 날짜가 그날인 열린 할 일. `deadlines`: 마감 날짜가 그날이고 When 날짜는 그날이 아닌 할 일. `repeats`: 반복 할 일의 다음 회차(Task 6 이후).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `today timeline orders external 09:00, event 12:30, block 14:00` (spec §5.3 예시 그대로)
  - `event 23:00–01:00 appears in Today on both local days`
  - `all-day external event goes to allDay, not timeline`
  - `upcoming groups todo dated 12-09 under 12-09 and skips empty days`
  - `upcoming lists a deadline-only todo under its deadline date`

- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: `npm test && npm run typecheck` PASS**

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): today timeline and upcoming views"`

---

### Task 4: 날짜 토큰 해석 (한/영)

**Files:**
- Create: `packages/core/src/parse/dates.ts`
- Test: `packages/core/test/parse-dates.test.ts`

**Interfaces:**
- Consumes: Task 1의 `DateStr`
- Produces:

```ts
interface Span { start: number; end: number }  // 원문 내 [start, end)
type DateToken =
  | { kind: 'date'; date: DateStr; evening: boolean; span: Span }
  | { kind: 'someday'; span: Span };
findDateToken(text: string, today: DateStr): DateToken | null   // 가장 앞의 토큰 하나
```

- 인식 규칙(이 계획의 결정):
  - `오늘|today` → 오늘. `내일|tomorrow|tmr` → +1. `모레` → +2.
  - `저녁|오늘 저녁|tonight|this evening` → 오늘, `evening: true`.
  - `언젠가|someday` → `someday`.
  - 요일 `월|화|수|목|금|토|일`(뒤에 `요일` 선택) / `mon…sun`, `monday…sunday`: **오늘 포함 가장 가까운 그 요일**.
  - `다음주 X` / `next X`: **다음 주(월요일 시작)의 X요일**.
  - `N일 후|N일 뒤|in N days`, `N주 후|in N weeks`.
  - `M/D`, `M월 D일`: 올해 그 날짜. 이미 지났으면 다음 해.
  - 단어 경계: 영문 토큰은 앞뒤가 영문자·숫자가 아니어야 한다. 한글 요일 한 글자(`금` 등)는 앞이 공백·문자열 시작이어야 하고, 뒤에는 공백, 끝, 숫자, `요일`, `까지`만 허용한다(그래서 "금요일 회의록"은 요일로 인식되지만 "지금", "금액"은 인식되지 않는다).

- [ ] **Step 1: 실패하는 테스트 작성** — 오늘 = `2026-12-07`(월)

```ts
test.each([
  ['내일 장보기', '2026-12-08'], ['모레', '2026-12-09'],
  ['금 보고서', '2026-12-11'], ['월 회의', '2026-12-07'], ['next fri', '2026-12-18'],
  ['다음주 금', '2026-12-18'], ['3일 후', '2026-12-10'], ['in 2 weeks', '2026-12-21'],
  ['12/24 선물', '2026-12-24'], ['1/3 연차', '2027-01-03'], ['3월 2일 결산', '2027-03-02'],
  ['금요일 회의록 정리', '2026-12-11'],
])('%s → %s', (text, date) => expect(findDateToken(text, '2026-12-07')).toMatchObject({ kind: 'date', date }));
test('evening', () => expect(findDateToken('저녁 운동', '2026-12-07')).toMatchObject({ date: '2026-12-07', evening: true }));
test('someday', () => expect(findDateToken('언젠가 일본 여행', '2026-12-07')?.kind).toBe('someday'));
test.each(['Q3 보고서', '지금 할 일', '금액 확인', 'monitor 교체', '3월 결산 자료'])(
  'no date in %s', (text) => expect(findDateToken(text, '2026-12-07')).toBeNull());
test('12/24 typed on 12/26 rolls to next year', () =>
  expect(findDateToken('12/24', '2026-12-26')).toMatchObject({ date: '2027-12-24' }));
test('span covers the token', () =>
  expect(findDateToken('보고서 내일 제출', '2026-12-07')?.span).toEqual({ start: 4, end: 6 }));
```

- [ ] **Step 2: 실패 확인** → **Step 3: 구현**(정규식 목록을 우선순위 순서로 시도: 다음주/next → 상대 N일 → M/D·M월 D일 → 오늘/내일/모레/저녁 → 요일 → someday) → **Step 4: PASS**

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): Korean/English date token parsing"`

---

### Task 5: 시각 해석 + 빠른 입력 전체 해석

**Files:**
- Create: `packages/core/src/parse/times.ts`, `packages/core/src/parse/quickEntry.ts`
- Test: `packages/core/test/parse-quick-entry.test.ts`

**Interfaces:**
- Consumes: Task 4 `findDateToken`, `Span`, Task 1 `todayIn`, `Deadline`, `ZonedStr`, Task 2 `When`
- Produces:

```ts
interface TimeToken { hour: number; minute: number; span: Span }
findTimeToken(text: string): TimeToken | null
type QuickEntryKind = 'todo' | 'event';
interface QuickEntryResult {
  title: string;              // 인식한 구간과 마커를 뺀 뒤 공백을 정리한 제목
  kind: QuickEntryKind;       // 제안값. 화면에서 바꿀 수 있다
  when: When;
  deadline?: Deadline;
  eventStart?: ZonedStr;      // kind === 'event'일 때만
  eventEnd?: ZonedStr;        // 시작 + 60분
  spans: Span[];              // 강조용 인식 구간
}
parseQuickEntry(text: string, ctx: Ctx): QuickEntryResult
```

- 시각 규칙: `3pm`, `3:30pm`, `15:00`, `15시`, `오후 3시`, `오후3시 30분`, `오전 9시`, `밤 9시`(→21), `아침 8시`(→8). 숫자만 있는 `3`은 시각이 아니다.
- 종류 결정(spec §5.4/§5.6을 함께 만족시키는 이 계획의 결정):
  - **마감 마커** `까지|마감|due|by`가 날짜/시각 바로 뒤나 앞에 있으면 → `deadline`(시각이 있으면 `at`, 없으면 `date`), `kind: 'todo'`.
  - 마감 마커 없이 **시각이 있으면** → `kind: 'event'`, 시작 = 날짜(없으면 오늘, 그 시각이 이미 지났으면 내일) + 시각.
  - 마감 마커 없이 **날짜만 있으면** → `when`.
  - 아무것도 없으면 → `when: none`, `kind: 'todo'`.
  - `ZonedStr`은 `ctx.zone` 기준이다.

- [ ] **Step 1: 실패하는 테스트 작성** — `ctx = { now: 2026-12-07T01:00:00Z, zone: 'Asia/Seoul' }` (현지 12-07 월 10:00)
  - `'보고서 금 3pm까지'` → `{ title: '보고서', kind: 'todo', deadline: { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' } }`
  - `'금3pm까지 보고서'` (띄어쓰기 없음) → 위와 같은 결과
  - `'토 2pm 치과'` → `{ title: '치과', kind: 'event', eventStart: '2026-12-12T14:00:00+09:00[Asia/Seoul]', eventEnd: '2026-12-12T15:00:00+09:00[Asia/Seoul]' }`
  - `'내일오후3시 미팅'` → event, 시작 `2026-12-08T15:00:00+09:00[Asia/Seoul]`
  - `'9am 스탠드업'` (현재 10:00) → event, **내일** 09:00
  - `'마감 금 세금 신고'` → deadline `{ kind: 'date', date: '2026-12-11' }`, title `'세금 신고'`
  - `'장보기 내일'` → when `{ kind: 'date', date: '2026-12-08', evening: false }`, title `'장보기'`
  - `'우유 사기'` → when none, kind todo, spans `[]`
  - `'Q3 보고서 3pm'` → title `'Q3 보고서'`, event 오늘 15:00
  - 서머타임: `ctx = { now: 2026-03-07T15:00:00Z, zone: 'America/New_York' }`, `'next sun 3pm'` → `eventStart` = `'2026-03-15T15:00:00-04:00[America/New_York]'`

- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: `npm test && npm run typecheck` PASS**

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): quick entry parsing with deadline/event detection"`

---

### Task 6: 반복 규칙

**Files:**
- Create/replace: `packages/core/src/recurrence.ts` (Task 2의 자리표시자를 대체)
- Modify: `packages/core/src/views.ts` (`buildUpcoming`의 `repeats`, 반복 일정 펼치기)
- Test: `packages/core/test/recurrence.test.ts`, `packages/core/test/views.test.ts`에 테스트 추가

**Interfaces:**
- Produces:

```ts
type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';
type TodoRepeat =
  | { mode: 'schedule'; freq: Freq; interval: number; weekdays?: number[] /*1=월..7=일*/;
      monthDay?: number; deadlineOffset?: { days: number; time?: string /*"HH:MM"*/ } }
  | { mode: 'afterCompletion'; unit: 'day' | 'week' | 'month'; amount: number;
      deadlineOffset?: { days: number; time?: string } };
interface EventRepeat { freq: Freq; interval: number }
nextTodoOccurrence(rule: TodoRepeat, lastWhen: DateStr, completedOn: DateStr, zone: string):
  { when: DateStr; deadline?: Deadline }
expandEventOccurrences(ev: CalendarEvent, from: DateStr, to: DateStr, zone: string):
  { start: ZonedStr; end: ZonedStr }[]
```

  - `schedule`: `lastWhen` 다음 회차. `afterCompletion`: `completedOn` + 간격.
  - 월말 처리: `monthDay`가 그 달에 없으면 **그 달 마지막 날**. 매년 2/29는 평년에 2/28.
  - 반복 일정의 각 회차는 **일정의 원래 시간대 기준 같은 벽시계 시각**을 유지한다.
  - `deadlineOffset`: 회차 When + `days`, `time`이 있으면 `zone` 기준 그 시각의 `at` 마감.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `monthly on 31 → 2027-01-31, 2027-02-28, 2027-03-31` (`lastWhen`을 차례로 넣어 확인)
  - `yearly 2028-02-29 → 2029-02-28`
  - `weekly Mon/Thu from Mon 2026-12-07 → Thu 2026-12-10, then Mon 2026-12-14`
  - `afterCompletion 3 days completed 2026-12-09 → 2026-12-12`
  - `deadlineOffset {days:2,time:'15:00'} → at '…T15:00:00+09:00[Asia/Seoul]' two days after when`
  - `weekly event 09:00 New York keeps 09:00 local across DST (2026-03-02 → 2026-03-09)`
  - views: `buildUpcoming lists next occurrence of a repeating todo under repeats`

- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: PASS**

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): todo and event recurrence"`

---

### Task 7: 캘린더 규칙 (시간 블록, Outlook 바쁨, 기본 알림)

**Files:**
- Create: `packages/core/src/calendar.ts`
- Test: `packages/core/test/calendar.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2 타입
- Produces:

```ts
interface WorkHours { days: number[] /*1..7*/; start: string /*"HH:MM"*/; end: string; zone: string }
DEFAULT_WORK_HOURS: Omit<WorkHours, 'zone'> = { days: [1,2,3,4,5], start: '09:00', end: '18:00' }
DEFAULT_BLOCK_MINUTES = 60
DEFAULT_EVENT_ALERT_MINUTES = 10
DEFAULT_DEADLINE_REMINDER_MINUTES = 60
newBlock(todoId: Id, start: ZonedStr): Omit<TimeBlock, 'id'>               // end = start + 60분
applyBlockToTodo(todo: Todo, block: TimeBlock, zone: string): Todo         // When 당기기
shouldMarkBusy(ev: CalendarEvent, wh: WorkHours): boolean
busyPayload(): { subject: string; body: ''; location: ''; sensitivity: 'private'; showAs: 'busy' }
defaultDeadlineReminder(d: Deadline): ZonedStr | null                      // at − 60분, date면 null
```

  - `applyBlockToTodo`: When이 `none`·`someday`이거나 블록 날짜보다 늦으면 When을 `{date: 블록 날짜, evening: false}`로 바꾼다. 더 이르면 그대로 둔다.
  - `shouldMarkBusy`: `outlookBusy==='on'`이면 true, `'off'`이면 false, `'auto'`이면 일정이 업무 시간과 1분이라도 겹칠 때 true(업무 시간은 `wh.zone` 기준). 종일 일정은 `auto`에서 false.
  - `busyPayload().subject`는 `'바쁨'`이다. 개인 일정 제목은 절대 들어가지 않는다 — spec §5.7.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `newBlock end is start + 60m`
  - `block on 12-09 pulls when 12-12 → 12-09; keeps when 12-08; sets someday/none → 12-09`
  - `auto busy: Wed 12:30–13:30 Seoul → true; Sat 12:30 → false; Wed 18:00–19:00 → false; Wed 17:59–19:00 → true`
  - `auto busy uses work-hours zone: event 2026-12-09T03:30Z with wh.zone Asia/Seoul (12:30 local) → true`
  - `on/off overrides; all-day auto → false`
  - `busyPayload never contains event title` (`JSON.stringify(busyPayload())`에 `'치과'`가 없음)
  - `defaultDeadlineReminder: at 15:00 → 14:00 same zone; date deadline → null`

- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: PASS**

- [ ] **Step 5: 커밋** — `git commit -m "feat(core): time blocks, outlook busy rules, default reminders"`

---

### Task 8: 공개 API 점검과 마무리

**Files:**
- Modify: `packages/core/src/index.ts`
- Create: `packages/core/README.md` (공개 함수 목록과 날짜 문자열 규칙 3줄)
- Test: `packages/core/test/index.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성** — `import * as core from '../src/index'`로 불러와, 다음 이름이 모두 함수인지 확인한다: `todayIn, deadlineState, deadlineDate, effectiveWhen, isInbox, isToday, isEvening, isAnytime, isSomeday, logbook, buildToday, buildUpcoming, findDateToken, findTimeToken, parseQuickEntry, nextTodoOccurrence, expandEventOccurrences, newBlock, applyBlockToTodo, shouldMarkBusy, busyPayload, defaultDeadlineReminder`
- [ ] **Step 2: 실패 확인** → **Step 3: 누락된 re-export 추가** → **Step 4: `npm test && npm run typecheck` PASS**
- [ ] **Step 5: 브라우저 호환 확인** — `grep -rE "from 'node:|require\(" packages/core/src` 결과가 비어 있어야 한다.
- [ ] **Step 6: 커밋** — `git commit -m "feat(core): public API surface"`

---

## 다음 계획 (이 계획 범위 밖)

- **M0 회사 환경 확인 체크리스트** — 회사 PC에서 사용자가 직접 실행하는 것이라 별도 문서로 만든다.
- **M2 서버 + 동기화** — 작업 로그, HLC, IndexedDB, WebSocket. 이 코어의 `State`를 그대로 쓴다.
- **M3 Windows 웹 화면 + 껍데기**, **M4 iPhone 웹 화면**, **M5 Outlook·푸시**.
