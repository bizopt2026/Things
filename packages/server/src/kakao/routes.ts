import { Temporal } from '@js-temporal/polyfill';
import type { Hono } from 'hono';
import type { Db } from '../db';
import type { Hub } from '../hub';
import type { Env } from '../app';
import { openToken, sealToken } from '../outlook/crypto';
import { importExternal } from '../outlook/importer';
import { parseIcs } from '../outlook/ics';
import { IMPORT_AHEAD_DAYS, IMPORT_BACK_DAYS } from '../outlook/routes';

export interface KakaoDeps { db: Db; hub: Hub; adminSecret: string; fetchImpl: typeof fetch; now: () => number; zone: string }
/**
 * `ics`: the sealed private iCal address of the Talk Calendar. A connection stored before the Kakao-account
 * sign-in was removed has no `ics`: it imports nothing and asks for the iCal address.
 */
export interface KakaoConn { ics?: string; status: 'ok' | 'reauth' | 'error'; lastImport?: number; lastError?: string }
const LEGACY_ERROR = '카카오 계정 연결은 더 이상 쓰지 않습니다. iCal 주소로 다시 연결하세요.';

/** One Kakao job at a time per database (separate from Outlook's queue). */
const queues = new WeakMap<Db, Promise<unknown>>();
function serial<T>(db: Db, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(db) ?? Promise.resolve()).catch(() => {}).then(job);
  queues.set(db, run);
  return run;
}
const loadConn = (db: Db): KakaoConn | null => JSON.parse(db.kvGet('kakao.conn') ?? 'null');
const saveConn = (db: Db, c: KakaoConn | null) => db.kvSet('kakao.conn', JSON.stringify(c));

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
    if (!conn?.ics) return 0;
    return importIcs(conn.ics);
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

export function kakaoRoutes(d: KakaoDeps, onChange: () => void = () => {}) {
  const sync = createKakaoSync(d);
  return (app: Hono<Env>) => {
    app.get('/api/kakao', (c) => {
      const conn = loadConn(d.db);
      const legacy = !!conn && !conn.ics;
      return c.json({
        connected: !!conn, status: legacy ? 'reauth' : conn?.status ?? null,
        lastImport: conn?.lastImport ?? null, lastError: legacy ? LEGACY_ERROR : conn?.lastError ?? null,
      });
    });
    // The Talk Calendar's private iCal address: titled events, no Kakao app needed. Saved only if it works.
    app.post('/api/kakao/ics', async (c) => {
      const url = ((await c.req.json().catch(() => ({}))) as { url?: string }).url?.trim();
      if (!url || !/^(https|webcal):\/\//i.test(url)) return c.json({ error: 'iCal 주소(https:// 또는 webcal://)를 넣어 주세요' }, 400);
      const ok = await serial(d.db, async () => {
        try {
          const events = await icsEvents(d, url);
          saveConn(d.db, { ics: sealToken(d.adminSecret, url), status: 'ok', lastImport: d.now() });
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
      await serial(d.db, async () => { saveConn(d.db, null); importExternal(d.hub, [], d.now(), 'k:'); });
      onChange();
      return c.json({ ok: true });
    });
  };
}
