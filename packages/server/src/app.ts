import { Hono } from 'hono';
import { COLLECTIONS, isHlc, type Op } from '@todo/core';
import type { Db } from './db';
import { createHub, type Hub } from './hub';
import { needsReset, syncEpoch } from './compact';
import { clearFailedAttempts, consumePairCode, createPairCode, deviceForToken, recordFailedAttempt, registerDevice, registrationLocked, revokeDevice, safeEqual } from './auth';

export interface Deps { db: Db; adminSecret: string; now: () => number; hub?: Hub; extend?: (app: Hono<Env>, hub: Hub) => void }
export type Env = { Variables: { device: string } };
export const SYNC_PAGE = 5000;
const PUBLIC_PATHS = new Set(['/api/push/key', '/api/outlook/callback', '/api/kakao/callback', '/api/quick']);

function isOp(x: unknown): x is Op {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || !isHlc(o.hlc) || !COLLECTIONS.includes(o.collection as never)) return false;
  if (o.kind === 'del') return true;
  return o.kind === 'put' && !!o.fields && typeof o.fields === 'object' && !Array.isArray(o.fields);
}

export function createApp(deps: Deps): Hono<Env> {
  const { db, now } = deps;
  const hub = deps.hub ?? createHub(db);
  const app = new Hono<Env>();

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.post('/api/devices', async (c) => {
    if (registrationLocked(db, now())) return c.json({ error: 'too many attempts' }, 429);
    const text = await c.req.text();
    if (text.length > 2048) return c.json({ error: 'too large' }, 413);
    let body: { name?: string; secret?: string; code?: string } = {};
    try { body = JSON.parse(text || '{}'); } catch { /* treated as a failed attempt */ }
    const ok = (typeof body.secret === 'string' && safeEqual(body.secret, deps.adminSecret)) ||
      (typeof body.code === 'string' && consumePairCode(db, body.code, now()));
    if (!ok) { recordFailedAttempt(db, now()); return c.json({ error: 'unauthorized' }, 401); }
    clearFailedAttempts(db);
    return c.json(registerDevice(db, String(body.name ?? 'device'), now()));
  });

  app.use('/api/*', async (c, next) => {
    if (PUBLIC_PATHS.has(c.req.path)) return next();
    const auth = c.req.header('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const device = token ? deviceForToken(db, token) : undefined;
    if (!device) return c.json({ error: 'unauthorized' }, 401);
    c.set('device', device);
    await next();
  });

  app.post('/api/pair', (c) => c.json({ code: createPairCode(db, now()) }));
  app.delete('/api/devices/:id', (c) => (revokeDevice(db, c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404)));

  app.post('/api/sync', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { since?: unknown; ops?: unknown; epoch?: unknown } | null;
    const since = Number(body?.since ?? 0);
    const ops = body?.ops ?? [];
    // Current clients always send `epoch` (null until they have one); its absence marks an app from before resets existed.
    const knowsReset = !!body && 'epoch' in body;
    const epoch = body?.epoch ?? undefined;
    if (!Number.isInteger(since) || since < 0 || !Array.isArray(ops) || !ops.every(isOp) || (epoch !== undefined && typeof epoch !== 'string')) return c.json({ error: 'bad request' }, 400);
    // The log no longer covers this device (compacted past `since`, or restored): it reloads /api/state and resends its ops.
    // An older app would read `{reset}` as an ack and drop its unsent edits; an error keeps them until it updates.
    if (needsReset(db, since, epoch)) return knowsReset ? c.json({ reset: true }) : c.json({ error: 'app update needed to sync' }, 409);
    hub.append(c.get('device'), ops);
    if (c.get('device') === db.kvGet('notify.desktop_device')) db.kvSet('notify.desktop_seen', String(now()));
    const rows = db.opsSince(since, SYNC_PAGE + 1);
    const page = rows.slice(0, SYNC_PAGE);
    return c.json({ seq: page.length ? page[page.length - 1]!.seq : Math.max(since, db.lastSeq()), ops: page.map((r) => r.op), more: rows.length > SYNC_PAGE, epoch: syncEpoch(db) });
  });

  app.get('/api/state', (c) => c.json({ seq: db.lastSeq(), replica: hub.replica(), epoch: syncEpoch(db) }));

  deps.extend?.(app, hub);
  return app;
}
