import { afterEach, describe, expect, test, vi } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import eventsFx from './fixtures/kakao-events.json';
import calsFx from './fixtures/kakao-calendars.json';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { importExternal } from '../src/outlook/importer';
import { compactLog } from '../src/compact';
import { createKakaoSync, importWindows, kakaoRoutes, type KakaoDeps } from '../src/kakao/routes';
import type { KakaoEvent } from '../src/kakao/api';

const SECRET = 'admin-secret-0123456789';
const cfg = { clientId: 'kakao-cid', redirectUri: 'https://todo.example/api/kakao/callback' };
const ICS_URL = 'https://talk-calendar.example/ical/secret.ics';
const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:kk-1', 'SUMMARY:치과 예약', 'DTSTART:20261209T020000Z', 'DTEND:20261209T030000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:kk-2', 'SUMMARY:가족 여행', 'DTSTART;VALUE=DATE:20261212', 'DTEND;VALUE=DATE:20261214', 'END:VEVENT',
  'END:VCALENDAR'].join('\r\n');
const fx = (id: string) => (eventsFx.events as KakaoEvent[]).find((e) => e.id === id)!;

/**
 * A fake Kakao: kauth token endpoint + kapi events/calendars, recording every request.
 * Every events request returns the full list, as if each event spanned every chunk boundary.
 */
function fakeKakao(opts: { events?: KakaoEvent[]; failChunk?: number; tokenError?: Record<string, string>; ics?: () => Response } = {}) {
  const calls: { url: string; method: string; body: string }[] = [];
  let events = opts.events ?? (eventsFx.events as KakaoEvent[]);
  let refreshFails = false, failChunk = opts.failChunk, chunk = 0;
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); const body = String(init?.body ?? '');
    calls.push({ url, method: init?.method ?? 'GET', body });
    if (url.startsWith('https://kauth.kakao.com/oauth/token')) {
      if (opts.tokenError && body.includes('grant_type=authorization_code')) return new Response(JSON.stringify(opts.tokenError), { status: 401 });
      if (body.includes('grant_type=refresh_token') && refreshFails) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
      return Response.json({ access_token: 'kat-' + calls.length, refresh_token: 'krt-secret', expires_in: 3600, refresh_token_expires_in: 86400 * 60 });
    }
    if (url.startsWith('https://kapi.kakao.com/v2/api/calendar/events')) {
      chunk++;
      if (failChunk === chunk) return new Response('oops', { status: 500 });
      return Response.json({ events, has_next: false });
    }
    if (url.startsWith('https://kapi.kakao.com/v2/api/calendar/calendars')) return Response.json(calsFx);
    if (url.startsWith(ICS_URL) && opts.ics) return opts.ics();
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return {
    fetchImpl, calls,
    setEvents: (e: KakaoEvent[]) => { events = e; },
    failRefresh: () => { refreshFails = true; },
    failNextRun: (n: number) => { chunk = 0; failChunk = n; },
  };
}

function setup(kk = fakeKakao(), withCfg = true) {
  let now = Date.parse('2026-12-08T00:00:00Z');
  const db = openDb(':memory:');
  const hub = createHub(db);
  const deps: KakaoDeps = { db, hub, adminSecret: SECRET, cfg: withCfg ? cfg : undefined, fetchImpl: kk.fetchImpl, now: () => now, zone: 'Asia/Seoul' };
  const app = createApp({ db, hub, adminSecret: SECRET, now: () => now, extend: (a) => kakaoRoutes(deps)(a) });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const register = async () => ((await (await call('POST', '/api/devices', { name: 'pc', secret: SECRET })).json()) as { token: string }).token;
  const kakaoRows = () => hub.replica().state.external.filter((e) => e.id.startsWith('k:'));
  return { db, hub, deps, app, call, register, kk, kakaoRows, advance: (m: number) => { now += m; } };
}
type S = ReturnType<typeof setup>;

async function connect(s: S) {
  const token = await s.register();
  const { url } = (await (await s.call('POST', '/api/kakao/connect', undefined, token)).json()) as { url: string };
  const state = new URL(url).searchParams.get('state')!;
  const res = await s.app.request(`/api/kakao/callback?code=abc&state=${state}`);
  return { token, url, state, res };
}
/** Queue a refresh behind any import the callback started, and return its count. */
const refresh = async (s: S, token: string) => ((await (await s.call('POST', '/api/kakao/refresh', undefined, token)).json()) as { imported: number }).imported;
const status = async (s: S, token: string) => (await (await s.call('GET', '/api/kakao', undefined, token)).json()) as { configured: boolean; connected: boolean; status: string | null; lastImport: number | null; lastError: string | null };

describe('kakao import', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const silenceErrors = () => vi.spyOn(console, 'error').mockImplementation(() => {}); // the job logs failures for the operator

  test('splits the window into ≤30-day chunks', () => {
    const w = importWindows(Temporal.PlainDate.from('2026-12-08'), 'Asia/Seoul');
    const kst = (s: string) => Temporal.PlainDateTime.from(s).toZonedDateTime('Asia/Seoul').toInstant().toString();
    expect(w[0]![0]).toBe(kst('2026-12-01T00:00'));
    expect(w.at(-1)![1]).toBe(kst('2027-02-06T00:00'));
    for (let i = 1; i < w.length; i++) expect(w[i]![0]).toBe(w[i - 1]![1]); // no gaps, no overlaps
    for (const [from, to] of w) {
      const ms = Temporal.Instant.from(to).epochMilliseconds - Temporal.Instant.from(from).epochMilliseconds;
      expect(ms).toBeGreaterThan(0);
      expect(ms).toBeLessThanOrEqual(30 * 86400_000);
    }
  });

  test('connect returns a Kakao authorize URL', async () => {
    const s = setup(); const token = await s.register();
    const u = new URL(((await (await s.call('POST', '/api/kakao/connect', undefined, token)).json()) as { url: string }).url);
    expect(u.host).toBe('kauth.kakao.com');
    expect(u.searchParams.get('scope')).toBe('talk_calendar');
    expect(u.searchParams.get('state')).toMatch(/^[0-9a-f]{32}$/);
  });

  test('connect → callback stores sealed tokens and imports', async () => {
    const s = setup();
    const { token, res } = await connect(s);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('카카오에 연결했습니다');
    expect(html).toContain('이 창을 닫고 앱으로 돌아가세요.');
    await refresh(s, token);
    const raw = s.db.kvGet('kakao.conn')!;
    expect(JSON.parse(raw).sealed).toBeTruthy();
    expect(raw).not.toMatch(/kat-\d|krt-secret/); // tokens are sealed, never stored in the clear
    expect(s.kakaoRows().length).toBeGreaterThan(0);
    const st = await status(s, token);
    expect(st).toMatchObject({ configured: true, connected: true, status: 'ok', lastError: null });
    expect(st.lastImport).toBe(Date.parse('2026-12-08T00:00:00Z'));
    // The events request covers ≤30 days, in the app's zone, with the bearer token.
    const evCall = s.kk.calls.find((c) => c.url.includes('/calendar/events'))!;
    expect(new URL(evCall.url).searchParams.get('time_zone')).toBe('Asia/Seoul');
  });

  test('every chunk is fetched and duplicate occurrences are written once', async () => {
    const s = setup(fakeKakao({ events: [fx('e1'), fx('e2')] }));
    const { token } = await connect(s);
    await refresh(s, token); // drain the callback's import
    expect(s.kk.calls.filter((c) => c.url.includes('/calendar/events')).length).toBe(2 * importWindows(Temporal.PlainDate.from('2026-12-08'), 'Asia/Seoul').length);
    expect(s.kakaoRows()).toHaveLength(2);
    s.kk.setEvents([fx('e1'), fx('e2'), fx('e4')]);
    expect(await refresh(s, token)).toBe(1); // one new row, not one per chunk
  });

  test('callback rejects a wrong or expired state', async () => {
    const s = setup(); const token = await s.register();
    const { url } = (await (await s.call('POST', '/api/kakao/connect', undefined, token)).json()) as { url: string };
    const state = new URL(url).searchParams.get('state')!;
    const wrong = await s.app.request('/api/kakao/callback?code=abc&state=nope');
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain('연결하지 못했습니다');
    s.advance(10 * 60_000 + 1);
    expect((await s.app.request(`/api/kakao/callback?code=abc&state=${state}`)).status).toBe(400);
    expect(s.db.kvGet('kakao.conn') ?? 'null').toBe('null');
    expect(s.kk.calls.some((c) => c.url.includes('/oauth/token'))).toBe(false);
  });

  test('callback with an error (user declined) shows a 400 page', async () => {
    const s = setup(); const token = await s.register();
    await s.call('POST', '/api/kakao/connect', undefined, token);
    const res = await s.app.request('/api/kakao/callback?error=access_denied&state=x');
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('연결하지 못했습니다');
  });

  test('a refused code exchange shows Kakao\'s error code and a hint, and logs it', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = setup(fakeKakao({ tokenError: { error: 'invalid_client', error_description: 'Bad client <credentials>', error_code: 'KOE010' } }));
    const { res } = await connect(s);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('KOE010');
    expect(html).toContain('클라이언트 시크릿');
    expect(html).toContain('Bad client &lt;credentials&gt;');
    expect(err).toHaveBeenCalledWith('kakao token', expect.stringContaining('KOE010'));
    err.mockRestore();
  });

  test('events from subscribed calendars are skipped', async () => {
    const s = setup();
    const { token } = await connect(s);
    await refresh(s, token);
    const titles = s.kakaoRows().map((e) => e.title);
    expect(titles).toContain('팀 회의');
    expect(titles).not.toContain('구독 캘린더 일정');
    expect(titles).toHaveLength((eventsFx.events as KakaoEvent[]).length - 1);
  });

  test('recurring occurrences keep distinct rows', async () => {
    const base = fx('e1');
    const occ = (id: string, start: string, end: string): KakaoEvent => ({ ...base, id, title: '반복 회의', time: { ...base.time, start_at: start, end_at: end } });
    const s = setup(fakeKakao({ events: [occ('e1_20261208T010000Z', '2026-12-08T01:00:00Z', '2026-12-08T02:00:00Z'), occ('e1_20261215T010000Z', '2026-12-15T01:00:00Z', '2026-12-15T02:00:00Z')] }));
    const { token } = await connect(s);
    await refresh(s, token);
    const rows = s.kakaoRows();
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    expect(rows.map((r) => r.start).sort()).toEqual(['2026-12-08T10:00:00+09:00[Asia/Seoul]', '2026-12-15T10:00:00+09:00[Asia/Seoul]']);
  });

  test("re-import keeps the user's outlookBusy", () => {
    const s = setup();
    const ev = (start: string, end: string) => ({ title: '치과', start, end, allDay: false, sourceId: 'keep1|x' });
    importExternal(s.hub, [ev('2026-12-09T10:00:00+09:00[Asia/Seoul]', '2026-12-09T11:00:00+09:00[Asia/Seoul]')], 1, 'k:');
    const [row] = s.kakaoRows(); expect(row).toBeTruthy();
    s.hub.append('pc', [{ kind: 'put', collection: 'external', id: row!.id, fields: { outlookBusy: 'off' }, hlc: '000009000000000-00000-pc' }]);
    expect(s.kakaoRows()[0]!.outlookBusy).toBe('off');
    importExternal(s.hub, [ev('2026-12-09T13:00:00+09:00[Asia/Seoul]', '2026-12-09T14:00:00+09:00[Asia/Seoul]')], 2, 'k:');
    const rows = s.kakaoRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(row!.id);
    expect(rows[0]!.start).toBe('2026-12-09T13:00:00+09:00[Asia/Seoul]'); // the time really changed
    expect(rows[0]!.outlookBusy).toBe('off');
  });

  test("an event keeps its row id (and outlookBusy) after the old tombstone is compacted away", () => {
    const s = setup();
    const DAY = 86_400_000, T = Date.parse('2026-12-08T00:00:00Z');
    const ev = { title: '치과', start: '2026-12-09T10:00:00+09:00[Asia/Seoul]', end: '2026-12-09T11:00:00+09:00[Asia/Seoul]', allDay: false, sourceId: 'gone1|x' };
    importExternal(s.hub, [ev], T, 'k:');
    const base = s.kakaoRows()[0]!.id;
    importExternal(s.hub, [], T + 1, 'k:'); // vanished: `base` is tombstoned
    importExternal(s.hub, [ev], T + 2, 'k:'); // back: lives at `base~1`
    const [row] = s.kakaoRows(); expect(row!.id).toBe(`${base}~1`);
    s.hub.append('pc', [{ kind: 'put', collection: 'external', id: row!.id, fields: { outlookBusy: 'on' }, hlc: `${String(T + 3).padStart(15, '0')}-00000-pc` }]);
    compactLog(s.db, s.hub, T + 61 * DAY);
    expect(s.hub.replica().meta[`external:${base}`]).toBeUndefined(); // the old tombstone is forgotten
    importExternal(s.hub, [ev], T + 61 * DAY + 1, 'k:');
    const rows = s.kakaoRows();
    expect(rows.map((r) => r.id)).toEqual([`${base}~1`]);
    expect(rows[0]!.outlookBusy).toBe('on');
  });

  test('occurrences that share one id, and events without an id, all import', async () => {
    const base = fx('e1');
    const at = (start: string, extra: Partial<KakaoEvent> = {}): KakaoEvent => ({ ...base, ...extra, time: { ...base.time, start_at: start, end_at: start.replace('T01', 'T02') } });
    const noId = (start: string, title: string) => { const e = at(start, { title }) as Partial<KakaoEvent>; delete e.id; return e as KakaoEvent; };
    const s = setup(fakeKakao({ events: [at('2026-12-08T01:00:00Z', { id: 'same' }), at('2026-12-15T01:00:00Z', { id: 'same' }), noId('2026-12-09T01:00:00Z', '아이디 없음 1'), noId('2026-12-10T01:00:00Z', '아이디 없음 2')] }));
    const { token } = await connect(s);
    await refresh(s, token); // drain the callback's import
    expect(s.kakaoRows()).toHaveLength(4);
    expect(new Set(s.kakaoRows().map((r) => r.id)).size).toBe(4);
    expect((await status(s, token)).status).toBe('ok');
    expect(await refresh(s, token)).toBe(0); // stable ids: a second run changes nothing
    expect(s.kakaoRows()).toHaveLength(4);
  });

  test('expired refresh marks reauth and keeps existing events', async () => {
    silenceErrors();
    const s = setup();
    const { token } = await connect(s);
    await refresh(s, token);
    const before = s.kakaoRows().length;
    expect(before).toBeGreaterThan(0);
    s.kk.failRefresh();
    s.advance(2 * 3600_000); // access token expired → refresh → invalid_grant
    expect(await refresh(s, token)).toBe(0);
    expect(await status(s, token)).toMatchObject({ connected: true, status: 'reauth', lastError: 'invalid_grant' });
    expect(s.kakaoRows()).toHaveLength(before);
    // A reauth connection stops calling Kakao until the user signs in again.
    const n = s.kk.calls.length;
    await refresh(s, token);
    expect(s.kk.calls.length).toBe(n);
  });

  test('a sealed token from another ADMIN_SECRET marks reauth', async () => {
    silenceErrors();
    const s = setup();
    const { token } = await connect(s);
    await refresh(s, token);
    const sync = createKakaoSync({ ...s.deps, adminSecret: 'different-secret-0123456' });
    expect(await sync.importNow()).toBe(0);
    expect(await status(s, token)).toMatchObject({ status: 'reauth', lastError: '서버 비밀번호가 바뀌어 다시 연결해야 합니다' });
  });

  test('a failing chunk keeps existing events', async () => {
    silenceErrors();
    const s = setup();
    const { token } = await connect(s);
    await refresh(s, token);
    const before = s.kakaoRows().map((r) => r.id).sort();
    s.kk.setEvents([fx('e1')]); // a partial overwrite would delete the rest
    s.kk.failNextRun(2);
    expect(await refresh(s, token)).toBe(0);
    const st = await status(s, token);
    expect(st.status).toBe('error');
    expect(st.lastError).toContain('500');
    expect(s.kakaoRows().map((r) => r.id).sort()).toEqual(before);
  });

  test('disconnect removes only kakao events', async () => {
    const s = setup();
    importExternal(s.hub, [{ title: '회사 회의', start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false, sourceId: 'g1' }], 1, 'o:');
    const { token } = await connect(s);
    await refresh(s, token);
    expect(s.kakaoRows().length).toBeGreaterThan(0);
    expect(await (await s.call('DELETE', '/api/kakao', undefined, token)).json()).toEqual({ ok: true });
    const ext = s.hub.replica().state.external;
    expect(ext.map((e) => e.title)).toEqual(['회사 회의']);
    expect(ext[0]!.id.startsWith('o:')).toBe(true);
    expect(s.db.kvGet('kakao.conn')).toBe('null');
    expect(await status(s, token)).toMatchObject({ connected: false, status: null });
  });

  test('connect without KAKAO_CLIENT_ID returns 400', async () => {
    const s = setup(fakeKakao(), false); const token = await s.register();
    expect((await s.call('POST', '/api/kakao/connect', undefined, token)).status).toBe(400);
    expect(await status(s, token)).toMatchObject({ configured: false, connected: false });
    expect(await createKakaoSync(s.deps).importNow()).toBe(0);
  });

  test('the callback is public but the other routes need a device token', async () => {
    const s = setup();
    expect((await s.call('GET', '/api/kakao')).status).toBe(401);
    expect((await s.call('POST', '/api/kakao/connect')).status).toBe(401);
    expect((await s.app.request('/api/kakao/callback?code=a&state=b')).status).toBe(400);
  });

  describe('iCal address', () => {
    const useIcs = (s: S, token: string, url = ICS_URL) => s.call('POST', '/api/kakao/ics', { url }, token);

    test('imports titled events from the Talk Calendar iCal address, without a Kakao app', async () => {
      const s = setup(fakeKakao({ ics: () => new Response(ICS) }), false); const token = await s.register();
      const res = await useIcs(s, token, ICS_URL.replace('https:', 'webcal:'));
      expect(res.status).toBe(200);
      const rows = s.kakaoRows().sort((a, b) => a.start.localeCompare(b.start));
      expect(rows.map((r) => r.title)).toEqual(['치과 예약', '가족 여행']);
      expect(rows[0]!.start).toBe('2026-12-09T11:00:00+09:00[Asia/Seoul]');
      expect(rows[1]).toMatchObject({ allDay: true });
      expect(rows[1]!.start.slice(0, 10)).toBe('2026-12-12');
      expect(rows[1]!.end.slice(0, 10)).toBe('2026-12-14');
      expect(await status(s, token)).toMatchObject({ connected: true, source: 'ics', status: 'ok' });
      expect(s.kk.calls.some((c) => c.url.startsWith(ICS_URL))).toBe(true); // webcal: fetched over https
      expect(s.db.kvGet('kakao.conn')).not.toContain('secret.ics'); // the private link is stored sealed
    });

    test('the iCal address replaces the API connection and its untitled events', async () => {
      const s = setup(fakeKakao({ ics: () => new Response(ICS) }));
      const { token } = await connect(s);
      await refresh(s, token);
      expect(s.kakaoRows().length).toBeGreaterThan(2);
      await useIcs(s, token);
      expect(s.kakaoRows().map((r) => r.title).sort()).toEqual(['가족 여행', '치과 예약']);
      const before = s.kk.calls.filter((c) => c.url.includes('kapi.kakao.com')).length;
      await refresh(s, token);
      expect(s.kk.calls.filter((c) => c.url.includes('kapi.kakao.com')).length).toBe(before); // API no longer called
    });

    test('the same event twice (two calendars, different UIDs) shows once, and stays one row', async () => {
      const twice = ICS.replace('END:VCALENDAR', ['BEGIN:VEVENT', 'UID:kk-2-shared', 'SUMMARY:가족 여행', 'DTSTART;VALUE=DATE:20261212', 'DTEND;VALUE=DATE:20261214', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
      const s = setup(fakeKakao({ ics: () => new Response(twice) }), false); const token = await s.register();
      await useIcs(s, token);
      expect(s.kakaoRows().map((r) => r.title).sort()).toEqual(['가족 여행', '치과 예약']);
      const ids = s.kakaoRows().map((r) => r.id).sort();
      expect(await refresh(s, token)).toBe(0);
      expect(s.kakaoRows().map((r) => r.id).sort()).toEqual(ids);
    });

    test('a non-https address is refused', async () => {
      const s = setup(); const token = await s.register();
      const res = await useIcs(s, token, 'http://talk-calendar.example/x.ics');
      expect(res.status).toBe(400);
      expect(s.db.kvGet('kakao.conn') ?? 'null').toBe('null');
    });

    test('an address that fails keeps nothing connected and says so', async () => {
      const s = setup(fakeKakao({ ics: () => new Response('gone', { status: 404 }) })); const token = await s.register();
      const res = await useIcs(s, token);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain('가져오지 못했습니다');
      expect(s.db.kvGet('kakao.conn') ?? 'null').toBe('null');
    });

    test('a later failed fetch keeps the events already imported', async () => {
      let ok = true;
      const s = setup(fakeKakao({ ics: () => (ok ? new Response(ICS) : new Response('oops', { status: 500 })) })); const token = await s.register();
      await useIcs(s, token);
      ok = false;
      await refresh(s, token);
      expect(s.kakaoRows()).toHaveLength(2);
      expect(await status(s, token)).toMatchObject({ status: 'error' });
    });
  });
});
