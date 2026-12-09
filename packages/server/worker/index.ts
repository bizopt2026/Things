/**
 * Cloudflare deployment: static web app from Workers assets, every /api request into one SQLite-backed Durable Object.
 * The same Hono app, sync hub, push scheduler and Outlook sync as the Node server; only storage, sockets and timers differ.
 */
import { DurableObject } from 'cloudflare:workers';
import type { Replica } from '@todo/core';
import { createDb, type Db, type Sql } from '../src/db';
import { createHub, type Hub } from '../src/hub';
import { createApp } from '../src/app';
import { compactLog } from '../src/compact';
import { createScheduler, pushRoutes, vapidSubject, webPushSender } from '../src/push';
import { createOutlookSync, outlookRoutes, type OutlookDeps } from '../src/outlook/routes';
import { createKakaoSync, kakaoRoutes, type KakaoDeps } from '../src/kakao/routes';
import { clearFailedAttempts, deviceForToken, onDeviceRevoked, recordFailedAttempt, registrationLocked, safeEqual } from '../src/auth';
import { backupToBucket, restoreFromBucket, type Bucket } from '../src/cloudBackup';

export interface Env {
  TODO: DurableObjectNamespace<TodoServer>;
  ASSETS: Fetcher;
  ADMIN_SECRET?: string;
  TIME_ZONE?: string;
  PUBLIC_URL?: string;
  VAPID_SUBJECT?: string;
  MS_CLIENT_ID?: string;
  MS_TENANT?: string;
  MS_CLIENT_SECRET?: string;
  KAKAO_CLIENT_ID?: string;
  KAKAO_CLIENT_SECRET?: string;
  /** Optional R2 bucket for the daily backup (`things-backups`). Without it, no backups and the backup endpoints answer 501. */
  BACKUPS?: R2Bucket;
}

/** The R2 binding as the backup module's `Bucket`. */
function r2Bucket(r2: R2Bucket): Bucket {
  return {
    put: async (key, body) => { await r2.put(key, body, { httpMetadata: { contentType: 'application/json' } }); },
    get: async (key) => { const o = await r2.get(key); return o ? o.text() : null; },
    list: async (prefix) => {
      const keys: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await r2.list({ prefix, cursor });
        keys.push(...page.objects.map((o) => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return keys;
    },
    delete: async (keys) => { await r2.delete(keys); },
  };
}

const secretOk = (env: Env) => !!env.ADMIN_SECRET && env.ADMIN_SECRET.length >= 16;
/** Save a replica snapshot after this many new ops, so a cold start reads a few rows instead of the whole log. */
const SNAPSHOT_EVERY = 200;
const CHUNK = 500_000; // characters per row: stays under the 2 MB row limit even for 3-byte UTF-8

function doSql(storage: DurableObjectStorage): Sql {
  return {
    exec: (q) => storage.sql.exec(q),
    prepare: (q) => ({
      run: (...p) => { const c = storage.sql.exec(q, ...p); c.toArray(); return { changes: c.rowsWritten }; },
      get: (...p) => storage.sql.exec(q, ...p).toArray()[0],
      all: (...p) => storage.sql.exec(q, ...p).toArray(),
    }),
  };
}

export class TodoServer extends DurableObject<Env> {
  private db: Db;
  private hub: Hub;
  private app: ReturnType<typeof createApp>;
  private outlook: ReturnType<typeof createOutlookSync>;
  private kakao: ReturnType<typeof createKakaoSync>;
  private scheduler: ReturnType<typeof createScheduler>;
  private snapshotSeq = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const storage = ctx.storage;
    this.db = createDb(doSql(storage), (fn) => storage.transactionSync(fn));
    this.db.raw.exec('create table if not exists snapshot (part integer primary key, data text not null)');
    this.hub = createHub(this.db, this.loadSnapshot());
    const db = this.db;
    const zone = env.TIME_ZONE ?? 'Asia/Seoul';
    const outlookDeps: OutlookDeps = {
      db, hub: this.hub, adminSecret: env.ADMIN_SECRET ?? '', fetchImpl: (...a) => fetch(...a), now: Date.now, zone,
      // The redirect needs the public address: configured, or learned from the first request.
      get cfg() {
        if (!env.MS_CLIENT_ID) return undefined;
        const publicUrl = (env.PUBLIC_URL ?? db.kvGet('public_url') ?? '').replace(/\/+$/, '');
        return { clientId: env.MS_CLIENT_ID, tenant: env.MS_TENANT ?? 'organizations', redirectUri: `${publicUrl}/api/outlook/callback`, clientSecret: env.MS_CLIENT_SECRET };
      },
    };
    this.outlook = createOutlookSync(outlookDeps);
    const kakaoDeps: KakaoDeps = {
      db, hub: this.hub, adminSecret: env.ADMIN_SECRET ?? '', fetchImpl: (...a) => fetch(...a), now: Date.now, zone,
      get cfg() {
        if (!env.KAKAO_CLIENT_ID) return undefined;
        const publicUrl = (env.PUBLIC_URL ?? db.kvGet('public_url') ?? '').replace(/\/+$/, '');
        return { clientId: env.KAKAO_CLIENT_ID, clientSecret: env.KAKAO_CLIENT_SECRET, redirectUri: `${publicUrl}/api/kakao/callback` };
      },
    };
    this.kakao = createKakaoSync(kakaoDeps);
    this.app = createApp({
      db, hub: this.hub, adminSecret: env.ADMIN_SECRET ?? '', now: Date.now,
      extend: (a, h) => { pushRoutes(db)(a); outlookRoutes(outlookDeps)(a); kakaoRoutes(kakaoDeps)(a); void h; },
    });
    this.scheduler = createScheduler({ db, hub: this.hub, send: webPushSender(db, () => vapidSubject(env.VAPID_SUBJECT, env.PUBLIC_URL ?? db.kvGet('public_url'))), now: Date.now, zone });
    this.hub.subscribe((seq) => {
      const msg = JSON.stringify({ type: 'changed', seq });
      for (const ws of ctx.getWebSockets()) { try { ws.send(msg); } catch { /* closing */ } }
      db.kvSet('outlook.busy_dirty', '1');
      if (seq - this.snapshotSeq >= SNAPSHOT_EVERY) this.saveSnapshot();
    });
    onDeviceRevoked((id) => { for (const ws of ctx.getWebSockets(id)) ws.close(4001, 'revoked'); });
  }

  private loadSnapshot(): { seq: number; replica: Replica } | undefined {
    const seq = Number(this.db.kvGet('snapshot_seq') ?? 0);
    if (!seq) return undefined;
    const parts = this.db.raw.prepare('select data from snapshot order by part').all() as { data: string }[];
    try {
      const snap = { seq, replica: JSON.parse(parts.map((p) => p.data).join('')) as Replica };
      this.snapshotSeq = seq;
      return snap;
    } catch { return undefined; } // unreadable: rebuild from the log
  }

  /** `force`: the replica changed without the log growing (compaction), so the old snapshot is stale at the same seq. */
  private saveSnapshot(force = false) {
    const seq = this.db.lastSeq();
    if (seq === this.snapshotSeq && !force) return;
    this.ctx.storage.transactionSync(() => this.writeSnapshot(this.hub.replica(), seq));
  }

  /** Writes the snapshot rows; the caller supplies the transaction. */
  private writeSnapshot(replica: Replica, seq: number) {
    const json = JSON.stringify(replica);
    this.db.raw.prepare('delete from snapshot').run();
    for (let i = 0, part = 0; i < json.length; i += CHUNK, part++) this.db.raw.prepare('insert into snapshot (part, data) values (?, ?)').run(part, json.slice(i, i + CHUNK));
    this.db.kvSet('snapshot_seq', String(seq));
    this.snapshotSeq = seq;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (!this.env.PUBLIC_URL && this.db.kvGet('public_url') !== url.origin) this.db.kvSet('public_url', url.origin);
    if (url.pathname === '/api/ws') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });
      const device = deviceForToken(this.db, url.searchParams.get('token') ?? '');
      if (!device) return new Response('unauthorized', { status: 401 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], [device]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/api/backup/list' || url.pathname === '/api/backup/restore') return this.backupRoute(req, url.pathname);
    return this.app.fetch(req);
  }

  /**
   * Admin-only, by the `x-admin-secret` header (no device token): `GET /api/backup/list` and `POST /api/backup/restore` `{ key }`.
   * Wrong secrets count toward the same lockout as device registration.
   */
  private async backupRoute(req: Request, path: string): Promise<Response> {
    const now = Date.now();
    if (registrationLocked(this.db, now)) return Response.json({ error: 'too many attempts' }, { status: 429 });
    const secret = this.env.ADMIN_SECRET ?? '';
    if (!secret || !safeEqual(req.headers.get('x-admin-secret') ?? '', secret)) {
      recordFailedAttempt(this.db, now);
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    clearFailedAttempts(this.db);
    if (!this.env.BACKUPS) return Response.json({ error: 'no BACKUPS bucket is bound (see docs/deploy-cloudflare.md)' }, { status: 501 });
    const bucket = r2Bucket(this.env.BACKUPS);
    if (path === '/api/backup/list') {
      if (req.method !== 'GET') return Response.json({ error: 'method not allowed' }, { status: 405 });
      return Response.json({ keys: (await bucket.list('backups/')).sort() });
    }
    if (req.method !== 'POST') return Response.json({ error: 'method not allowed' }, { status: 405 });
    const body = (await req.json().catch(() => null)) as { key?: unknown } | null;
    if (typeof body?.key !== 'string') return Response.json({ error: 'body must be { "key": "backups/todo-YYYY-MM-DD.json" }' }, { status: 400 });
    const before = this.snapshotSeq;
    let seq: number;
    // The cleared log no longer holds the state, so the restored replica is written as the snapshot inside the restore's
    // own transaction: the empty log, the new epoch and the snapshot commit together or not at all. A crash can never
    // leave the old snapshot replayed over an empty log under a new epoch (that would push stale state to every device).
    try { ({ seq } = await restoreFromBucket(this.db, this.hub, bucket, body.key, (replica, s) => this.writeSnapshot(replica, s))); }
    catch (e) { this.snapshotSeq = before; return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 }); }
    // Restart once this response is out: drops the WebSockets and starts clean from the new snapshot.
    // Devices reset on their next sync (new epoch); their unsent edits are kept and resent.
    // Restart after the response is out. abort() throws inside the timer, so one error line per restore is expected.
    setTimeout(() => this.ctx.abort('restored from backup'), 0);
    return Response.json({ ok: true, key: body.key, seq });
  }

  webSocketMessage() { /* clients only listen */ }
  webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 ? 1000 : code); } catch { /* already closed */ } }

  /** Called every minute by the cron trigger: reminders, Outlook and Kakao (every 15 minutes; Outlook also after changes), daily log compaction, daily R2 backup, snapshot. */
  async tick(nowMs = Date.now()): Promise<{ alerts: number }> {
    let alerts = 0;
    try { alerts = await this.scheduler.runOnce(); } catch (e) { console.error('alerts', e); }
    try {
      if (new Date(nowMs).getUTCMinutes() % 15 === 0) { await this.outlook.importNow(); await this.outlook.reconcileNow(); this.db.kvSet('outlook.busy_dirty', '0'); }
      else if (this.db.kvGet('outlook.busy_dirty') === '1') { this.db.kvSet('outlook.busy_dirty', '0'); await this.outlook.reconcileNow(); }
    } catch (e) { console.error('outlook', e); }
    try {
      if (new Date(nowMs).getUTCMinutes() % 15 === 0) await this.kakao.importNow();
    } catch (e) { console.error('kakao', e); }
    try {
      const day = new Date(nowMs).toISOString().slice(0, 10);
      if (this.db.kvGet('compact.last') !== day) {
        this.db.kvSet('compact.last', day);
        const { prunedTombstones } = compactLog(this.db, this.hub, nowMs);
        // The snapshot is at the same seq but still holds the pruned tombstones: rewrite it, or a cold start brings them back.
        if (prunedTombstones) this.saveSnapshot(true);
      }
    } catch (e) { console.error('compact', e); }
    try {
      if (this.env.BACKUPS) {
        const key = await backupToBucket(this.db, this.hub, r2Bucket(this.env.BACKUPS), new Date(nowMs));
        if (key) console.log('backup', key);
      }
    } catch (e) { console.error('backup', e); }
    this.saveSnapshot();
    return { alerts };
  }
}

const server = (env: Env) => env.TODO.get(env.TODO.idFromName('main'));

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!secretOk(env)) return Response.json({ error: 'ADMIN_SECRET (16+ characters) is not set' }, { status: 503 });
    return server(env).fetch(req);
  },
  async scheduled(_event, env, ctx) {
    if (secretOk(env)) ctx.waitUntil(server(env).tick());
  },
} satisfies ExportedHandler<Env>;
