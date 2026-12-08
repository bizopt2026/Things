import { Temporal } from '@js-temporal/polyfill';
import type { ExternalEvent } from '@todo/core';

export interface KakaoConfig { clientId: string; redirectUri: string; clientSecret?: string }
export interface KakaoTokens { access: string; refresh: string; expiresAt: number; refreshExpiresAt?: number }
/** A refused token request, with Kakao's own error code (KOE…) and description when it gave them. */
export class KakaoTokenError extends Error {
  constructor(readonly error: string, readonly code?: string, readonly description?: string) { super([code, error, description].filter(Boolean).join(' ')); }
}
/** The grant itself was refused: the user has to connect again. */
export class KakaoAuthError extends KakaoTokenError {}

const AUTH = 'https://kauth.kakao.com/oauth';
const API_HOST = 'kapi.kakao.com';
const API = `https://${API_HOST}/v2/api/calendar`;
const MAX_PAGES = 50;

export function kakaoAuthorizeUrl(cfg: KakaoConfig, state: string): string {
  const u = new URL(`${AUTH}/authorize`);
  u.search = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: 'talk_calendar', state }).toString();
  return u.toString();
}

async function token(cfg: KakaoConfig, form: Record<string, string>, prev: KakaoTokens | undefined, f: typeof fetch, now: number): Promise<KakaoTokens> {
  const body = new URLSearchParams({ client_id: cfg.clientId, ...(cfg.clientSecret ? { client_secret: cfg.clientSecret } : {}), ...form });
  const res = await f(`${AUTH}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: body.toString() });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; error?: string; error_code?: string; error_description?: string };
  // Only a refusal of the grant needs the user to sign in again; outages and throttling are retried later.
  if ((res.status === 400 || res.status === 401) && /invalid_grant|invalid_client|unauthorized_client/.test(j.error ?? '')) throw new KakaoAuthError(j.error!, j.error_code, j.error_description);
  if (!res.ok || !j.access_token) throw new KakaoTokenError(j.error ?? `token ${res.status}`, j.error_code, j.error_description);
  // On refresh Kakao omits refresh_token(+expiry) until the old one nears expiry: keep the previous values.
  const refreshExpiresAt = j.refresh_token_expires_in != null ? now + j.refresh_token_expires_in * 1000 : prev?.refreshExpiresAt;
  return { access: j.access_token, refresh: j.refresh_token ?? prev?.refresh ?? '', expiresAt: now + (j.expires_in ?? 3600) * 1000, ...(refreshExpiresAt != null ? { refreshExpiresAt } : {}) };
}
export const exchangeKakaoCode = (cfg: KakaoConfig, code: string, f: typeof fetch, now: number) =>
  token(cfg, { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri }, undefined, f, now);
export const refreshKakaoTokens = (cfg: KakaoConfig, t: KakaoTokens, f: typeof fetch, now: number) =>
  token(cfg, { grant_type: 'refresh_token', refresh_token: t.refresh }, t, f, now);

export interface KakaoEvent {
  id?: string; title?: string; calendar_id?: string;
  time: { start_at: string; end_at: string; time_zone?: string; all_day?: boolean; lunar?: boolean };
}
export interface KakaoClient {
  listEvents(fromUtc: string, toUtc: string, zone: string): Promise<KakaoEvent[]>;
  subscribedCalendarIds(): Promise<Set<string>>;
}

export function kakaoClient(getToken: () => Promise<string>, f: typeof fetch): KakaoClient {
  const get = async (url: string) => {
    const res = await f(url, { method: 'GET', headers: { authorization: `Bearer ${await getToken()}` } });
    if (res.status === 401) throw new KakaoAuthError('unauthorized');
    if (!res.ok) throw new Error(`kakao GET ${res.status}`);
    return res.json();
  };
  return {
    async listEvents(from, to, zone) {
      const out: KakaoEvent[] = [];
      let url: string | undefined = `${API}/events?${new URLSearchParams({ from, to, time_zone: zone, limit: '1000' })}`;
      for (let i = 0; url; i++) {
        // A partial list would make the importer delete the missing events: fail instead of truncating.
        if (i === MAX_PAGES) throw new Error(`kakao events: more than ${MAX_PAGES} pages`);
        const j = (await get(url)) as { events?: KakaoEvent[]; has_next?: boolean; after_url?: string };
        if (!i && (j.events ?? []).some((e) => !e.id)) console.log('kakao events page fields', JSON.stringify(Object.keys(j)));
        out.push(...(j.events ?? []));
        url = j.has_next ? j.after_url : undefined;
        if (url && new URL(url).origin !== `https://${API_HOST}`) throw new Error('kakao events: unexpected after_url host'); // never send the token elsewhere
      }
      return out;
    },
    async subscribedCalendarIds() {
      const j = (await get(`${API}/calendars?filter=SUBSCRIBE`)) as { subscribe_calendars?: { id: string }[] };
      return new Set((j.subscribe_calendars ?? []).map((c) => c.id));
    },
  };
}

const isZone = (z: string) => { try { Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(z); return true; } catch { return false; } };

/** Kakao event → ExternalEvent in `zone`; all-day events become midnight dates, like `fromGraph`. */
export function fromKakao(e: KakaoEvent, zone: string): Omit<ExternalEvent, 'id'> {
  const allDay = !!e.time.all_day;
  // All-day dates: Kakao's docs show UTC midnight ("2022-10-27T00:00:00Z" → next day's 00:00Z, end exclusive); accept
  // midnight in the event's own time_zone too. An end on/before the start (inclusive form) still lasts a day.
  const own = e.time.time_zone && isZone(e.time.time_zone) ? e.time.time_zone : zone;
  const t = (s: string) => Temporal.Instant.from(s).toZonedDateTimeISO(zone);
  const date = (s: string) => {
    const utc = Temporal.Instant.from(s).toZonedDateTimeISO('UTC');
    return (utc.hour === 0 && utc.minute === 0 && utc.second === 0 ? utc : utc.withTimeZone(own)).toPlainDate();
  };
  let start = t(e.time.start_at), end = t(e.time.end_at);
  if (allDay) {
    const s = date(e.time.start_at);
    let en = date(e.time.end_at);
    if (Temporal.PlainDate.compare(en, s) <= 0) en = s.add({ days: 1 });
    start = s.toZonedDateTime({ timeZone: zone }); end = en.toZonedDateTime({ timeZone: zone });
  }
  return { title: e.title?.trim() || '(제목 없음)', start: start.toString(), end: end.toString(), allDay };
}
