import { afterEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { importExternal } from '../src/outlook/importer';
import { compactLog } from '../src/compact';
import { createKakaoSync, kakaoRoutes, type KakaoDeps } from '../src/kakao/routes';

const SECRET = 'admin-secret-0123456789';
const ICS_URL = 'https://talk-calendar.example/ical/secret.ics';
const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:kk-1', 'SUMMARY:치과 예약', 'DTSTART:20261209T020000Z', 'DTEND:20261209T030000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:kk-2', 'SUMMARY:가족 여행', 'DTSTART;VALUE=DATE:20261212', 'DTEND;VALUE=DATE:20261214', 'END:VEVENT',
  'END:VCALENDAR'].join('\r\n');

/** A fake Talk Calendar iCal host, recording every request. */
function fakeKakao(opts: { ics?: () => Response } = {}) {
  const calls: { url: string }[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push({ url });
    if (url.startsWith(ICS_URL) && opts.ics) return opts.ics();
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function setup(kk = fakeKakao()) {
  let now = Date.parse('2026-12-08T00:00:00Z');
  const db = openDb(':memory:');
  const hub = createHub(db);
  const deps: KakaoDeps = { db, hub, adminSecret: SECRET, fetchImpl: kk.fetchImpl, now: () => now, zone: 'Asia/Seoul' };
  const app = createApp({ db, hub, adminSecret: SECRET, now: () => now, extend: (a) => kakaoRoutes(deps)(a) });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const register = async () => ((await (await call('POST', '/api/devices', { name: 'pc', secret: SECRET })).json()) as { token: string }).token;
  const kakaoRows = () => hub.replica().state.external.filter((e) => e.id.startsWith('k:'));
  return { db, hub, deps, app, call, register, kk, kakaoRows, advance: (m: number) => { now += m; } };
}
type S = ReturnType<typeof setup>;

const refresh = async (s: S, token: string) => ((await (await s.call('POST', '/api/kakao/refresh', undefined, token)).json()) as { imported: number }).imported;
const status = async (s: S, token: string) => (await (await s.call('GET', '/api/kakao', undefined, token)).json()) as { connected: boolean; status: string | null; lastImport: number | null; lastError: string | null };
const useIcs = (s: S, token: string, url = ICS_URL) => s.call('POST', '/api/kakao/ics', { url }, token);

describe('kakao import', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const silenceErrors = () => vi.spyOn(console, 'error').mockImplementation(() => {}); // the job logs failures for the operator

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

  test('disconnect removes only kakao events', async () => {
    const s = setup(fakeKakao({ ics: () => new Response(ICS) })); const token = await s.register();
    importExternal(s.hub, [{ title: '회사 회의', start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false, sourceId: 'g1' }], 1, 'o:');
    await useIcs(s, token);
    expect(s.kakaoRows().length).toBeGreaterThan(0);
    expect(await (await s.call('DELETE', '/api/kakao', undefined, token)).json()).toEqual({ ok: true });
    const ext = s.hub.replica().state.external;
    expect(ext.map((e) => e.title)).toEqual(['회사 회의']);
    expect(s.db.kvGet('kakao.conn')).toBe('null');
    expect(await status(s, token)).toMatchObject({ connected: false, status: null });
  });

  test('the routes need a device token, and the Kakao-account sign-in routes are gone', async () => {
    const s = setup(); const token = await s.register();
    expect((await s.call('GET', '/api/kakao')).status).toBe(401);
    expect((await s.call('POST', '/api/kakao/connect', undefined, token)).status).toBe(404);
    expect((await s.app.request('/api/kakao/callback?code=a&state=b')).status).toBe(404);
  });

  test('an old Kakao-account connection asks for the iCal address and keeps its events', async () => {
    const s = setup(); const token = await s.register();
    importExternal(s.hub, [{ title: '카카오 일정', start: '2026-12-09T10:00:00+09:00[Asia/Seoul]', end: '2026-12-09T11:00:00+09:00[Asia/Seoul]', allDay: false, sourceId: 'old' }], 1, 'k:');
    s.db.kvSet('kakao.conn', JSON.stringify({ sealed: 'old-oauth-tokens', status: 'ok', lastImport: 1 }));
    expect(await refresh(s, token)).toBe(0);
    expect(s.kk.calls).toHaveLength(0);
    expect(s.kakaoRows()).toHaveLength(1);
    const st = await status(s, token);
    expect(st).toMatchObject({ connected: true, status: 'reauth' });
    expect(st.lastError).toContain('iCal 주소');
  });

  describe('iCal address', () => {
    test('imports titled events from the Talk Calendar iCal address, without a Kakao app', async () => {
      const s = setup(fakeKakao({ ics: () => new Response(ICS) })); const token = await s.register();
      const res = await useIcs(s, token, ICS_URL.replace('https:', 'webcal:'));
      expect(res.status).toBe(200);
      const rows = s.kakaoRows().sort((a, b) => a.start.localeCompare(b.start));
      expect(rows.map((r) => r.title)).toEqual(['치과 예약', '가족 여행']);
      expect(rows[0]!.start).toBe('2026-12-09T11:00:00+09:00[Asia/Seoul]');
      expect(rows[1]).toMatchObject({ allDay: true });
      expect(rows[1]!.start.slice(0, 10)).toBe('2026-12-12');
      expect(rows[1]!.end.slice(0, 10)).toBe('2026-12-14');
      expect(await status(s, token)).toMatchObject({ connected: true, status: 'ok' });
      expect(s.kk.calls.some((c) => c.url.startsWith(ICS_URL))).toBe(true); // webcal: fetched over https
      expect(s.db.kvGet('kakao.conn')).not.toContain('secret.ics'); // the private link is stored sealed
    });

    test('the same event twice (two calendars, different UIDs) shows once, and stays one row', async () => {
      const twice = ICS.replace('END:VCALENDAR', ['BEGIN:VEVENT', 'UID:kk-2-shared', 'SUMMARY:가족 여행', 'DTSTART;VALUE=DATE:20261212', 'DTEND;VALUE=DATE:20261214', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
      const s = setup(fakeKakao({ ics: () => new Response(twice) })); const token = await s.register();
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
      silenceErrors();
      const s = setup(fakeKakao({ ics: () => new Response('gone', { status: 404 }) })); const token = await s.register();
      const res = await useIcs(s, token);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain('가져오지 못했습니다');
      expect(s.db.kvGet('kakao.conn') ?? 'null').toBe('null');
    });

    test('a later failed fetch keeps the events already imported', async () => {
      silenceErrors();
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
