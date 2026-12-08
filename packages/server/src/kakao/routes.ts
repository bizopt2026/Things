import { randomBytes } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import type { Hono } from 'hono';
import type { Db } from '../db';
import type { Hub } from '../hub';
import type { Env } from '../app';
import { openToken, sealToken } from '../outlook/crypto';
import { importExternal } from '../outlook/importer';
import { parseIcs } from '../outlook/ics';
import { IMPORT_AHEAD_DAYS, IMPORT_BACK_DAYS } from '../outlook/routes';
import { exchangeKakaoCode, fromKakao, kakaoAuthorizeUrl, kakaoClient, KakaoAuthError, KakaoTokenError, refreshKakaoTokens, type KakaoClient, type KakaoConfig, type KakaoEvent, type KakaoTokens } from './api';

export interface KakaoDeps { db: Db; hub: Hub; adminSecret: string; cfg?: KakaoConfig; fetchImpl: typeof fetch; now: () => number; zone: string }
/** `sealed`: OAuth tokens (API connection); `ics`: the sealed private iCal address. One or the other. */
export interface KakaoConn { sealed?: string; ics?: string; status: 'ok' | 'reauth' | 'error'; lastImport?: number; lastError?: string }
const PENDING_TTL = 10 * 60_000;
/** Kakao refuses an events query spanning more than 31 days. */
const MAX_CHUNK_DAYS = 30;

/** One Kakao job at a time per database (separate from Outlook's queue). */
const queues = new WeakMap<Db, Promise<unknown>>();
function serial<T>(db: Db, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(db) ?? Promise.resolve()).catch(() => {}).then(job);
  queues.set(db, run);
  return run;
}
const loadConn = (db: Db): KakaoConn | null => JSON.parse(db.kvGet('kakao.conn') ?? 'null');
const saveConn = (db: Db, c: KakaoConn | null) => db.kvSet('kakao.conn', JSON.stringify(c));

/** The import window [today−7d, today+60d) at local midnights in `zone`, as UTC instants in chunks of ≤31 days. */
export function importWindows(today: Temporal.PlainDate, zone: string): [fromUtc: string, toUtc: string][] {
  const end = today.add({ days: IMPORT_AHEAD_DAYS });
  const at = (d: Temporal.PlainDate) => d.toZonedDateTime({ timeZone: zone }).toInstant().toString();
  const out: [string, string][] = [];
  for (let d = today.subtract({ days: IMPORT_BACK_DAYS }); Temporal.PlainDate.compare(d, end) < 0;) {
    const next = d.add({ days: MAX_CHUNK_DAYS });
    const to = Temporal.PlainDate.compare(next, end) < 0 ? next : end;
    out.push([at(d), at(to)]);
    d = to;
  }
  return out;
}

/** Kakao access for the stored connection: refreshes tokens as needed; on refusal marks the connection "reauth". */
function connectedKakao(d: KakaoDeps): KakaoClient | null {
  const conn = loadConn(d.db);
  if (!conn?.sealed || conn.status === 'reauth' || !d.cfg) return null;
  const getToken = async () => {
    const c = loadConn(d.db)!;
    let t: KakaoTokens;
    try { t = openToken(d.adminSecret, c.sealed ?? '') as KakaoTokens; }
    catch { // sealed under a different ADMIN_SECRET: only a new sign-in helps
      saveConn(d.db, { ...c, status: 'reauth', lastError: '서버 비밀번호가 바뀌어 다시 연결해야 합니다' });
      throw new KakaoAuthError('sealed token unreadable');
    }
    if (t.expiresAt - 60_000 <= d.now()) {
      try { t = await refreshKakaoTokens(d.cfg!, t, d.fetchImpl, d.now()); }
      catch (e) { if (e instanceof KakaoAuthError) saveConn(d.db, { ...c, status: 'reauth', lastError: e.message }); throw e; }
      saveConn(d.db, { ...loadConn(d.db)!, sealed: sealToken(d.adminSecret, t) });
    }
    return t.access;
  };
  return kakaoClient(getToken, d.fetchImpl);
}

type Row = Parameters<typeof importExternal>[1][number];
/**
 * Kakao can hand over one event twice (e.g. a shared calendar and your own copy, with different ids): show it once.
 * Same title, start, end and all-day = same event; the smallest source id wins, so the kept row stays the same.
 */
export function onlyOnce(events: Row[]): Row[] {
  const seen = new Set<string>();
  return [...events].sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0)).filter((e) => {
    const k = `${e.title}|${e.start}|${e.end}|${e.allDay}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** Events of the Talk Calendar's iCal address for the import window, keyed by UID (+ occurrence). */
async function icsEvents(d: KakaoDeps, url: string) {
  const res = await d.fetchImpl(url.replace(/^webcal:/i, 'https:'));
  if (!res.ok) throw new Error(`ics ${res.status}`);
  const today = Temporal.Instant.fromEpochMilliseconds(d.now()).toZonedDateTimeISO(d.zone).toPlainDate();
  const from = today.subtract({ days: IMPORT_BACK_DAYS }).toString(), to = today.add({ days: IMPORT_AHEAD_DAYS }).toString();
  return parseIcs(await res.text(), from, to, d.zone).map(({ id, ...e }) => ({ ...e, sourceId: id }));
}

export function createKakaoSync(d: KakaoDeps) {
  return {
    /** Pull Talk Calendar events for [−7d, +60d] into `external` (k: rows); returns the number of ops written. */
    importNow: (): Promise<number> => serial(d.db, importJob),
  };
  async function importJob(): Promise<number> {
    const conn = loadConn(d.db);
    if (!conn || conn.status === 'reauth') return 0;
    if (conn.ics) return importIcs(conn.ics);
    const k = connectedKakao(d); if (!k) return 0;
    try {
      const today = Temporal.Instant.fromEpochMilliseconds(d.now()).toZonedDateTimeISO(d.zone).toPlainDate();
      // Fetch everything first: a partial result must never replace the stored events.
      const subscribed = await k.subscribedCalendarIds();
      const byId = new Map<string, KakaoEvent>();
      for (const [from, to] of importWindows(today, d.zone)) {
        for (const e of await k.listEvents(from, to, d.zone)) byId.set(kakaoSourceId(e), e); // an occurrence on a chunk boundary comes twice
      }
      const events = [...byId.entries()]
        .filter(([, e]) => !(e.calendar_id && subscribed.has(e.calendar_id)))
        .map(([sourceId, e]) => ({ ...fromKakao(e, d.zone), sourceId }));
      const n = importExternal(d.hub, onlyOnce(events), d.now(), 'k:');
      const c = loadConn(d.db); if (c) saveConn(d.db, { ...c, status: 'ok', lastImport: d.now(), lastError: undefined });
      return n;
    } catch (e) {
      console.error('kakao import', String(e), (e as Error)?.stack ?? '');
      const c = loadConn(d.db);
      if (c && c.status !== 'reauth') saveConn(d.db, { ...c, status: e instanceof KakaoAuthError ? 'reauth' : 'error', lastError: String((e as Error).message) });
      return 0;
    }
  }
  async function importIcs(sealed: string): Promise<number> {
    try {
      const n = importExternal(d.hub, onlyOnce(await icsEvents(d, openToken(d.adminSecret, sealed) as string)), d.now(), 'k:');
      const c = loadConn(d.db); if (c) saveConn(d.db, { ...c, status: 'ok', lastImport: d.now(), lastError: undefined });
      return n;
    } catch (e) {
      console.error('kakao ics import', String(e));
      const c = loadConn(d.db); if (c) saveConn(d.db, { ...c, status: 'error', lastError: String((e as Error).message) });
      return 0;
    }
  }
}

/**
 * One key per occurrence: occurrences of a repeating event can share an id, and some events come without one,
 * so the start time is part of the key, and calendar + title stand in for a missing id.
 */
export const kakaoSourceId = (e: KakaoEvent) => `${e.id ?? `${e.calendar_id ?? ''}|${e.title ?? ''}`}|${e.time.start_at}`;

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ESC[ch]!);
const TOKEN_HINTS: Record<string, string> = {
  KOE010: '클라이언트 시크릿이 맞지 않습니다. Kakao Developers의 클라이언트 시크릿 코드와 Worker의 KAKAO_CLIENT_SECRET이 같은지 확인하세요.',
  KOE006: 'Redirect URI가 등록되어 있지 않습니다. Kakao Developers의 카카오 로그인 → Redirect URI를 확인하세요.',
  KOE303: 'Redirect URI가 로그인할 때와 다릅니다. Kakao Developers의 Redirect URI와 서버 주소를 확인하세요.',
  KOE320: '로그인 코드가 만료됐거나 이미 쓰였습니다. 설정에서 다시 연결하세요.',
  KOE101: '앱 키(KAKAO_CLIENT_ID)가 올바르지 않습니다. REST API 키인지 확인하세요.',
};
/** The callback's failure text: Kakao's code and description, with a hint for the common ones. */
function tokenFailure(e: unknown): string {
  if (!(e instanceof KakaoTokenError)) return '토큰을 받지 못했습니다. 잠시 뒤 다시 시도하세요.';
  const hint = (e.code && TOKEN_HINTS[e.code]) ?? '토큰을 받지 못했습니다.';
  const detail = [e.code, e.error, e.description].filter(Boolean).join(' · ');
  return `${esc(hint)}<br><small>카카오 응답: ${esc(detail)}</small>`;
}
const page = (title: string, msg: string, close = true) => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<body style="font:16px system-ui;margin:20vh auto;max-width:420px;text-align:center;color:#1c1c1e"><h1 style="font-size:20px">${title}</h1><p>${msg}</p>
${close ? '<script>setTimeout(()=>{try{window.close()}catch(e){}},1500)</script>' : ''}</body></html>`;

export function kakaoRoutes(d: KakaoDeps, onChange: () => void = () => {}) {
  const sync = createKakaoSync(d);
  return (app: Hono<Env>) => {
    app.get('/api/kakao', (c) => {
      const conn = loadConn(d.db);
      return c.json({ configured: !!d.cfg, connected: !!conn, source: conn ? (conn.ics ? 'ics' : 'api') : null, status: conn?.status ?? null, lastImport: conn?.lastImport ?? null, lastError: conn?.lastError ?? null });
    });
    app.post('/api/kakao/connect', (c) => {
      if (!d.cfg) return c.json({ error: 'kakao not configured' }, 400);
      const state = randomBytes(16).toString('hex');
      d.db.kvSet('kakao.pending', JSON.stringify({ state, at: d.now() }));
      return c.json({ url: kakaoAuthorizeUrl(d.cfg, state) });
    });
    app.get('/api/kakao/callback', async (c) => {
      const pending = JSON.parse(d.db.kvGet('kakao.pending') ?? 'null') as { state: string; at: number } | null;
      const { code, state, error } = c.req.query();
      if (error) return c.html(page('연결하지 못했습니다', '카카오 연결을 취소했거나 캘린더 접근을 허용하지 않았습니다. 설정에서 다시 시도하세요.'), 400);
      if (!pending || !code || state !== pending.state || d.now() - pending.at > PENDING_TTL || !d.cfg) return c.html(page('연결하지 못했습니다', '요청이 만료됐습니다. 설정에서 다시 시도하세요.'), 400);
      d.db.kvSet('kakao.pending', 'null');
      try {
        const t = await exchangeKakaoCode(d.cfg, code, d.fetchImpl, d.now());
        saveConn(d.db, { sealed: sealToken(d.adminSecret, t), status: 'ok' });
      } catch (e) {
        console.error('kakao token', String(e));
        return c.html(page('연결하지 못했습니다', tokenFailure(e), false), 400); // stay open so the reason can be read
      }
      void sync.importNow().then(onChange).catch(() => {});
      return c.html(page('카카오에 연결했습니다', '이 창을 닫고 앱으로 돌아가세요.'));
    });
    // The Talk Calendar's private iCal address: titled events, no Kakao app needed. Saved only if it works.
    app.post('/api/kakao/ics', async (c) => {
      const url = ((await c.req.json().catch(() => ({}))) as { url?: string }).url?.trim();
      if (!url || !/^(https|webcal):\/\//i.test(url)) return c.json({ error: 'iCal 주소(https:// 또는 webcal://)를 넣어 주세요' }, 400);
      const ok = await serial(d.db, async () => {
        try {
          const events = await icsEvents(d, url);
          saveConn(d.db, { ics: sealToken(d.adminSecret, url), status: 'ok', lastImport: d.now() });
          d.db.kvSet('kakao.pending', 'null');
          importExternal(d.hub, onlyOnce(events), d.now(), 'k:');
          return true;
        } catch (e) { console.error('kakao ics', String(e)); return false; }
      });
      onChange();
      return ok ? c.json({ ok: true }) : c.json({ error: '이 주소에서 일정을 가져오지 못했습니다. 카카오톡에서 복사한 iCal 주소인지 확인하세요.' }, 400);
    });
    app.post('/api/kakao/refresh', async (c) => { const n = await sync.importNow(); onChange(); return c.json({ imported: n }); });
    app.delete('/api/kakao', async (c) => {
      // Queued behind any running import, so it cannot write k: rows back after we clear them.
      await serial(d.db, async () => { saveConn(d.db, null); d.db.kvSet('kakao.pending', 'null'); importExternal(d.hub, [], d.now(), 'k:'); });
      onChange();
      return c.json({ ok: true });
    });
  };
}
