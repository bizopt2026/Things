import * as webpushNs from 'web-push';
const webpush = ((webpushNs as unknown as { default?: typeof webpushNs }).default ?? webpushNs) as typeof webpushNs;
import { Temporal } from '@js-temporal/polyfill';
import { dueAlerts } from '@todo/core';
import type { Hono } from 'hono';
import type { Db } from './db';
import type { Hub } from './hub';
import type { Env } from './app';

export interface PushSub { endpoint?: string; keys?: Record<string, string> }
export type Sender = (sub: PushSub, payload: string) => Promise<{ statusCode: number }>;
export const MISSED_ALERT_WINDOW_MS = 15 * 60_000;

export function ensureVapid(db: Db): { publicKey: string; privateKey: string } {
  const saved = db.kvGet('vapid');
  if (saved) return JSON.parse(saved);
  const keys = webpush.generateVAPIDKeys();
  db.kvSet('vapid', JSON.stringify(keys));
  return keys;
}

export function saveSubscription(db: Db, device: string, sub: PushSub) {
  if (!sub?.endpoint) throw new Error('subscription.endpoint required');
  db.raw.prepare('insert into push_subs (endpoint, device, sub) values (?, ?, ?) on conflict(endpoint) do update set device = excluded.device, sub = excluded.sub')
    .run(sub.endpoint, device, JSON.stringify(sub));
}

export function webPushSender(db: Db, subject: string): Sender {
  const { publicKey, privateKey } = ensureVapid(db);
  return async (sub, payload) => {
    try {
      return await webpush.sendNotification(sub as webpushNs.PushSubscription, payload, { vapidDetails: { subject, publicKey, privateKey }, TTL: 3600 });
    } catch (e) {
      return { statusCode: (e as { statusCode?: number }).statusCode ?? 500 };
    }
  };
}

export function pushRoutes(db: Db) {
  return (app: Hono<Env>) => {
    app.get('/api/push/key', (c) => c.json({ publicKey: ensureVapid(db).publicKey }));
    app.post('/api/push/subscribe', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { subscription?: PushSub } | null;
      if (!body?.subscription?.endpoint) return c.json({ error: 'bad request' }, 400);
      saveSubscription(db, c.get('device'), body.subscription);
      return c.json({ ok: true });
    });
    app.delete('/api/push/subscribe', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { endpoint?: string } | null;
      db.raw.prepare('delete from push_subs where endpoint = ?').run(body?.endpoint ?? '');
      return c.json({ ok: true });
    });
  };
}

export function createScheduler(deps: { db: Db; hub: Hub; send: Sender; now: () => number }) {
  const { db, hub, send, now } = deps;
  return {
    async runOnce(): Promise<number> {
      const to = now();
      // Always look back the full window: reminders that sync in late still go out; sent_alerts prevents repeats.
      const from = to - MISSED_ALERT_WINDOW_MS;
      const alerts = dueAlerts(hub.replica().state, Temporal.Instant.fromEpochMilliseconds(from), Temporal.Instant.fromEpochMilliseconds(to));
      const subs = (db.raw.prepare('select endpoint, sub from push_subs').all() as { endpoint: string; sub: string }[]);
      let sent = 0;
      for (const a of alerts) {
        const claimed = db.raw.prepare('insert or ignore into sent_alerts (key, sent_at) values (?, ?)').run(a.key, to).changes > 0;
        if (!claimed) continue;
        const payload = JSON.stringify({ title: a.title, body: a.body, url: a.url, tag: a.key });
        for (const s of subs) {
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
