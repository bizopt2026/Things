import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { openDb } from './db';
import { createHub } from './hub';
import { createApp, type Env } from './app';
import { attachWs } from './ws';
import { createScheduler, pushRoutes, webPushSender } from './push';
import { backupDb } from './backup';
import type { Hono } from 'hono';

const env = process.env;
if (!env.ADMIN_SECRET) { console.error('ADMIN_SECRET is required'); process.exit(1); }
const port = Number(env.PORT ?? 8787);
const dataDir = resolve(env.DATA_DIR ?? './data');
const db = openDb(join(dataDir, 'todo.sqlite'));
const hub = createHub(db);
const extras: ((app: Hono<Env>, hub: ReturnType<typeof createHub>) => void)[] = [pushRoutes(db)];
const webDir = env.WEB_DIR && existsSync(env.WEB_DIR) ? resolve(env.WEB_DIR) : undefined;

const app = createApp({
  db, hub, adminSecret: env.ADMIN_SECRET, now: Date.now,
  extend: (a, h) => {
    for (const f of extras) f(a, h);
    if (webDir) {
      a.use('/*', serveStatic({ root: webDir }));
      const index = readFileSync(join(webDir, 'index.html'), 'utf8');
      a.get('*', (c) => c.html(index));
    }
  },
});

const server = serve({ fetch: app.fetch, port });
attachWs(server as never, db, hub);

const scheduler = createScheduler({ db, hub, send: webPushSender(db, env.VAPID_SUBJECT ?? 'mailto:admin@localhost'), now: Date.now });
setInterval(() => scheduler.runOnce().catch((e) => console.error('alerts', e)), 60_000);
const backup = () => backupDb(db, join(dataDir, 'backups'), new Date()).catch((e) => console.error('backup', e));
backup();
setInterval(backup, 24 * 3600_000);
console.log(`todo server on :${port}${webDir ? ` serving ${webDir}` : ''}`);
