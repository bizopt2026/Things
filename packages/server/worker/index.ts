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
import { deviceForToken, onDeviceRevoked } from '../src/auth';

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
    const json = JSON.stringify(this.hub.replica());
    this.ctx.storage.transactionSync(() => {
      this.db.raw.prepare('delete from snapshot').run();
      for (let i = 0, part = 0; i < json.length; i += CHUNK, part++) this.db.raw.prepare('insert into snapshot (part, data) values (?, ?)').run(part, json.slice(i, i + CHUNK));
      this.db.kvSet('snapshot_seq', String(seq));
    });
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
    return this.app.fetch(req);
  }

  webSocketMessage() { /* clients only listen */ }
  webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 ? 1000 : code); } catch { /* already closed */ } }

  /** Called every minute by the cron trigger: reminders, Outlook and Kakao (every 15 minutes; Outlook also after changes), daily log compaction, snapshot. */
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
