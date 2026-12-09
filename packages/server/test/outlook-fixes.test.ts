import { describe, expect, test } from 'vitest';
import type { CalendarEvent, State, WorkHours } from '@todo/core';
import { emptyReplica } from '@todo/core';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { GraphNotFound, type BusyBody, type GraphClient } from '../src/outlook/graph';
import { reconcileBusy, wantedBusy } from '../src/outlook/busy';
import { createOutlookSync, ensureOutlookTables, loadConn, outlookRoutes, saveConn, type OutlookDeps } from '../src/outlook/routes';
import { sealToken } from '../src/outlook/crypto';

const SECRET = 'admin-secret-0123456789';
const Z = (s: string) => `${s}:00+09:00[Asia/Seoul]`;
const wh: WorkHours = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', zone: 'Asia/Seoul' };
const ev = (id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id, title: '치과', start: Z(start), end: Z(end), allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto', areaId: 'work', ...extra });
/** The 업무 area: only its items are mirrored to Outlook. */
const state = (p: Partial<State>): State => ({ ...emptyReplica().state, areas: [{ id: 'work', title: '업무', order: 'a0', tagIds: [] }], ...p });
const window = ['2026-12-01', '2026-12-31'] as const;
const db = () => { const d = openDb(':memory:'); ensureOutlookTables(d); return d; };

function fakeGraph() {
  const events = new Map<string, BusyBody>(); const calls: string[] = []; let n = 0;
  const g: GraphClient = {
    calendarView: async () => [],
    async createEvent(b) { const id = `g${++n}`; events.set(id, b); calls.push(`create ${b.start}`); return { id }; },
    async updateEvent(id, b) { calls.push(`update ${id} ${b.subject} ${b.start}`); if (!events.has(id)) throw new GraphNotFound(id); events.set(id, b); },
    async deleteEvent(id) { calls.push(`delete ${id}`); if (!events.delete(id)) throw new GraphNotFound(id); },
  };
  return { g, events, calls };
}

/** Fake Microsoft endpoints for the whole sync: token, calendarView, and event writes (slow, to expose overlap). */
function fakeMs(opts: { tokenStatus?: number; ics?: string } = {}) {
  const calls: string[] = []; let n = 0; const live = new Set<string>();
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}`);
    if (url.includes('calendar.ics')) return new Response(opts.ics ?? '');
    if (url.includes('/oauth2/v2.0/token')) {
      if (opts.tokenStatus) return new Response(JSON.stringify({ error: 'temporarily_unavailable' }), { status: opts.tokenStatus });
      return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: 'Calendars.ReadWrite offline_access' });
    }
    if (url.includes('/me/calendarView')) return Response.json({ value: [] });
    if (method === 'POST' && url.endsWith('/me/events')) { await new Promise((r) => setTimeout(r, 15)); const id = `g${++n}`; live.add(id); return Response.json({ id }); }
    const m = url.match(/\/me\/events\/([^/?]+)$/);
    if (m && method === 'DELETE') return live.delete(m[1]!) ? new Response(null, { status: 204 }) : new Response('', { status: 404 });
    if (m && method === 'PATCH') return live.has(m[1]!) ? Response.json({}) : new Response('', { status: 404 });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls, live };
}
function setup(ms: ReturnType<typeof fakeMs>, tokens = { access: 'a', refresh: 'r', expiresAt: Date.parse('2027-01-01'), scope: 'Calendars.ReadWrite' }) {
  const d = openDb(':memory:'); const hub = createHub(d);
  const now = Date.parse('2026-12-07T00:00:00Z');
  const deps: OutlookDeps = { db: d, hub, adminSecret: SECRET, cfg: { clientId: 'c', tenant: 'organizations', redirectUri: 'https://x/cb' }, fetchImpl: ms.fetchImpl, now: () => now, zone: 'Asia/Seoul' };
  ensureOutlookTables(d);
  saveConn(d, { level: 1, status: 'ok', sealed: sealToken(SECRET, tokens) });
  hub.append('pc', [{ kind: 'put', collection: 'areas', id: 'work', hlc: '000000000000001-00000-pc', fields: { id: 'work', title: '업무', order: 'a0', tagIds: [] } }]);
  const app = createApp({ db: d, hub, adminSecret: SECRET, now: () => now, extend: (a) => outlookRoutes(deps)(a) });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const register = async () => ((await (await call('POST', '/api/devices', { name: 'pc', secret: SECRET })).json()) as { token: string }).token;
  const putEvent = (e: CalendarEvent) => hub.append('pc', [{ kind: 'put', collection: 'events', id: e.id, hlc: `${String(Date.now() + Math.random() * 1000 | 0).padStart(15, '0')}-00000-pc`, fields: { ...e } }]);
  return { d, hub, deps, call, register, putEvent, now };
}
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

describe('outlook review fixes', () => {
  test('moving an event updates its placeholder; once the user deleted it, a move does not bring it back', async () => {
    const d = db(); const f = fakeGraph();
    await reconcileBusy(d, f.g, wantedBusy(state({ events: [ev('a', '2026-12-07T10:00', '2026-12-07T11:00')] }), wh, ...window), '바쁨');
    await reconcileBusy(d, f.g, wantedBusy(state({ events: [ev('a', '2026-12-07T13:00', '2026-12-07T14:00')] }), wh, ...window), '바쁨');
    expect(f.calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(f.calls.some((c) => c.startsWith('update g1'))).toBe(true);
    f.events.clear(); // the user deleted it in Outlook
    await reconcileBusy(d, f.g, wantedBusy(state({ events: [ev('a', '2026-12-07T15:00', '2026-12-07T16:00')] }), wh, ...window), '바쁨');
    await reconcileBusy(d, f.g, wantedBusy(state({ events: [ev('a', '2026-12-07T16:00', '2026-12-07T17:00')] }), wh, ...window), '바쁨');
    expect(f.calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(f.events.size).toBe(0);
  });

  test('changing a weekly series time updates each placeholder instead of recreating it', async () => {
    const d = db(); const f = fakeGraph();
    const series = (s: string, e: string) => state({ events: [ev('w', s, e, { repeat: { freq: 'weekly', interval: 1 } })] });
    await reconcileBusy(d, f.g, wantedBusy(series('2026-12-07T10:00', '2026-12-07T11:00'), wh, ...window), '바쁨');
    const created = f.calls.filter((c) => c.startsWith('create')).length;
    await reconcileBusy(d, f.g, wantedBusy(series('2026-12-07T14:00', '2026-12-07T15:00'), wh, ...window), '바쁨');
    expect(f.calls.filter((c) => c.startsWith('create'))).toHaveLength(created);
    expect(f.calls.filter((c) => c.startsWith('delete'))).toHaveLength(0);
  });

  test('changing the busy wording updates existing placeholders', async () => {
    const d = db(); const f = fakeGraph();
    const w = wantedBusy(state({ events: [ev('a', '2026-12-07T10:00', '2026-12-07T11:00')] }), wh, ...window);
    await reconcileBusy(d, f.g, w, '바쁨');
    await reconcileBusy(d, f.g, w, '외근');
    expect([...f.events.values()][0]!.subject).toBe('외근');
  });

  test('placeholders that already ended are left in Outlook', async () => {
    const d = db(); const f = fakeGraph();
    await reconcileBusy(d, f.g, [{ key: 'event:old', start: Z('2026-12-01T10:00'), end: Z('2026-12-01T11:00') }], '바쁨');
    await reconcileBusy(d, f.g, [], '바쁨', Date.parse('2026-12-07T00:00:00Z'));
    expect(f.calls.filter((c) => c.startsWith('delete'))).toEqual([]);
  });

  test('overlapping reconciles (timer and routes) create each placeholder once', async () => {
    const ms = fakeMs(); const s = setup(ms);
    s.putEvent(ev('a', '2026-12-07T10:00', '2026-12-07T11:00'));
    const a = createOutlookSync(s.deps), b = createOutlookSync(s.deps);
    await Promise.all([a.reconcileNow(), b.reconcileNow(), a.reconcileNow()]);
    expect(ms.calls.filter((c) => c.startsWith('POST') && c.endsWith('/me/events'))).toHaveLength(1);
    expect(loadConn(s.d)!.status).toBe('ok');
  });

  test('ICS import skips the busy placeholders this app wrote', async () => {
    const ics = ['BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:x1', 'SUMMARY:바쁨', 'DTSTART;TZID=Korea Standard Time:20261207T100000', 'DTEND;TZID=Korea Standard Time:20261207T110000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:x2', 'SUMMARY:팀 회의', 'DTSTART;TZID=Korea Standard Time:20261207T100000', 'DTEND;TZID=Korea Standard Time:20261207T110000', 'END:VEVENT',
      'END:VCALENDAR'].join('\r\n');
    const ms = fakeMs({ ics }); const s = setup(ms);
    s.d.raw.prepare("insert into outlook_busy (source_key, graph_id, start, end, user_deleted) values ('event:a', 'g9', ?, ?, 0)").run(Z('2026-12-07T10:00'), Z('2026-12-07T11:00'));
    saveConn(s.d, { level: 3, status: 'ok', icsUrl: 'https://o.example/calendar.ics' });
    await createOutlookSync(s.deps).importNow();
    expect(s.hub.replica().state.external.map((e) => e.title)).toEqual(['팀 회의']);
  });

  test('ICS import also skips the placeholders the Windows app wrote into desktop Outlook (no server rows)', async () => {
    const ics = ['BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:x1', 'SUMMARY:바쁨', 'DTSTART;TZID=Korea Standard Time:20261207T100000', 'DTEND;TZID=Korea Standard Time:20261207T110000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:x3', 'SUMMARY:바쁨', 'DTSTART;TZID=Korea Standard Time:20261207T140000', 'DTEND;TZID=Korea Standard Time:20261207T150000', 'END:VEVENT',
      'END:VCALENDAR'].join('\r\n');
    const ms = fakeMs({ ics }); const s = setup(ms);
    s.putEvent(ev('a', '2026-12-07T10:00', '2026-12-07T11:00'));
    saveConn(s.d, { level: 3, status: 'ok', icsUrl: 'https://o.example/calendar.ics' });
    await createOutlookSync(s.deps).importNow();
    // 10–11 is our own placeholder; a company "바쁨" at 14–15 that matches nothing of ours stays.
    expect(s.hub.replica().state.external.map((e) => e.title)).toEqual(['바쁨']);
  });

  test('the Windows app sends company events read from desktop Outlook; ICS stays out while they are fresh', async () => {
    const ics = ['BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:ABC', 'SUMMARY:팀 회의', 'DTSTART;TZID=Korea Standard Time:20261207T100000', 'DTEND;TZID=Korea Standard Time:20261207T110000', 'END:VEVENT',
      'END:VCALENDAR'].join('\r\n');
    const ms = fakeMs({ ics }); const s = setup(ms); const token = await s.register();
    saveConn(s.d, { level: 3, status: 'ok', icsUrl: 'https://o.example/calendar.ics' });
    await createOutlookSync(s.deps).importNow();
    const icsRow = s.hub.replica().state.external[0]!;
    const events = [
      // Same meeting as the ICS one (UID = GlobalAppointmentID): keeps its row, gets the new title.
      { uid: 'ABC', title: '팀 회의 (변경)', start: Date.parse('2026-12-07T01:00:00Z'), end: Date.parse('2026-12-07T02:00:00Z'), allDay: false },
      { uid: 'TEAMS1', title: 'Teams 회의', start: Date.parse('2026-12-08T05:00:00Z'), end: Date.parse('2026-12-08T05:30:00Z'), allDay: false, location: 'Microsoft Teams' },
      { uid: 'HOL', title: '창립기념일', start: Date.parse('2026-12-09T15:00:00Z'), end: Date.parse('2026-12-10T15:00:00Z'), allDay: true },
    ];
    const res = await s.call('POST', '/api/outlook/desktop', { events }, token);
    expect(res.status).toBe(200);
    const ext = s.hub.replica().state.external;
    expect(ext.map((e) => e.title).sort()).toEqual(['Teams 회의', '창립기념일', '팀 회의 (변경)']);
    expect(ext.find((e) => e.title === '팀 회의 (변경)')!.id).toBe(icsRow.id);
    expect(ext.find((e) => e.title === 'Teams 회의')).toMatchObject({ start: '2026-12-08T14:00:00+09:00[Asia/Seoul]', end: '2026-12-08T14:30:00+09:00[Asia/Seoul]', location: 'Microsoft Teams' });
    expect(ext.find((e) => e.title === '창립기념일')).toMatchObject({ start: '2026-12-10T00:00:00+09:00[Asia/Seoul]', end: '2026-12-11T00:00:00+09:00[Asia/Seoul]', allDay: true });
    // The (older) published calendar does not overwrite fresher desktop data.
    await createOutlookSync(s.deps).importNow();
    expect(s.hub.replica().state.external).toHaveLength(3);
    expect((await (await s.call('GET', '/api/outlook', undefined, token)).json()).desktopImport).toBe(s.now);
  });

  test('while the Windows app reads desktop Outlook, ICS stays off past the 30 minutes, until it is switched off or goes silent for 3 days', async () => {
    const ics = ['BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:P1', 'SUMMARY:비공개 약속', 'DTSTART;TZID=Korea Standard Time:20261207T100000', 'DTEND;TZID=Korea Standard Time:20261207T110000', 'END:VEVENT',
      'END:VCALENDAR'].join('\r\n');
    const ms = fakeMs({ ics }); const s = setup(ms); const token = await s.register();
    let now = s.now; s.deps.now = () => now;
    saveConn(s.d, { level: 3, status: 'ok', icsUrl: 'https://o.example/calendar.ics' });
    const meeting = { uid: 'T1', title: 'Teams 회의', start: Date.parse('2026-12-08T05:00:00Z'), end: Date.parse('2026-12-08T05:30:00Z'), allDay: false };
    await s.call('POST', '/api/outlook/desktop', { events: [meeting] }, token);
    expect((await (await s.call('GET', '/api/outlook', undefined, token)).json()).desktopRead).toBe(true);
    const icsFetches = () => ms.calls.filter((c) => c.includes('calendar.ics')).length;
    const titles = () => s.hub.replica().state.external.map((e) => e.title);

    now += 2 * 3600_000; // PC asleep for the evening: the published calendar (with our placeholders as "비공개 약속") stays out
    expect(await createOutlookSync(s.deps).importNow()).toBe(0);
    expect(icsFetches()).toBe(0);
    expect(titles()).toEqual(['Teams 회의']);

    now += 3 * 24 * 3600_000; // silent for 3 days (app removed, PC gone): fall back to ICS rather than go stale
    await createOutlookSync(s.deps).importNow();
    expect(icsFetches()).toBe(1);

    // Switched off on the PC: ICS comes back at once.
    await s.call('POST', '/api/outlook/desktop', { events: [meeting] }, token);
    const before = icsFetches();
    expect((await s.call('POST', '/api/outlook/desktop/stop', {}, token)).status).toBe(200);
    expect(icsFetches()).toBe(before + 1);
    expect((await (await s.call('GET', '/api/outlook', undefined, token)).json()).desktopRead).toBe(false);
  });

  test('desktop events are refused when the server itself reads Outlook through Graph, and bad input is rejected', async () => {
    const ms = fakeMs(); const s = setup(ms); const token = await s.register();
    expect((await (await s.call('POST', '/api/outlook/desktop', { events: [] }, token)).json())).toEqual({ skipped: true });
    saveConn(s.d, { level: 3, status: 'ok', icsUrl: 'https://o.example/calendar.ics' });
    expect((await s.call('POST', '/api/outlook/desktop', { events: [{ uid: 1 }] }, token)).status).toBe(400);
    expect((await s.call('POST', '/api/outlook/desktop', { events: 'x' }, token)).status).toBe(400);
  });

  test('switching to ICS or disconnecting removes our placeholders from Outlook while the account still works', async () => {
    const ms = fakeMs({ ics: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' }); const s = setup(ms); const token = await s.register();
    s.putEvent(ev('a', '2026-12-07T10:00', '2026-12-07T11:00'));
    await createOutlookSync(s.deps).reconcileNow();
    expect(ms.live.size).toBe(1);
    await s.call('POST', '/api/outlook/ics', { url: 'https://o.example/calendar.ics' }, token);
    expect(ms.live.size).toBe(0);
  });

  test('saving work hours mirrors right away', async () => {
    const ms = fakeMs(); const s = setup(ms); const token = await s.register();
    s.putEvent(ev('a', '2026-12-07T19:00', '2026-12-07T20:00')); // evening: not busy with default hours
    await s.call('PUT', '/api/outlook/settings', { workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '21:00' } }, token);
    await tick();
    expect(ms.calls.filter((c) => c.startsWith('POST') && c.endsWith('/me/events'))).toHaveLength(1);
  });

  test('a temporary token-endpoint failure is an error, not a reauth', async () => {
    const ms = fakeMs({ tokenStatus: 503 });
    const s = setup(ms, { access: 'a', refresh: 'r', expiresAt: 0, scope: 'Calendars.ReadWrite' });
    await createOutlookSync(s.deps).importNow();
    expect(loadConn(s.d)!.status).toBe('error');
  });

  test('a token sealed under another ADMIN_SECRET asks to reconnect', async () => {
    const ms = fakeMs(); const s = setup(ms);
    saveConn(s.d, { level: 1, status: 'ok', sealed: sealToken('another-secret-0123456789', { access: 'a', refresh: 'r', expiresAt: Date.parse('2027-01-01'), scope: 'x' }) });
    await createOutlookSync(s.deps).importNow();
    expect(loadConn(s.d)!.status).toBe('reauth');
  });
});
