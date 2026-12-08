import { describe, expect, test } from 'vitest';
import eventsFx from './fixtures/kakao-events.json';
import calsFx from './fixtures/kakao-calendars.json';
import {
  kakaoAuthorizeUrl, exchangeKakaoCode, refreshKakaoTokens, kakaoClient, fromKakao, KakaoAuthError, type KakaoEvent,
} from '../src/kakao/api';

const cfg = { clientId: 'cid', redirectUri: 'https://todo.example/api/kakao/callback' };
const ev = (id: string) => (eventsFx.events as KakaoEvent[]).find((e) => e.id === id)!;
type Call = { url: string; method: string; body: string; headers: Record<string, string> };
function fake(handler: (url: string, n: number) => Response) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET', body: String(init?.body ?? ''), headers: (init?.headers ?? {}) as Record<string, string> });
    return handler(String(input), calls.length);
  }) as typeof fetch;
  return { f, calls };
}

describe('kakao oauth', () => {
  test('authorize url carries talk_calendar scope and state', () => {
    const u = new URL(kakaoAuthorizeUrl(cfg, 'st1'));
    expect(u.host).toBe('kauth.kakao.com');
    expect(u.searchParams.get('scope')).toBe('talk_calendar');
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('state')).toBe('st1');
    expect(u.searchParams.get('client_id')).toBe('cid');
    expect(u.searchParams.get('redirect_uri')).toBe(cfg.redirectUri);
  });
  test('exchange sends client_secret only when configured', async () => {
    const ok = () => Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 100, refresh_token_expires_in: 1000 });
    const a = fake(ok);
    const t = await exchangeKakaoCode(cfg, 'code1', a.f, 1000);
    const p = new URLSearchParams(a.calls[0]!.body);
    expect(p.get('grant_type')).toBe('authorization_code');
    expect(p.get('code')).toBe('code1');
    expect(p.get('redirect_uri')).toBe(cfg.redirectUri);
    expect(p.has('client_secret')).toBe(false);
    expect(t).toEqual({ access: 'a', refresh: 'r', expiresAt: 1000 + 100_000, refreshExpiresAt: 1000 + 1_000_000 });
    const b = fake(ok);
    await exchangeKakaoCode({ ...cfg, clientSecret: 'sec' }, 'c', b.f, 0);
    expect(new URLSearchParams(b.calls[0]!.body).get('client_secret')).toBe('sec');
  });
  test('refresh keeps the old refresh token when the response omits it', async () => {
    const a = fake(() => Response.json({ access_token: 'a2', expires_in: 43199 }));
    const t = await refreshKakaoTokens(cfg, { access: 'a', refresh: 'old', expiresAt: 0, refreshExpiresAt: 555 }, a.f, 10);
    expect(t.refresh).toBe('old');
    expect(t.expiresAt).toBe(10 + 43199_000);
    expect(t.refreshExpiresAt).toBe(555);
    expect(new URLSearchParams(a.calls[0]!.body).get('refresh_token')).toBe('old');
  });
  test('invalid_grant on refresh throws KakaoAuthError; 500 is a plain Error', async () => {
    const t = { access: 'a', refresh: 'r', expiresAt: 0 };
    const bad = fake(() => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    await expect(refreshKakaoTokens(cfg, t, bad.f, 0)).rejects.toBeInstanceOf(KakaoAuthError);
    const down = fake(() => new Response('oops', { status: 500 }));
    const err = await refreshKakaoTokens(cfg, t, down.f, 0).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(KakaoAuthError);
  });
});

describe('kakao client', () => {
  test('listEvents follows after_url until has_next is false', async () => {
    const after = 'https://kapi.kakao.com/v2/api/calendar/events?next_page_token=T';
    const a = fake((_u, n) => Response.json(n === 1 ? { events: [ev('e1')], has_next: true, after_url: after } : { events: [ev('e5')], has_next: false }));
    const c = kakaoClient(async () => 'tok', a.f);
    const out = await c.listEvents('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z', 'Asia/Seoul');
    expect(out.map((e) => e.id)).toEqual(['e1', 'e5']);
    const u = new URL(a.calls[0]!.url);
    expect(u.searchParams.get('from')).toBe('2026-12-01T00:00:00Z');
    expect(u.searchParams.get('time_zone')).toBe('Asia/Seoul');
    expect(u.searchParams.get('limit')).toBe('1000');
    expect(a.calls[1]!.url).toBe(after);
    expect(a.calls[0]!.headers.authorization).toBe('Bearer tok');
  });
  test('subscribedCalendarIds reads subscribe_calendars', async () => {
    const a = fake(() => Response.json(calsFx));
    const ids = await kakaoClient(async () => 't', a.f).subscribedCalendarIds();
    expect([...ids]).toEqual(['sub-1']);
    expect(a.calls[0]!.url).toContain('filter=SUBSCRIBE');
  });
  test('listEvents refuses to return a truncated list when the page cap is hit', async () => {
    const after = 'https://kapi.kakao.com/v2/api/calendar/events?next_page_token=T';
    const a = fake(() => Response.json({ events: [ev('e1')], has_next: true, after_url: after }));
    const err = await kakaoClient(async () => 't', a.f).listEvents('a', 'b', 'Asia/Seoul').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(KakaoAuthError);
    expect(a.calls).toHaveLength(50);
  });
  test('listEvents only follows after_url on kapi.kakao.com', async () => {
    const a = fake(() => Response.json({ events: [ev('e1')], has_next: true, after_url: 'https://evil.example/v2/api/calendar/events?x=1' }));
    const err = await kakaoClient(async () => 't', a.f).listEvents('a', 'b', 'Asia/Seoul').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(KakaoAuthError);
    expect(a.calls).toHaveLength(1);
  });
  test('listEvents rejects an http:// after_url on kapi.kakao.com', async () => {
    const a = fake(() => Response.json({ events: [ev('e1')], has_next: true, after_url: 'http://kapi.kakao.com/v2/api/calendar/events?x=1' }));
    const err = await kakaoClient(async () => 't', a.f).listEvents('a', 'b', 'Asia/Seoul').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(a.calls).toHaveLength(1);
  });
  test('api 401 throws KakaoAuthError', async () => {
    const a = fake(() => new Response('{}', { status: 401 }));
    await expect(kakaoClient(async () => 't', a.f).listEvents('a', 'b', 'Asia/Seoul')).rejects.toBeInstanceOf(KakaoAuthError);
  });
});

describe('fromKakao', () => {
  test('timed event converts to the zone', () => {
    const r = fromKakao(ev('e1'), 'Asia/Seoul');
    expect(r.start).toBe('2026-12-08T10:00:00+09:00[Asia/Seoul]');
    expect(r.end).toBe('2026-12-08T11:00:00+09:00[Asia/Seoul]');
    expect(r.allDay).toBe(false);
    expect(r.title).toBe('팀 회의');
  });
  test('all-day event stays on its date', () => {
    const r = fromKakao(ev('e2'), 'Asia/Seoul');
    expect(r.allDay).toBe(true);
    expect(r.start.slice(0, 10)).toBe('2026-12-10');
    expect(r.end.slice(0, 10)).toBe('2026-12-11');
    expect(r.start).toBe('2026-12-10T00:00:00+09:00[Asia/Seoul]');
  });
  test('an unknown event time_zone falls back to the app zone', () => {
    const e = ev('e2');
    const r = fromKakao({ ...e, time: { ...e.time, time_zone: 'Not/AZone' } }, 'Asia/Seoul');
    expect(r.start).toBe('2026-12-10T00:00:00+09:00[Asia/Seoul]');
    expect(r.end).toBe('2026-12-11T00:00:00+09:00[Asia/Seoul]');
  });
  test('missing title becomes 카카오 일정 (Kakao sends only the time to apps without Talk Calendar permission)', () => {
    expect(fromKakao(ev('e6'), 'Asia/Seoul').title).toBe('카카오 일정');
    expect(fromKakao({ time: ev('e1').time } as KakaoEvent, 'Asia/Seoul').title).toBe('카카오 일정');
  });
  const allDay = (start_at: string, end_at: string): KakaoEvent => ({ id: 'a', title: '종일', time: { start_at, end_at, time_zone: 'Asia/Seoul', all_day: true } });
  test('all-day event in the documented UTC-midnight form keeps its dates', () => {
    const r = fromKakao(allDay('2022-10-27T00:00:00Z', '2022-10-28T00:00:00Z'), 'Asia/Seoul');
    expect(r.start).toBe('2022-10-27T00:00:00+09:00[Asia/Seoul]');
    expect(r.end).toBe('2022-10-28T00:00:00+09:00[Asia/Seoul]');
  });
  test('UTC-midnight all-day dates hold in a zone west of UTC too', () => {
    const r = fromKakao({ ...allDay('2022-10-27T00:00:00Z', '2022-10-28T00:00:00Z'), time: { start_at: '2022-10-27T00:00:00Z', end_at: '2022-10-28T00:00:00Z', time_zone: 'America/New_York', all_day: true } }, 'America/New_York');
    expect(r.start.slice(0, 10)).toBe('2022-10-27');
    expect(r.end.slice(0, 10)).toBe('2022-10-28');
  });
  test('an all-day end on the start date (inclusive) still lasts one day', () => {
    const r = fromKakao(allDay('2022-10-27T00:00:00Z', '2022-10-27T00:00:00Z'), 'Asia/Seoul');
    expect(r.start.slice(0, 10)).toBe('2022-10-27');
    expect(r.end.slice(0, 10)).toBe('2022-10-28');
  });
});
