import { describe, expect, test } from 'vitest';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { openToken, sealToken } from '../src/outlook/crypto';
import { importExternal } from '../src/outlook/importer';
import { outlookRoutes, createOutlookSync, type OutlookDeps } from '../src/outlook/routes';

const SECRET = 'admin-secret-0123456789';
const cfg = { clientId: 'client-1', tenant: 'organizations', redirectUri: 'https://todo.example/api/outlook/callback' };

/** A fake Microsoft: token endpoint + Graph calendarView, recording every request. */
function fakeMs(opts: { scope?: string; events?: unknown[]; refreshFails?: boolean } = {}) {
  const calls: { url: string; method: string; body: string }[] = [];
  let events = opts.events ?? [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); const body = String(init?.body ?? '');
    calls.push({ url, method: init?.method ?? 'GET', body });
    if (url.includes('/oauth2/v2.0/token')) {
      if (body.includes('grant_type=refresh_token') && opts.refreshFails) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
      return Response.json({ access_token: 'at-' + calls.length, refresh_token: 'rt', expires_in: 3600, scope: opts.scope ?? 'Calendars.ReadWrite offline_access' });
    }
    if (url.includes('/me/calendarView')) return Response.json({ value: events });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls, setEvents: (e: unknown[]) => { events = e; } };
}

function setup(ms = fakeMs()) {
  let now = Date.parse('2026-12-07T00:00:00Z');
  const db = openDb(':memory:');
  const hub = createHub(db);
  const deps: OutlookDeps = { db, hub, adminSecret: SECRET, cfg, fetchImpl: ms.fetchImpl, now: () => now, zone: 'Asia/Seoul' };
  const app = createApp({ db, hub, adminSecret: SECRET, now: () => now, extend: (a) => outlookRoutes(deps)(a) });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const register = async () => ((await (await call('POST', '/api/devices', { name: 'pc', secret: SECRET })).json()) as { token: string }).token;
  return { db, hub, deps, app, call, register, ms, advance: (m: number) => { now += m; } };
}
const graphEvent = (id: string, subject: string, start: string, end: string, extra: object = {}) =>
  ({ id, subject, start: { dateTime: start, timeZone: 'UTC' }, end: { dateTime: end, timeZone: 'UTC' }, isAllDay: false, isCancelled: false, location: { displayName: '' }, ...extra });

async function connect(s: ReturnType<typeof setup>, access: 'write' | 'read' = 'write') {
  const token = await s.register();
  const { url } = (await (await s.call('POST', '/api/outlook/connect', { access }, token)).json()) as { url: string };
  const state = new URL(url).searchParams.get('state')!;
  const res = await s.app.request(`/api/outlook/callback?code=abc&state=${state}`);
  return { token, url, res };
}

describe('outlook import', () => {
  test('seal/open round-trips and rejects a tampered blob', () => {
    const sealed = sealToken(SECRET, { a: 1 });
    expect(openToken(SECRET, sealed)).toEqual({ a: 1 });
    const bad = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => openToken(SECRET, bad)).toThrow();
    expect(() => openToken('another-secret-0123456', sealed)).toThrow();
  });

  test('connect returns a Microsoft authorize URL with PKCE and the requested scopes', async () => {
    const s = setup(); const token = await s.register();
    const w = new URL(((await (await s.call('POST', '/api/outlook/connect', { access: 'write' }, token)).json()) as { url: string }).url);
    expect(w.origin + w.pathname).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
    expect(w.searchParams.get('client_id')).toBe('client-1');
    expect(w.searchParams.get('code_challenge_method')).toBe('S256');
    expect(w.searchParams.get('scope')).toContain('Calendars.ReadWrite');
    expect(w.searchParams.get('scope')).toContain('offline_access');
    const r = new URL(((await (await s.call('POST', '/api/outlook/connect', { access: 'read' }, token)).json()) as { url: string }).url);
    expect(r.searchParams.get('scope')).toContain('Calendars.Read');
    expect(r.searchParams.get('scope')).not.toContain('ReadWrite');
  });

  test('callback stores sealed tokens and sets level 1 when ReadWrite was granted', async () => {
    const s = setup();
    const { token, res } = await connect(s);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('연결');
    const raw = s.db.kvGet('outlook.conn')!;
    expect(raw).not.toMatch(/"refresh"|at-\d/); // tokens are sealed, never stored in the clear
    const st = (await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { level: number; status: string };
    expect(st).toMatchObject({ level: 1, status: 'ok' });
  });

  test('callback sets level 2 when only Read was granted, and rejects an unknown state', async () => {
    const s = setup(fakeMs({ scope: 'Calendars.Read offline_access' }));
    const { token } = await connect(s, 'read');
    expect(((await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { level: number }).level).toBe(2);
    expect((await s.app.request('/api/outlook/callback?code=abc&state=forged')).status).toBe(400);
  });

  test('import maps Graph events into external ops and removes vanished ones', async () => {
    const ms = fakeMs({ events: [graphEvent('g1', '주간회의', '2026-12-07T00:00:00.0000000', '2026-12-07T01:00:00.0000000'),
      graphEvent('g2', '창립기념일', '2026-12-08T00:00:00.0000000', '2026-12-09T00:00:00.0000000', { isAllDay: true })] });
    const s = setup(ms); await connect(s);
    const sync = createOutlookSync(s.deps);
    await sync.importNow();
    const ext = s.hub.replica().state.external;
    expect(ext.find((e) => e.title === '주간회의')).toMatchObject({ start: '2026-12-07T09:00:00+09:00[Asia/Seoul]', end: '2026-12-07T10:00:00+09:00[Asia/Seoul]', allDay: false });
    expect(ext.find((e) => e.title === '창립기념일')).toMatchObject({ start: '2026-12-08T00:00:00+09:00[Asia/Seoul]', allDay: true });
    ms.setEvents([graphEvent('g1', '주간회의(변경)', '2026-12-07T01:00:00.0000000', '2026-12-07T02:00:00.0000000')]);
    await sync.importNow();
    const after = s.hub.replica().state.external;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ title: '주간회의(변경)', start: '2026-12-07T10:00:00+09:00[Asia/Seoul]' });
    const req = ms.calls.find((c) => c.url.includes('calendarView'))!;
    expect(new URL(req.url).searchParams.get('startDateTime')).toBe('2026-11-30T00:00:00.000Z'); // 7 days back
  });

  test('an event that comes back after vanishing is shown again', async () => {
    const ev = graphEvent('g1', '다시 온 회의', '2026-12-07T00:00:00.0000000', '2026-12-07T01:00:00.0000000');
    const ms = fakeMs({ events: [ev] }); const s = setup(ms); await connect(s);
    const sync = createOutlookSync(s.deps);
    await sync.importNow(); ms.setEvents([]); await sync.importNow(); ms.setEvents([ev]); await sync.importNow();
    expect(s.hub.replica().state.external.map((e) => e.title)).toEqual(['다시 온 회의']);
  });

  test('import skips events this app wrote as busy', async () => {
    const ms = fakeMs({ events: [graphEvent('mine', '바쁨', '2026-12-07T00:00:00.0000000', '2026-12-07T01:00:00.0000000')] });
    const s = setup(ms); await connect(s);
    s.db.raw.prepare("insert into outlook_busy (source_key, graph_id, start, end, user_deleted) values ('event:x', 'mine', '', '', 0)").run();
    await createOutlookSync(s.deps).importNow();
    expect(s.hub.replica().state.external).toHaveLength(0);
  });

  test('refresh failure marks status reauth and stops importing', async () => {
    const ms = fakeMs({ refreshFails: true, events: [graphEvent('g1', 'x', '2026-12-07T00:00:00.0000000', '2026-12-07T01:00:00.0000000')] });
    const s = setup(ms); const { token } = await connect(s);
    s.advance(2 * 3600_000); // access token expired → refresh → invalid_grant
    const sync = createOutlookSync(s.deps);
    await sync.importNow();
    expect(((await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { status: string }).status).toBe('reauth');
    const before = ms.calls.length;
    await sync.importNow();
    expect(ms.calls.length).toBe(before); // no more requests until reconnected
  });

  test('ICS connection imports from the published calendar', async () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:u1', 'SUMMARY:ICS 회의', 'DTSTART;TZID=Korea Standard Time:20261207T140000', 'DTEND;TZID=Korea Standard Time:20261207T150000', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const fetchImpl = (async (u: string | URL | Request) => (String(u).includes('calendar.ics') ? new Response(ics) : new Response('', { status: 404 }))) as typeof fetch;
    const s = setup({ ...fakeMs(), fetchImpl }); const token = await s.register();
    expect((await s.call('POST', '/api/outlook/ics', { url: 'https://outlook.office365.com/owa/calendar/x/calendar.ics' }, token)).status).toBe(200);
    await createOutlookSync(s.deps).importNow();
    expect(s.hub.replica().state.external[0]).toMatchObject({ title: 'ICS 회의', start: '2026-12-07T14:00:00+09:00[Asia/Seoul]' });
    expect(((await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { level: number }).level).toBe(3);
  });

  test('settings round-trip and disconnect clears the connection', async () => {
    const s = setup(); const { token } = await connect(s);
    await s.call('PUT', '/api/outlook/settings', { workHours: { days: [1, 2, 3, 4], start: '08:30', end: '17:30' }, busySubject: '회의 중' }, token);
    const st = (await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { settings: { workHours: { start: string }; busySubject: string } };
    expect(st.settings).toMatchObject({ workHours: { start: '08:30' }, busySubject: '회의 중' });
    await s.call('DELETE', '/api/outlook', undefined, token);
    expect(((await (await s.call('GET', '/api/outlook', undefined, token)).json()) as { level: number | null }).level).toBeNull();
  });

  test('each source replaces only its own external rows', () => {
    const { hub } = setup();
    const ev = (t: string) => ({ title: t, start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false });
    importExternal(hub, [{ ...ev('회의'), sourceId: 'g1' }], 1, 'o:');
    importExternal(hub, [{ ...ev('저녁 약속'), sourceId: 'k1' }], 2, 'k:');
    importExternal(hub, [], 3, 'o:');
    expect(hub.replica().state.external.map((e) => e.title)).toEqual(['저녁 약속']);
    expect(hub.replica().state.external[0]!.id.startsWith('k:')).toBe(true);
  });

  test('outlook disconnect keeps kakao events', async () => {
    const s = setup(); const { token } = await connect(s);
    const ev = { title: '저녁 약속', start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false };
    importExternal(s.hub, [{ ...ev, sourceId: 'g1' }], 1, 'o:');
    importExternal(s.hub, [{ ...ev, title: '카톡 일정', sourceId: 'k1' }], 2, 'k:');
    await s.call('DELETE', '/api/outlook', undefined, token);
    expect(s.hub.replica().state.external.map((e) => e.title)).toEqual(['카톡 일정']);
  });
});
