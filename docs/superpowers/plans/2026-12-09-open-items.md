# 미결 항목 7건 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2026-12-09 인터뷰에서 정한 7건(카카오 바쁨, 태그 3종, 머리글 보관, Windows 알림, Outlook 메일 링크, 지운 기록 정리, Cloudflare 일일 백업)을 만든다.

**Architecture:** 7개 파트(A~G)로 나눈다. G(백업)만 F2의 `Hub.replace`와 `sync_epoch`를 쓰므로 F 뒤에 하고, 나머지는 서로 독립이라 파트마다 따로 끝내고 배포할 수 있다. 규칙은 지금처럼 `@todo/core`에 두고(서버·웹이 같은 코드를 씀), 서버 공통 로직은 `packages/server/src`에 두어 Node 서버와 Cloudflare Worker가 함께 쓴다. Worker 쪽에는 테스트가 없으므로 Worker 파일에는 배선만 넣고, 로직은 `src/`의 테스트되는 모듈에 둔다.

**Tech Stack:** TypeScript, React 19, Hono, SQLite(better-sqlite3 · Durable Object), Temporal polyfill, Vitest, Playwright, Tauri 2(Rust, `windows` crate COM).

**Spec:** `docs/superpowers/specs/2026-12-06-personal-todo-app-design.md` §8(이번 결정), 그 밖에 §5.2·§5.7·§5.8·§5.10·§5.11.

## Global Constraints

- 화면 문구는 한국어, 기존 설정·시트의 말투(“~합니다”)를 따른다. 새 색은 쓰지 않는다(§5.9 “색은 의미 있을 때만”).
- 인터뷰 결정: [설계자 판단] 기본값(업무 시간 평일 09–18시 등)은 바꾸지 않고, 그 값을 고치는 설정 화면도 만들지 않는다.
- Outlook에 쓰는 일정은 제목 “바쁨”(`BUSY_SUBJECT`), 본문·장소 없음, 비공개. 카카오 일정의 실제 제목은 절대 Outlook에 쓰지 않는다(§5.7, 반목표).
- 회사 일정(`o:` 외부 일정)은 절대 “바쁨” 대상이 아니다. 대상은 카카오 일정(`k:`)뿐이다.
- 테스트 명령: core `npm test -w packages/core`, server `npm test -w packages/server`, web 단위 `npm test -w packages/web`, e2e `npm run e2e -- <spec 파일>`, 타입 `npm run typecheck`, Rust `cd apps/windows && cargo test -p shell-core`.
- Windows 전용 Rust 코드(`#[cfg(windows)]`)는 이 Linux 환경에서 컴파일되지 않는다. 그런 코드는 `shell-core`의 순수 함수로 최대한 빼서 테스트하고, 나머지는 GitHub Actions `windows-shell` 빌드로 확인한다.
- 커밋 메시지는 기존처럼 영어 한 줄 요약.

## Review Focus

1. **카카오 반복 일정의 회차 하나만 끈 경우**: 회차마다 id가 달라(`<eventid>_<시작>`) 끈 회차만 빠지고 나머지는 그대로 막혀야 한다 → Task A1 테스트 `turning one occurrence off leaves the others busy`.
2. **카카오 일정이 시각만 바뀌어 다시 들어올 때**: 가져오기가 `outlookBusy` 필드를 지우면 사용자가 끈 설정이 사라진다 → Task A1 테스트 `re-import keeps the user's outlookBusy`.
3. **태그 계층의 순환**(A의 상위가 B, B의 상위가 A): 필터·하위 계산이 무한 루프에 빠지면 안 된다 → Task B1 테스트 `a parent cycle terminates`.
4. **오래 꺼져 있던 기기가 정리된 기록 이전의 seq로 동기화**: 지운 할 일이 되살아나면 안 되고, 그 기기의 보내지 않은 편집은 남아야 한다 → Task F2 테스트 `a stale device is reset and keeps its pending ops`.
5. **Windows 앱이 꺼졌는데 Chrome 알림도 막혀 알림이 아예 안 오는 경우**: Windows 앱이 3분 넘게 동기화하지 않으면 Chrome 웹 푸시가 다시 나가야 한다 → Task D1 테스트 `windows pushes resume once the desktop app goes quiet`.

---

## 파트 A. 카카오 일정을 Outlook “바쁨”으로

카카오 일정은 `external` 컬렉션에 `k:` 접두어 id로 들어온다. 여기에 사용자가 기기에서 쓰는 선택 필드 `outlookBusy`를 더한다. 가져오기(`importExternal`)는 `title/start/end/allDay/location`만 고치므로 이 필드는 필드 단위 병합으로 살아남는다. `wantedBusy`가 카카오 일정도 내놓으면 서버(Graph)와 Windows 앱(데스크톱 Outlook) 두 경로가 모두 따라온다.

### Task A1: core — 카카오 일정의 바쁨 대상 계산

**Files:**
- Modify: `packages/core/src/model.ts` (`ExternalEvent`)
- Modify: `packages/core/src/busy.ts` (`wantedBusy`)
- Test: `packages/core/test/calendar.test.ts`, `packages/server/test/kakao-import.test.ts`

**Interfaces:**
- Produces: `ExternalEvent` gains `outlookBusy?: OutlookBusy`(없으면 `'auto'`). `wantedBusy`가 `k:` 외부 일정마다 `{ key: \`kakao:${ev.id}\`, start, end }`를 더한다.

- [ ] **Step 1: 실패하는 테스트** (`calendar.test.ts`, 업무 시간 평일 09–18 Asia/Seoul, 창 `2026-12-07`~`2026-12-13`)
  - `kakao event in work hours is wanted busy` — `k:abc` 12-08(화) 14:00–15:00 → `[{ key: 'kakao:k:abc', … }]`
  - `outlook external events are never wanted busy` — 같은 시각의 `o:abc` → 결과 없음
  - `kakao event with outlookBusy off is skipped; on forces a weekend event` — `off`면 없음, 12-12(토) 14:00 `on`이면 있음
  - `kakao all-day event is not busy by default`
  - `turning one occurrence off leaves the others busy` — `k:e_20261208T0500`(off), `k:e_20261209T0500`(auto) → 키 하나만
- [ ] **Step 2:** `npm test -w packages/core` → 위 테스트 FAIL
- [ ] **Step 3:** `ExternalEvent`에 `outlookBusy?: OutlookBusy` 추가. `wantedBusy`에서 `state.external` 중 `id.startsWith('k:')`이고 블록과 같은 `inWindow` 안인 것을 `{ …, outlookBusy: ev.outlookBusy ?? 'auto' }` `CalendarEvent`로 바꿔 `shouldMarkBusy`에 넣는다.
- [ ] **Step 4: 실패하는 테스트** (`kakao-import.test.ts`) `re-import keeps the user's outlookBusy` — 가져온 뒤 기기가 `put external k:… { outlookBusy: 'off' }`, 같은 일정을 시각만 바꿔 다시 `importExternal` → 행의 `outlookBusy`가 `'off'` 그대로.
- [ ] **Step 5:** `npm test -w packages/core && npm test -w packages/server` → PASS(서버 쪽은 코드 변경 없이 통과해야 한다. 실패하면 `importExternal`의 새 행 생성 분기가 필드를 지우지 않게 고친다)
- [ ] **Step 6: 커밋** — `Mark Kakao events busy in Outlook during work hours`

### Task A2: web — 카카오 일정 시트의 “Outlook에 바쁨 표시”

**Files:**
- Modify: `packages/web/src/ui/today/EventEditor.tsx` (`ExternalSheet`)
- Modify: `packages/web/src/store/actions.ts`
- Test: `packages/web/e2e/kakao.spec.ts`

**Interfaces:**
- Consumes: A1의 `ExternalEvent.outlookBusy`, `EventEditor.tsx`의 `BUSY` 선택지(그대로 재사용).
- Produces: `setExternalBusy(s: Store, id: string, v: OutlookBusy): void` — `put external id { outlookBusy: v === 'auto' ? null : v }`, 라벨 `'Outlook 바쁨 표시'`(되돌리기 가능).

- [ ] **Step 1: 실패하는 e2e** — `kakao sheet sets outlook busy and undo restores it`: replica에 `k:` 일정 주입 → 타임라인에서 열기 → “Outlook” 선택에서 “표시하지 않음” → 행의 `outlookBusy === 'off'` → Ctrl+Z → 필드 없음. `outlook sheet has no busy choice`: `o:` 일정 시트에는 선택이 없다.
- [ ] **Step 2:** `npm run e2e -- e2e/kakao.spec.ts` → FAIL
- [ ] **Step 3:** `ExternalSheet`에서 `src === '카카오'`일 때 `xs-facts` 아래에 `<select aria-label="Outlook 바쁨">`(값 `ev.outlookBusy ?? 'auto'`, 선택지 `BUSY`)을 둔다. 안내 문구는 “카카오톡 캘린더에서 가져온 일정이라 내용은 여기서 고칠 수 없습니다. 회사 Outlook에는 제목 없이 ‘바쁨’으로만 표시됩니다.”로 바꾼다. Outlook 일정 문구는 그대로.
- [ ] **Step 4:** e2e PASS, `npm run typecheck` PASS
- [ ] **Step 5: 커밋** — `Kakao event sheet: choose whether it blocks Outlook`

---

## 파트 B. 태그

규칙: 할 일이 태그 X를 “가진다” = 할 일 자신의 태그, 소속 프로젝트의 태그, 소속 영역(직접이거나 프로젝트의 영역)의 태그 중 하나가 X이거나 X의 하위 태그다(Things와 같은 상속).

### Task B1: core — 태그 계층과 매칭

**Files:**
- Create: `packages/core/src/tags.ts` (+ `index.ts`에서 re-export)
- Test: `packages/core/test/tags.test.ts`

**Interfaces:**
- Produces:
  - `tagAndDescendants(state: State, tagId: Id): Set<Id>` — 휴지통 태그 제외, 순환에도 끝난다.
  - `effectiveTagIds(todo: Todo, state: State): Set<Id>` — 자신 + 프로젝트 + 영역 태그.
  - `todoHasTag(todo: Todo, tagId: Id, state: State): boolean`
  - `canParent(state: State, tagId: Id, parentId: Id): boolean` — 자기 자신이나 자기 하위를 상위로 고르면 false.
  - `tagForShortcut(state: State, key: string): Tag | undefined` — `key`는 소문자 한 글자 `[a-z0-9]`, 휴지통 태그 제외.

- [ ] **Step 1: 실패하는 테스트** — `descendants include grandchildren`, `a parent cycle terminates`(A→B→A, 결과 {A,B}), `todo matches through its project's and area's tags`, `todo matches a parent tag through a child tag`, `canParent rejects self and descendants`, `tagForShortcut ignores trashed tags`
- [ ] **Step 2:** `npm test -w packages/core` → FAIL
- [ ] **Step 3:** 구현(방문 집합으로 BFS)
- [ ] **Step 4:** PASS
- [ ] **Step 5: 커밋** — `Core: tag hierarchy, inherited tags and shortcuts`

### Task B2: web — 리스트 상단 태그 필터 바

**Files:**
- Create: `packages/web/src/ui/TagFilterBar.tsx` (+ 스타일은 `app.css`)
- Modify: `packages/web/src/ui/pages.tsx` (Inbox, Today, Anytime, Someday, Project, Area 페이지)
- Modify: `packages/web/src/ui/TagPage.tsx`
- Test: `packages/web/e2e/tags.spec.ts` (새 파일)

**Interfaces:**
- Consumes: B1의 `effectiveTagIds`, `todoHasTag`, `tagAndDescendants`.
- Produces: `useTagFilter(todos: Todo[]): { bar: ReactNode; keep: (t: Todo) => boolean }` — 칩 목록은 그 리스트의 할 일이 가진 태그와 그 상위 태그(이름순). 고른 태그는 경로별로 화면 상태에만 두고 저장하지 않는다. 태그가 하나도 없으면 `bar`는 `null`. “전체” 칩으로 해제.

- [ ] **Step 1: 실패하는 e2e** — `filter bar shows only tags used in the list and filters rows`, `choosing a parent tag keeps child-tagged rows`, `a project tag filters every to-do in that project`, `tag page lists to-dos of child tags`, `list without tags shows no bar`
- [ ] **Step 2:** `npm run e2e -- e2e/tags.spec.ts` → FAIL
- [ ] **Step 3:** 훅 구현, 6개 페이지에서 `sections`의 `todos`에 `keep`을 적용하고 `PageHead` 바로 아래에 `bar`를 둔다. Today는 할 일 목록에만 적용하고 타임라인은 그대로 둔다. `TagPage`의 목록을 `todoHasTag`로 바꾼다.
- [ ] **Step 4:** e2e PASS(데스크톱·`*.mobile` 둘 다 칩이 한 줄 가로 스크롤로 넘치지 않는지 확인), typecheck PASS
- [ ] **Step 5: 커밋** — `Tag filter bar on lists; parent tags include their children`

### Task B3: web — 상위 태그 정하기와 태그 단축키

**Files:**
- Modify: `packages/web/src/ui/TagPage.tsx`, `packages/web/src/store/actions.ts`, `packages/web/src/ui/keyboard.tsx`, `packages/web/src/ui/Shortcuts.tsx`
- Test: `packages/web/e2e/tags.spec.ts`

**Interfaces:**
- Consumes: B1의 `canParent`, `tagForShortcut`.
- Produces: `toggleTag(s: Store, todoIds: string[], tagId: string): void` — 고른 할 일 모두에 그 태그가 있으면 모두 떼고, 아니면 모두 붙인다. 한 번의 되돌리기 단계. 기존 `updateTag(s, id, patch)`로 `parentId`·`shortcut`을 저장한다.

- [ ] **Step 1: 실패하는 e2e** — `tag menu sets a parent and the picker hides descendants`, `tag menu sets a one-letter shortcut and a second tag cannot take it`, `Shift+letter toggles the tag on selected rows, also with the Korean layout`(같은 `e.code`), `Shift+letter with no matching tag does nothing`
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** 태그 메뉴에 “상위 태그 정하기”(시트: 상위 없음 + `canParent`가 참인 태그들)와 “단축키 정하기”(시트: 키 하나를 누르면 저장, 이미 쓰는 키면 “‘업무’ 태그가 쓰고 있습니다” 안내, “지우기”). `keyboard.tsx`의 선택 처리에서 `e.shiftKey && !ctrl && !e.altKey`이고 `e.code`가 `Key[A-Z]`/`Digit[0-9]`이면 `tagForShortcut` → `toggleTag` → 토스트 “‘업무’ 태그를 붙였습니다/뗐습니다”. `Shortcuts.tsx` “선택한 할 일”에 `['Shift+글자', '그 단축키의 태그 붙이기 / 떼기']`.
- [ ] **Step 4:** e2e PASS, 기존 `keyboard.spec.ts` PASS(Shift+↑↓ 다중 선택이 깨지지 않음)
- [ ] **Step 5: 커밋** — `Tags: choose a parent and a keyboard shortcut`

---

## 파트 C. 머리글 보관

Things와 같게: 보관하면 머리글이 프로젝트에서 사라지고, 남은 할 일은 완료 처리돼 완료 기록으로 간다. 프로젝트 끝의 “보관된 머리글”에서 되돌릴 수 있다(할 일은 완료 상태로 남는다).

### Task C1: 보관·되돌리기

**Files:**
- Modify: `packages/web/src/store/actions.ts`, `packages/web/src/ui/pages.tsx` (`HeadingTitle`, `ProjectPage`)
- Test: `packages/web/e2e/manage.spec.ts`

**Interfaces:**
- Produces: `archiveHeading(s: Store, id: string, zone = localZone()): void` — 그 머리글의 열린 할 일 모두 `status: 'done'`, `completedAt` 지금, 머리글 `archived: true`. 한 번의 되돌리기 단계(라벨 `'머리글 보관'`). 반복 할 일의 다음 회차는 만들지 않는다. `unarchiveHeading(s: Store, id: string): void` — `archived: false`.

- [ ] **Step 1: 실패하는 e2e** — `archiving a heading with open to-dos asks, completes them and hides the heading`(확인 시트 문구 “남은 할 일 2개를 완료로 처리하고 보관할까요?”), `archiving an empty heading needs no confirmation`, `archived headings are listed at the project foot and can be restored`, `Ctrl+Z after archiving restores the heading and its open to-dos`
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** `HeadingTitle`의 × 단추를 `PageMenu`(“보관”, “삭제”(danger))로 바꾼다. 열린 할 일이 있으면 기존 `ConfirmSheet`로 묻는다. `ProjectPage` `page-foot`에 보관된 머리글이 있을 때만 `보관된 머리글 N개` 단추 → 펼치면 머리글 이름마다 “되돌리기”.
- [ ] **Step 4:** e2e PASS(데스크톱·모바일), typecheck PASS
- [ ] **Step 5: 커밋** — `Archive and restore project headings`

---

## 파트 D. Windows 앱의 Windows 알림

Windows 앱(WebView2)은 웹 푸시를 받지 못한다. 그래서 Windows 앱 안의 웹앱이 동기화된 상태로 직접 알림 시각을 계산해(`dueAlerts`, 서버와 같은 코드) 셸에 Windows 알림을 띄우게 한다. 같은 PC의 Chrome에 같은 알림이 또 오지 않도록, 서버는 Windows 앱이 살아 있는 동안(최근 3분 안에 동기화) **Windows에서 등록한 웹 푸시 구독**에는 보내지 않는다. 기기는 iPhone과 회사 PC뿐이라는 인터뷰 결과를 전제로 한다(다른 Windows PC의 Chrome도 그동안 웹 푸시를 받지 않는다).

### Task D1: server — 데스크톱 알림 기기와 Windows 구독 건너뛰기

**Files:**
- Modify: `packages/server/src/db.ts` (`push_subs.platform` 열), `packages/server/src/push.ts`, `packages/server/src/app.ts`
- Test: `packages/server/test/push.test.ts`

**Interfaces:**
- Produces:
  - `push_subs`에 `platform text not null default 'other'`. `createDb`에서 `alter table … add column`을 try/catch로 한 번 시도(이미 있으면 무시).
  - `POST /api/push/subscribe` 본문 `{ subscription, platform?: 'windows' | 'ios' | 'other' }`.
  - `PUT /api/notify/desktop` 본문 `{ on: boolean }` — 켜면 kv `notify.desktop_device` = 요청한 기기 id, 끄면 `''`.
  - `/api/sync`를 부른 기기가 `notify.desktop_device`이면 kv `notify.desktop_seen` = `now()`.
  - `export const DESKTOP_QUIET_MS = 3 * 60_000;` — `runOnce`는 `now - desktop_seen < DESKTOP_QUIET_MS`이면 `platform = 'windows'` 구독을 건너뛴다.

- [ ] **Step 1: 실패하는 테스트** — `subscribe stores the platform`, `while the desktop app syncs, windows subscriptions get no push but ios does`, `windows pushes resume once the desktop app goes quiet`(`advance(DESKTOP_QUIET_MS + 1)`), `old subscriptions without platform still get pushes`
- [ ] **Step 2:** `npm test -w packages/server` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** PASS, typecheck(worker 포함) PASS
- [ ] **Step 5: 커밋** — `Push: skip Windows subscriptions while the Windows app shows alerts`

### Task D2: web — 플랫폼 보고와 Windows 앱 안의 알림 계산

**Files:**
- Create: `packages/web/src/sync/desktopAlerts.ts`
- Modify: `packages/web/src/ui/settings/Settings.tsx` (구독 시 `platform`, 알림 행), `packages/web/src/sync/start.ts`(시작 배선)
- Test: `packages/web/test/desktop-alerts.test.ts`

**Interfaces:**
- Consumes: core `dueAlerts`, `desktopInvoke()`(`sync/desktopOutlook.ts`), D1의 API, D3의 셸 명령 `notify`.
- Produces:
  - `platformOf(ua: string): 'windows' | 'ios' | 'other'`
  - `alertsToShow(state: State, from: number, to: number, shown: Set<string>, zone: string): Alert[]` — `dueAlerts` 중 `shown`에 없는 것. 창은 `(to - MISSED_ALERT_WINDOW_MS(15분), to]`.
  - `startDesktopAlerts(store: Store, conn: Conn, invoke: Invoke): () => void` — 매분 `alertsToShow` → `invoke('notify', { title, body, url })` → 보낸 key를 localStorage `todo.desktopAlerts.shown`(7일 지난 것 정리)에 기록. 시작할 때 `PUT /api/notify/desktop { on: true }`.
  - Windows 앱에서는 설정 › 알림 행이 “Windows 알림으로 받습니다(이 PC의 Chrome에는 Windows 앱이 꺼져 있을 때만 갑니다)”를 보여 주고 웹 푸시 구독 단추를 숨긴다.

- [ ] **Step 1: 실패하는 테스트** — `platformOf recognises Windows, iPhone and others`, `alertsToShow skips keys already shown`, `alertsToShow catches a reminder that synced in 10 minutes late`, `startDesktopAlerts invokes notify once per alert across two ticks`(가짜 타이머·가짜 invoke)
- [ ] **Step 2:** `npm test -w packages/web` → FAIL
- [ ] **Step 3:** 구현. 기존 구독(Chrome)은 앱을 열 때마다 `subscribe`를 `platform`과 함께 다시 보낸다(이미 권한이 있고 구독이 있을 때만).
- [ ] **Step 4:** PASS, typecheck PASS
- [ ] **Step 5: 커밋** — `Windows app computes reminders itself; browsers report their platform`

### Task D3: Windows 셸 — `notify` 명령

**Files:**
- Modify: `apps/windows/src-tauri/Cargo.toml` (`tauri-plugin-notification = "2"`), `src/main.rs`, `capabilities/server.json`

**Interfaces:**
- Produces: `#[tauri::command] fn notify(app: AppHandle, title: String, body: String, url: String) -> Result<(), String>` — 저장된 서버 주소의 페이지에서만 허용(기존 `outlook_busy_sync`와 같은 확인). 알림 클릭 시 동작은 플러그인이 Windows 데스크톱에서 지원하는 범위(앱 창 앞으로)만 쓰고 `url`은 지금은 쓰지 않는다.

- [ ] **Step 1:** 플러그인 등록, 명령 추가, `server.json` 권한에 `allow-notify` 추가
- [ ] **Step 2:** `cd apps/windows && cargo test -p shell-core` PASS(셸 코드는 여기서 빌드되지 않음)
- [ ] **Step 3:** 브랜치를 푸시해 GitHub Actions `windows-shell` 빌드가 통과하는지 확인
- [ ] **Step 4: 커밋** — `Windows app: show reminders as Windows notifications`
- [ ] **Step 5: 수동 확인(사용자):** 회사 PC에서 1분 뒤 리마인더 → Windows 알림 1번, Chrome 알림 없음. Windows 앱 종료 후 4분 뒤 리마인더 → Chrome 알림.

---

## 파트 E. 데스크톱 Outlook 메일을 빠른 입력 링크로

### Task E1: shell-core — 메일 링크 형식

**Files:**
- Modify: `apps/windows/shell-core/src/lib.rs`

**Interfaces:**
- Produces:
  - `pub const MAIL_SCHEME: &str = "outlook-mail:";`
  - `pub fn mail_link(entry_id: &str) -> Option<String>` — EntryID가 16진수(`[0-9A-Fa-f]`, 1~1024자)일 때만 `outlook-mail:<id>`.
  - `pub fn parse_mail_link(url: &str) -> Option<&str>` — 위 형식일 때만 id.
  - `quick_entry_url(server, url, title, link_title: Option<&str>)` — `&linkTitle=`를 더한다(기존 호출부는 `None`).

- [ ] **Step 1: 실패하는 테스트** — `mail_link accepts hex and rejects anything else`(`"00AB"` → `Some("outlook-mail:00AB")`, `"x;calc"` → `None`), `parse_mail_link round-trips`, `quick_entry_url adds linkTitle`
- [ ] **Step 2:** `cargo test -p shell-core` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** PASS
- [ ] **Step 5: 커밋** — `shell-core: Outlook mail links`

### Task E2: 셸 — 선택한 메일 읽기와 링크 열기

**Files:**
- Modify: `apps/windows/src-tauri/src/active_url.rs`, `src/outlook_com.rs`, `src/main.rs`

**Interfaces:**
- Consumes: E1.
- Produces:
  - `outlook_com::selected_mail() -> Option<(String /*EntryID*/, String /*subject*/)>` — 앞 창이 클래식 Outlook(`rctrl_renwnd32`)일 때 `ActiveWindow`가 메일 창이면 `CurrentItem`, 목록이면 `Selection.Item(1)`. 메일(`Class == 43`)이 아니면 `None`.
  - `outlook_com::open_mail(entry_id: &str) -> Result<(), String>` — `Session.GetItemFromID(id).Display()`.
  - `ActivePage`에 `link_title: Option<String>`. Outlook일 때 `url = mail_link(id)`, `title = 제목`, `link_title = "메일: <제목>"`. 시간 제한은 Outlook일 때만 1500ms.
  - 메인·빠른 입력 창 `on_navigation`: `parse_mail_link`가 맞으면 `open_mail`을 다른 스레드에서 부르고 이동은 막는다.

- [ ] **Step 1:** 구현(Windows 전용 코드)
- [ ] **Step 2:** `cargo test -p shell-core` PASS, GitHub Actions `windows-shell` 빌드 통과
- [ ] **Step 3: 커밋** — `Windows app: attach the selected Outlook mail to quick entry`
- [ ] **Step 4: 수동 확인(사용자):** Outlook에서 메일을 고르고 단축키 → 제목이 채워지고 링크 “메일: …”. 저장한 할 일 카드의 링크를 Windows 앱에서 누르면 그 메일이 열린다.

### Task E3: web — 메일 링크 표시

**Files:**
- Modify: `packages/web/src/ui/App.tsx`(`linkTitle` 읽기), `src/ui/quick/QuickEntry.tsx`(`QuickPrefill.linkTitle`), `src/ui/list/TodoCard.tsx`
- Test: `packages/web/e2e/quick.spec.ts`

**Interfaces:**
- Produces: `QuickPrefill.linkTitle?: string` → 링크 `{ url, title: linkTitle ?? '' }`. 카드에서 `outlook-mail:` 링크는 `target` 없이 그린다(셸이 이동을 가로챔). 셸 밖(`desktopInvoke()`가 null)에서는 누를 수 없는 글자로 그리고 `title="Windows 앱에서만 열립니다"`.

- [ ] **Step 1: 실패하는 e2e** — `/add with an outlook-mail url and linkTitle saves a link titled 메일: …`, `outside the Windows app a mail link is plain text with a hint`
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋** — `Show Outlook mail links on to-do cards`

---

## 파트 F. 지운 기록 정리

지금은 지운 항목의 tombstone(`meta[...].deleted`)과 그 항목의 작업 로그가 영원히 남는다. 정해진 기간이 지난 것을 지운다.

- 기기: 지운 지 **30일** 지난 tombstone을 replica에서 지운다.
- 서버: 지운 지 **60일** 지난 tombstone을 replica에서 지우고, 그 항목의 작업 로그(put·del)도 지운다. 서버가 기기보다 오래 들고 있으므로, 서버가 같은 id를 다시 쓸 때(외부 일정 행 id 재사용) 기기는 이미 그 tombstone을 잊은 뒤다.
- 서버는 tombstone이 있는 항목에 들어오는 `put`을 로그에 남기지 않는다(어차피 효과가 없는 op이고, tombstone을 잊은 기기에서 되살아나는 것을 막는다).
- 지워진 로그 이전의 seq로 동기화하는 기기는 서버 상태로 다시 맞춘다(보내지 않은 편집은 유지).

### Task F1: core — tombstone 정리

**Files:**
- Modify: `packages/core/src/sync/replica.ts`, `packages/core/src/sync/hlc.ts`
- Test: `packages/core/test/sync.test.ts`

**Interfaces:**
- Produces:
  - `hlcFloor(ms: number): Hlc` — 그 시각의 가장 작은 HLC 문자열(형식 `HLC_PATTERN`의 15자리 ms, 카운터 `00000`).
  - `pruneTombstones(r: Replica, before: Hlc): Replica` — `deleted < before`인 meta 항목을 지운다. 바뀐 게 없으면 같은 객체를 돌려준다.
  - `export const CLIENT_TOMBSTONE_DAYS = 30, SERVER_TOMBSTONE_DAYS = 60;`

- [ ] **Step 1: 실패하는 테스트** — `prune drops old tombstones and keeps recent ones`, `prune returns the same replica when nothing is old`, `after pruning, a put for the id creates the row again`(재사용 가능함을 문서화)
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋** — `Core: prune old tombstones`

### Task F2: server — 로그 압축과 오래된 기기 다시 맞추기

**Files:**
- Create: `packages/server/src/compact.ts`
- Modify: `packages/server/src/hub.ts`(tombstone 항목에 대한 put 버리기), `src/app.ts`(`/api/sync` 응답), `src/db.ts`(`lastSeq`), `src/main.ts`, `worker/index.ts`(하루 한 번 호출)
- Test: `packages/server/test/compact.test.ts`

**Interfaces:**
- Consumes: F1.
- Produces:
  - `compactLog(db: Db, hub: Hub, nowMs: number): { removedOps: number; prunedTombstones: number }` — 60일 지난 tombstone 항목의 op를 `json_extract(op,'$.collection')`·`'$.id'`로 지우고, 지운 op 중 가장 큰 seq를 kv `compacted_through`에 기록(기존 값보다 클 때만), hub replica에 `pruneTombstones` 적용. `Hub`에 `replace(replica: Replica): void` 추가.
  - `db.lastSeq()`는 `sqlite_sequence`의 값을 써서, 마지막 op가 지워져도 줄지 않는다.
  - `/api/sync`: `since > 0 && since < compacted_through`이거나 요청의 `epoch`가 kv `sync_epoch`와 다르면(둘 다 있을 때만) `{ reset: true }`. 정상 응답에는 `epoch`를 넣는다(없으면 kv에 무작위 값을 만들어 둔다).
  - Node: `main.ts`의 하루 한 번 백업 옆에서 호출. Worker: `tick`에서 UTC 날짜가 kv `compact.last`와 다를 때 한 번 부르고, 바로 `saveSnapshot()`(정리된 replica가 스냅샷에 남도록).

- [ ] **Step 1: 실패하는 테스트** — `compacts ops of rows deleted over 60 days ago and keeps newer ones`, `a put for a tombstoned row is not logged`, `lastSeq does not go back after compaction`, `sync with since before compacted_through answers reset`, `sync with a different epoch answers reset`, `a fresh device (since 0) gets the compacted log without reset`
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS, typecheck(worker) PASS
- [ ] **Step 5: 커밋** — `Server: compact the op log of long-deleted rows`

### Task F3: web — 기기 쪽 정리와 reset 처리

**Files:**
- Modify: `packages/web/src/store/store.ts`, `packages/web/src/sync/client.ts`
- Test: `packages/web/test/store.test.ts`, `packages/web/test/sync-client.test.ts`

**Interfaces:**
- Consumes: F1, F2의 응답 형식.
- Produces:
  - `Store.open`에서 불러온 replica에 `pruneTombstones(…, hlcFloor(now - CLIENT_TOMBSTONE_DAYS일))`.
  - `Store.rebase(replica: Replica, seq: number): void` — 서버 replica로 바꾼 뒤 아직 보내지 않은 `pending` op를 다시 적용한다. `pending`은 유지, 되돌리기 기록은 비운다.
  - `Store.epoch?: string` 저장(`Saved`에 선택 필드), 동기화 요청에 실어 보낸다.
  - 동기화 클라이언트: 응답이 `{ reset: true }`면 `GET /api/state` → `store.rebase(replica, seq)` → 계속.

- [ ] **Step 1: 실패하는 테스트** — `open prunes tombstones older than 30 days`, `rebase keeps pending edits on top of the server state`, `a stale device is reset and keeps its pending ops`(가짜 fetch: 첫 응답 reset, `/api/state`, 다음 동기화에 pending 전송)
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS, `npm run e2e -- e2e/two-devices.preview.spec.ts` PASS
- [ ] **Step 5: 커밋** — `Devices prune old tombstones and resync when the server log was compacted`

---

## 파트 G. Cloudflare 일일 백업

Durable Object 저장소와 따로 R2 버킷에 하루 한 번 스냅샷을 남긴다(무료 범위). 버킷이 연결되지 않았으면 아무것도 하지 않는다. 복원은 관리자 비밀번호로 부르는 API 하나로 한다. 복원하면 F2의 `sync_epoch`를 바꿔 모든 기기를 서버 상태로 다시 맞춘다(백업 이후 동기화된 편집은 잃는다. 기기에서 아직 보내지 않은 편집은 남는다).

### Task G1: 백업·복원 모듈

**Files:**
- Create: `packages/server/src/cloudBackup.ts`
- Test: `packages/server/test/cloud-backup.test.ts`

**Interfaces:**
- Consumes: F2의 `Hub.replace`, kv `sync_epoch`.
- Produces:
  - `interface Bucket { put(key: string, body: string): Promise<void>; get(key: string): Promise<string | null>; list(prefix: string): Promise<string[]>; delete(keys: string[]): Promise<void> }`
  - `backupToBucket(db: Db, hub: Hub, bucket: Bucket, now: Date, keep = 7): Promise<string | null>` — UTC 날짜가 kv `backup.last`와 같으면 `null`. 아니면 `backups/todo-YYYY-MM-DD.json`에 `{ version: 1, seq: db.lastSeq(), replica }`를 쓰고 7개만 남긴다. Outlook·카카오 토큰(kv)은 넣지 않는다.
  - `restoreFromBucket(db: Db, hub: Hub, bucket: Bucket, key: string): Promise<{ seq: number }>` — 내용을 확인한 뒤 ops 테이블을 비우고, hub replica를 바꾸고, kv `sync_epoch`를 새 값으로.

- [ ] **Step 1: 실패하는 테스트**(메모리 Bucket) — `writes one backup per UTC day and keeps seven`, `backup leaves tokens out`, `restore replaces state, keeps seq increasing and changes the epoch`, `restore rejects a file that is not a backup`
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋** — `Server: daily snapshot to a bucket and restore`

### Task G2: Worker 배선과 문서

**Files:**
- Modify: `packages/server/worker/index.ts`, `wrangler.jsonc`, `docs/deploy-cloudflare.md`

**Interfaces:**
- Consumes: G1.
- Produces: `Env.BACKUPS?: R2Bucket`(R2 → `Bucket` 어댑터), `tick`에서 `backupToBucket`. `POST /api/backup/restore` 본문 `{ key }`, 헤더 `x-admin-secret`가 `ADMIN_SECRET`와 같을 때만(`safeEqual`), 성공하면 `saveSnapshot()`으로 복원한 replica를 스냅샷에 쓴 뒤(이걸 빼면 다시 시작할 때 옛 스냅샷을 읽는다) Durable Object를 다시 시작(`ctx.abort`)한다. `GET /api/backup/list`도 같은 조건.

- [ ] **Step 1:** 배선, `wrangler.jsonc`에 `r2_buckets`(binding `BACKUPS`, bucket `things-backups`) 추가. 문서 “백업” 절에 버킷 만들기(`npx wrangler r2 bucket create things-backups`), 확인, 복원 curl 예시, 잃는 범위를 적는다.
- [ ] **Step 2:** typecheck PASS, `npx wrangler dev --test-scheduled`로 Cron을 한 번 부르고 로컬 R2에 파일이 생기는지 확인
- [ ] **Step 3: 커밋** — `Cloudflare: daily backups to R2 and a restore endpoint`
- [ ] **Step 4: 수동(사용자):** Cloudflare 대시보드에서 R2를 켜고(결제 수단 등록이 필요할 수 있음) 버킷을 만든 뒤 배포.

---

## 마무리

- [ ] 설계 문서 §8의 “이번에 만들 것”에 끝난 항목을 표시하고, M0 점검표에 Windows 알림·메일 링크 확인 항목을 더한다.
- [ ] `npm test && npm run typecheck && npm run e2e` 전체 통과
