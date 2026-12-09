import { generateVapidKeys, sendWebPush, type VapidKeys } from './webpush';
import { Temporal } from '@js-temporal/polyfill';
import { dueAlerts } from '@todo/core';
import type { Hono } from 'hono';
import type { Db } from './db';
import type { Hub } from './hub';
import type { Env } from './app';

export interface PushSub { endpoint?: string; keys?: Record<string, string> }
export type Sender = (sub: PushSub, payload: string) => Promise<{ statusCode: number }>;
/** While the Windows app has synced within this long, it shows alerts itself, so Windows web-push subscriptions are skipped. */
export const DESKTOP_QUIET_MS = 3 * 60_000;
export const MISSED_ALERT_WINDOW_MS = 15 * 60_000;

export async function ensureVapid(db: Db): Promise<VapidKeys> {
  const saved = db.kvGet('vapid');
  if (saved) return JSON.parse(saved);
  const keys = await generateVapidKeys();
  const again = db.kvGet('vapid'); // another request may have saved keys while these were made
  if (again) return JSON.parse(again);
  db.kvSet('vapid', JSON.stringify(keys));
  return keys;
}

export type Platform = 'windows' | 'ios' | 'other';
const asPlatform = (v: unknown): Platform => (v === 'windows' || v === 'ios' ? v : 'other');

export function saveSubscription(db: Db, device: string, sub: PushSub, platform?: unknown) {
  if (!sub?.endpoint) throw new Error('subscription.endpoint required');
  db.raw.prepare('insert into push_subs (endpoint, device, sub, platform) values (?, ?, ?, ?) on conflict(endpoint) do update set device = excluded.device, sub = excluded.sub, platform = excluded.platform')
    .run(sub.endpoint, device, JSON.stringify(sub), asPlatform(platform));
}

/**
 * The VAPID `sub` claim. Apple's push service (iPhone, Safari) answers 403 BadJwtToken to `mailto:admin@localhost`,
 * so without a configured contact use the app's own https address, which Apple accepts.
 */
export function vapidSubject(configured: string | undefined, publicUrl: string | undefined): string {
  if (configured) return configured;
  const url = (publicUrl ?? '').replace(/\/+$/, '');
  return url.startsWith('https://') ? url : 'mailto:admin@localhost';
}

/** `subject` may be a function, read at each send, so an address learned from the first request is used. */
export function webPushSender(db: Db, subject: string | (() => string), fetchImpl?: typeof fetch): Sender {
  return async (sub, payload) => {
    const res = await sendWebPush(sub, payload, { keys: await ensureVapid(db), subject: typeof subject === 'function' ? subject() : subject, ttl: 3600, fetchImpl });
    if (res.statusCode >= 400) console.error(`push ${new URL(sub.endpoint ?? 'about:blank').host}: HTTP ${res.statusCode}`);
    return res;
  };
}

export function pushRoutes(db: Db) {
  return (app: Hono<Env>) => {
    app.get('/api/push/key', async (c) => c.json({ publicKey: (await ensureVapid(db)).publicKey }));
    app.post('/api/push/subscribe', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { subscription?: PushSub; platform?: unknown } | null;
      if (!body?.subscription?.endpoint) return c.json({ error: 'bad request' }, 400);
      saveSubscription(db, c.get('device'), body.subscription, body.platform);
      return c.json({ ok: true });
    });
    app.put('/api/notify/desktop', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { on?: unknown } | null;
      if (typeof body?.on !== 'boolean') return c.json({ error: 'bad request' }, 400);
      db.kvSet('notify.desktop_device', body.on ? c.get('device') : '');
      return c.json({ ok: true });
    });
    app.delete('/api/push/subscribe', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { endpoint?: string } | null;
      db.raw.prepare('delete from push_subs where endpoint = ?').run(body?.endpoint ?? '');
      return c.json({ ok: true });
    });
  };
}

/** `zone` places date-only project deadlines (their 09:00 alert); the server's TIME_ZONE. */
export function createScheduler(deps: { db: Db; hub: Hub; send: Sender; now: () => number; zone?: string }) {
  const { db, hub, send, now, zone } = deps;
  return {
    async runOnce(): Promise<number> {
      const to = now();
      // Always look back the full window: reminders that sync in late still go out; sent_alerts prevents repeats.
      const from = to - MISSED_ALERT_WINDOW_MS;
      const alerts = dueAlerts(hub.replica().state, Temporal.Instant.fromEpochMilliseconds(from), Temporal.Instant.fromEpochMilliseconds(to), zone);
      const subs = (db.raw.prepare('select endpoint, sub, platform from push_subs').all() as { endpoint: string; sub: string; platform: string }[]);
      const seen = Number(db.kvGet('notify.desktop_seen') ?? 0);
      const desktopAlive = !!db.kvGet('notify.desktop_device') && to - seen < DESKTOP_QUIET_MS;
      let sent = 0;
      for (const a of alerts) {
        const claimed = db.raw.prepare('insert or ignore into sent_alerts (key, sent_at) values (?, ?)').run(a.key, to).changes > 0;
        if (!claimed) continue;
        const payload = JSON.stringify({ title: a.title, body: a.body, url: a.url, tag: a.key });
        for (const s of subs) {
          if (desktopAlive && s.platform === 'windows') continue;
          const { statusCode } = await send(JSON.parse(s.sub), payload);
          if (statusCode === 404 || statusCode === 410) db.raw.prepare('delete from push_subs where endpoint = ?').run(s.endpoint);
        }
        sent++;
      }
      db.kvSet('alerts_last_run', String(to));
      db.raw.prepare('delete from sent_alerts where sent_at < ?').run(to - 7 * 86_400_000);
      return sent;
    },
  };
}
