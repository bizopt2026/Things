import { createHash, randomBytes } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import type { Hono } from 'hono';
import { DEFAULT_WORK_HOURS, BUSY_SUBJECT, type WorkHours } from '@todo/core';
import type { Db } from '../db';
import type { Hub } from '../hub';
import type { Env } from '../app';
import { openToken, sealToken } from './crypto';
import { authorizeUrl, exchangeCode, graphClient, GraphAuthError, GraphNotFound, levelOf, pkce, refreshTokens, type Access, type GraphClient, type OAuthConfig, type Tokens } from './graph';
import { parseIcs } from './ics';
import { fromGraph, importExternal } from './importer';
import { reconcileBusy, wantedBusy } from './busy';
import { toZoned } from '@todo/core';

export interface OutlookDeps { db: Db; hub: Hub; adminSecret: string; cfg?: OAuthConfig; fetchImpl: typeof fetch; now: () => number; zone: string }
export interface OutlookConn { level: 1 | 2 | 3; sealed?: string; icsUrl?: string; status: 'ok' | 'reauth' | 'error'; lastImport?: number; lastError?: string }
export interface OutlookSettings { workHours: Omit<WorkHours, 'zone'>; busySubject: string }
export const IMPORT_BACK_DAYS = 7, IMPORT_AHEAD_DAYS = 60;
const PENDING_TTL = 10 * 60_000;
/** Company events the Windows app read from desktop Outlook win over the (slower) published ICS for this long. */
export const DESKTOP_FRESH_MS = 30 * 60_000;
/**
 * While a Windows app has direct reading switched on, ICS stays off even when that PC sleeps: the published calendar
 * shows this app's private placeholders as "비공개 약속" and cannot be told apart. Past this silence (the app removed,
 * the PC gone) the server falls back to ICS rather than let company events go stale.
 */
export const DESKTOP_STALE_MS = 3 * 24 * 3600_000;
const desktopReadOn = (db: Db) => db.kvGet('outlook.desktopRead') === '1';
const DESKTOP_MAX_EVENTS = 5000;

/** One company event as the Windows app reads it from desktop Outlook (times in epoch ms). */
interface DesktopEvent { uid: string; title: string; start: number; end: number; allDay: boolean; location?: string }
function validDesktop(x: unknown): x is DesktopEvent {
  const e = x as DesktopEvent;
  return !!e && typeof e.uid === 'string' && e.uid.length > 0 && e.uid.length <= 2000 && typeof e.title === 'string' && e.title.length <= 1000
    && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end >= e.start && typeof e.allDay === 'boolean'
    && (e.location === undefined || (typeof e.location === 'string' && e.location.length <= 1000));
}
/** Desktop event → import row. Same source id as the ICS importer when the UID matches (GlobalAppointmentID). */
function fromDesktop(e: DesktopEvent, zone: string) {
  const at = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(zone);
  const day = (ms: number) => at(ms).toPlainDate().toZonedDateTime({ timeZone: zone });
  const start = e.allDay ? day(e.start) : at(e.start), end = e.allDay ? day(e.end) : at(e.end);
  const loc = e.location?.trim();
  return {
    sourceId: 'i:' + createHash('sha1').update(`${e.uid}|${start.epochMilliseconds}`).digest('hex').slice(0, 20),
    title: e.title.trim() || '(제목 없음)', start: start.toString(), end: end.toString(), allDay: e.allDay, ...(loc ? { location: loc } : {}),
  };
}

export function ensureOutlookTables(db: Db) {
  db.raw.exec('create table if not exists outlook_busy (source_key text primary key, graph_id text not null, start text not null, end text not null, user_deleted integer not null default 0)');
  const cols = (db.raw.prepare('pragma table_info(outlook_busy)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('subject')) db.raw.exec("alter table outlook_busy add column subject text not null default ''");
}

/** One Outlook job at a time per database: the 15-minute timer, the change debounce and the routes all share it. */
const queues = new WeakMap<Db, Promise<unknown>>();
function serial<T>(db: Db, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(db) ?? Promise.resolve()).catch(() => {}).then(job);
  queues.set(db, run);
  return run;
}
export const loadConn = (db: Db): OutlookConn | null => JSON.parse(db.kvGet('outlook.conn') ?? 'null');
export const saveConn = (db: Db, c: OutlookConn | null) => db.kvSet('outlook.conn', JSON.stringify(c));
export const loadSettings = (db: Db): OutlookSettings => ({ workHours: DEFAULT_WORK_HOURS, busySubject: BUSY_SUBJECT, ...JSON.parse(db.kvGet('outlook.settings') ?? '{}') });

/** Graph access for the stored connection: refreshes tokens as needed; on refusal marks the connection "reauth". */
export function connectedGraph(d: OutlookDeps): GraphClient | null {
  const conn = loadConn(d.db);
  if (!conn?.sealed || conn.level === 3 || conn.status === 'reauth' || !d.cfg) return null;
  const getToken = async () => {
    const c = loadConn(d.db)!;
    let t: Tokens;
    try { t = openToken(d.adminSecret, c.sealed!) as Tokens; }
    catch { // sealed under a different ADMIN_SECRET: only a new sign-in helps
      saveConn(d.db, { ...c, status: 'reauth', lastError: '서버 비밀번호가 바뀌어 다시 연결해야 합니다' });
      throw new GraphAuthError('sealed token unreadable');
    }
    if (t.expiresAt - 60_000 <= d.now()) {
      try { t = await refreshTokens(d.cfg!, t, d.fetchImpl, d.now()); }
      catch (e) { if (e instanceof GraphAuthError) saveConn(d.db, { ...c, status: 'reauth', lastError: e.message }); throw e; }
      saveConn(d.db, { ...loadConn(d.db)!, sealed: sealToken(d.adminSecret, t) });
    }
    return t.access;
  };
  return graphClient(getToken, d.fetchImpl);
}

export function createOutlookSync(d: OutlookDeps) {
  ensureOutlookTables(d.db);
  const sync = {
    /** Pull company events for [−7d, +60d] into `external`; returns the number of ops written. */
    importNow: (): Promise<number> => serial(d.db, importJob),
    /** Mirror busy time to Outlook (level 1 only); null when writing is not possible. */
    reconcileNow: () => serial(d.db, reconcileJob),
    /** Delete this app's placeholders from Outlook while the account still works (before switching or disconnecting). */
    removePlaceholders: () => serial(d.db, async () => {
      const g = connectedGraph(d); if (!g) return;
      for (const r of d.db.raw.prepare('select source_key, graph_id, user_deleted from outlook_busy').all() as { source_key: string; graph_id: string; user_deleted: number }[]) {
        try { if (!r.user_deleted) await g.deleteEvent(r.graph_id); } catch (e) { if (!(e instanceof GraphNotFound)) return; }
        d.db.raw.prepare('delete from outlook_busy where source_key = ?').run(r.source_key);
      }
    }),
  };
  async function importJob(): Promise<number> {
      const conn = loadConn(d.db);
      if (!conn || conn.status === 'reauth') return 0;
      const now = Temporal.Instant.fromEpochMilliseconds(d.now());
      try {
        let events;
        if (conn.level === 3) {
          // The Windows app reads desktop Outlook: fresher than the published calendar, and free of our placeholders.
          const hold = desktopReadOn(d.db) ? DESKTOP_STALE_MS : DESKTOP_FRESH_MS;
          if (d.now() - Number(d.db.kvGet('outlook.desktopImport') ?? 0) < hold) return 0;
          const res = await d.fetchImpl(conn.icsUrl!.replace(/^webcal:/, 'https:'));
          if (!res.ok) throw new Error(`ics ${res.status}`);
          const today = now.toZonedDateTimeISO(d.zone).toPlainDate();
          // A published calendar has no Graph ids: recognise our own placeholders by wording and exact times.
          const rows = d.db.raw.prepare('select start, end, subject from outlook_busy').all() as { start: string; end: string; subject: string }[];
          const subjects = new Set([loadSettings(d.db).busySubject, ...rows.map((r) => r.subject).filter(Boolean)]);
          const ms = (z: string) => { try { return toZoned(z).epochMilliseconds; } catch { return NaN; } };
          const ours = new Set(rows.map((r) => `${ms(r.start)}/${ms(r.end)}`));
          const from = today.subtract({ days: IMPORT_BACK_DAYS }).toString(), to = today.add({ days: IMPORT_AHEAD_DAYS }).toString();
          // The Windows app writes the same placeholders straight into desktop Outlook; they come back here too.
          const { workHours } = loadSettings(d.db);
          for (const w of wantedBusy(d.hub.replica().state, { ...workHours, zone: d.zone }, from, to)) ours.add(`${ms(w.start)}/${ms(w.end)}`);
          events = parseIcs(await res.text(), from, to, d.zone)
            .filter((e) => !(subjects.has(e.title) && ours.has(`${ms(e.start)}/${ms(e.end)}`)))
            .map(({ id, ...e }) => ({ ...e, sourceId: id }));
        } else {
          const g = connectedGraph(d); if (!g) return 0;
          const mine = new Set((d.db.raw.prepare('select graph_id from outlook_busy').all() as { graph_id: string }[]).map((r) => r.graph_id));
          const rows = await g.calendarView(now.subtract({ hours: 24 * IMPORT_BACK_DAYS }).toString({ fractionalSecondDigits: 3 }), now.add({ hours: 24 * IMPORT_AHEAD_DAYS }).toString({ fractionalSecondDigits: 3 }));
          events = rows.filter((r) => !r.isCancelled && !mine.has(r.id)).map((r) => ({ ...fromGraph(r, d.zone), sourceId: r.id }));
        }
        const n = importExternal(d.hub, events, d.now());
        const c = loadConn(d.db); if (c) saveConn(d.db, { ...c, status: 'ok', lastImport: d.now(), lastError: undefined });
        return n;
      } catch (e) {
        const c = loadConn(d.db);
        if (c && c.status !== 'reauth') saveConn(d.db, { ...c, status: e instanceof GraphAuthError ? 'reauth' : 'error', lastError: String((e as Error).message) });
        return 0;
      }
  }
  async function reconcileJob(): Promise<{ created: number; updated: number; deleted: number } | null> {
      const conn = loadConn(d.db);
      if (conn?.level !== 1 || conn.status !== 'ok') return null;
      const g = connectedGraph(d); if (!g) return null;
      const { workHours, busySubject } = loadSettings(d.db);
      const today = Temporal.Instant.fromEpochMilliseconds(d.now()).toZonedDateTimeISO(d.zone).toPlainDate();
      try {
        return await reconcileBusy(d.db, g, wantedBusy(d.hub.replica().state, { ...workHours, zone: d.zone }, today.toString(), today.add({ days: IMPORT_AHEAD_DAYS }).toString()), busySubject, d.now());
      } catch (e) {
        const c = loadConn(d.db);
        if (c && c.status !== 'reauth') saveConn(d.db, { ...c, status: e instanceof GraphAuthError ? 'reauth' : 'error', lastError: String((e as Error).message) });
        return null;
      }
  }
  return sync;
}

const page = (title: string, msg: string) => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<body style="font:16px system-ui;margin:20vh auto;max-width:420px;text-align:center;color:#1c1c1e"><h1 style="font-size:20px">${title}</h1><p>${msg}</p>
<script>setTimeout(()=>{try{window.close()}catch(e){}},1500)</script></body></html>`;

export function outlookRoutes(d: OutlookDeps, onChange: () => void = () => {}) {
  ensureOutlookTables(d.db);
  const sync = createOutlookSync(d);
  return (app: Hono<Env>) => {
    app.get('/api/outlook', (c) => {
      const conn = loadConn(d.db);
      return c.json({
        graphConfigured: !!d.cfg, level: conn?.level ?? null, status: conn?.status ?? null, lastImport: conn?.lastImport ?? null,
        lastError: conn?.lastError ?? null, canWrite: conn?.level === 1 && conn.status === 'ok', settings: loadSettings(d.db),
        desktopImport: Number(d.db.kvGet('outlook.desktopImport') ?? 0) || null, desktopRead: desktopReadOn(d.db),
      });
    });
    app.post('/api/outlook/connect', async (c) => {
      if (!d.cfg) return c.json({ error: 'graph not configured' }, 400);
      const body = (await c.req.json().catch(() => ({}))) as { access?: Access };
      const access: Access = body.access === 'read' ? 'read' : 'write';
      const state = randomBytes(16).toString('hex'); const { verifier, challenge } = pkce();
      d.db.kvSet('outlook.pending', JSON.stringify({ state, verifier, at: d.now() }));
      return c.json({ url: authorizeUrl(d.cfg, access, state, challenge) });
    });
    app.get('/api/outlook/callback', async (c) => {
      const pending = JSON.parse(d.db.kvGet('outlook.pending') ?? 'null') as { state: string; verifier: string; at: number } | null;
      const { code, state, error } = c.req.query();
      if (error) return c.html(page('연결하지 못했습니다', '회사에서 이 앱의 접근을 허용하지 않았을 수 있습니다. 설정에서 “읽기만 연결” 또는 ICS 주소를 써 보세요.'), 400);
      if (!pending || !code || state !== pending.state || d.now() - pending.at > PENDING_TTL || !d.cfg) return c.html(page('연결하지 못했습니다', '요청이 만료됐습니다. 설정에서 다시 시도하세요.'), 400);
      d.db.kvSet('outlook.pending', 'null');
      try {
        const t = await exchangeCode(d.cfg, code, pending.verifier, d.fetchImpl, d.now());
        saveConn(d.db, { level: levelOf(t.scope), sealed: sealToken(d.adminSecret, t), status: 'ok' });
      } catch { return c.html(page('연결하지 못했습니다', '토큰을 받지 못했습니다. 잠시 뒤 다시 시도하세요.'), 400); }
      void sync.importNow().then(onChange);
      return c.html(page('Outlook에 연결했습니다', '이 창을 닫고 앱으로 돌아가세요.'));
    });
    app.post('/api/outlook/ics', async (c) => {
      const { url } = (await c.req.json().catch(() => ({}))) as { url?: string };
      if (!url || !/^(https|webcal):\/\//i.test(url.trim())) return c.json({ error: 'ICS 주소(https://…ics)를 넣어 주세요' }, 400);
      await sync.removePlaceholders(); // a published calendar would show them back to us as company events
      saveConn(d.db, { level: 3, icsUrl: url.trim(), status: 'ok' });
      const n = await sync.importNow(); onChange();
      const conn = loadConn(d.db);
      return conn?.status === 'ok' ? c.json({ ok: true, imported: n }) : c.json({ error: '이 주소에서 일정을 가져오지 못했습니다' }, 400);
    });
    app.put('/api/outlook/settings', async (c) => {
      const b = (await c.req.json().catch(() => ({}))) as Partial<OutlookSettings>;
      const cur = loadSettings(d.db);
      const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
      const wh = b.workHours;
      const next: OutlookSettings = {
        workHours: wh && Array.isArray(wh.days) && wh.days.every((x) => Number.isInteger(x) && x >= 1 && x <= 7) && hm.test(wh.start) && hm.test(wh.end) && wh.start < wh.end
          ? { days: [...new Set(wh.days)].sort(), start: wh.start, end: wh.end } : cur.workHours,
        busySubject: typeof b.busySubject === 'string' && b.busySubject.trim() ? b.busySubject.trim().slice(0, 40) : cur.busySubject,
      };
      d.db.kvSet('outlook.settings', JSON.stringify(next)); onChange();
      void sync.reconcileNow().then(onChange, () => {});
      return c.json(next);
    });
    // Company events the Windows app read from desktop Outlook (replaces the imported set, like an ICS import).
    app.post('/api/outlook/desktop', async (c) => {
      const b = (await c.req.json().catch(() => ({}))) as { events?: unknown };
      const conn = loadConn(d.db);
      if (conn && conn.level !== 3 && conn.status === 'ok') return c.json({ skipped: true }); // Graph reads it directly
      if (!Array.isArray(b.events) || b.events.length > DESKTOP_MAX_EVENTS || !b.events.every(validDesktop)) return c.json({ error: '일정 형식이 올바르지 않습니다' }, 400);
      const events = (b.events as DesktopEvent[]).map((e) => fromDesktop(e, d.zone));
      const n = await serial(d.db, async () => {
        const written = importExternal(d.hub, events, d.now());
        d.db.kvSet('outlook.desktopImport', String(d.now())); d.db.kvSet('outlook.desktopRead', '1');
        const cur = loadConn(d.db); if (cur) saveConn(d.db, { ...cur, status: 'ok', lastImport: d.now(), lastError: undefined });
        return written;
      });
      if (n) onChange();
      return c.json({ imported: n });
    });
    // The Windows app switched direct reading off: the published calendar takes over again right away.
    app.post('/api/outlook/desktop/stop', async (c) => {
      await serial(d.db, async () => { d.db.kvSet('outlook.desktopRead', '0'); d.db.kvSet('outlook.desktopImport', '0'); });
      const n = await sync.importNow(); if (n) onChange();
      return c.json({ ok: true, imported: n });
    });
    app.post('/api/outlook/refresh', async (c) => { const n = await sync.importNow(); onChange(); return c.json({ imported: n }); });
    app.delete('/api/outlook', async (c) => { await sync.removePlaceholders(); saveConn(d.db, null); d.db.kvSet('outlook.desktopImport', '0'); d.db.kvSet('outlook.desktopRead', '0'); importExternal(d.hub, [], d.now()); return c.json({ ok: true }); });
  };
}
