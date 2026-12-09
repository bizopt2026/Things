import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { openDb } from './nodeDb';
import { createHub } from './hub';
import { createApp, type Env } from './app';
import { attachWs } from './ws';
import { createScheduler, pushRoutes, vapidSubject, webPushSender } from './push';
import { backupDb } from './backup';
import { compactLog } from './compact';
import { createOutlookSync, outlookRoutes, type OutlookDeps } from './outlook/routes';
import { createKakaoSync, kakaoRoutes, type KakaoDeps } from './kakao/routes';
import type { Hono } from 'hono';

const env = process.env;
if (!env.ADMIN_SECRET || env.ADMIN_SECRET.length < 16) { console.error('ADMIN_SECRET (16+ characters) is required'); process.exit(1); }
const port = Number(env.PORT ?? 8787);
const dataDir = resolve(env.DATA_DIR ?? './data');
mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, 'todo.sqlite'));
const hub = createHub(db);
const zone = env.TIME_ZONE ?? 'Asia/Seoul';
const publicUrl = (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
const outlook: OutlookDeps = {
  db, hub, adminSecret: env.ADMIN_SECRET, fetchImpl: fetch, now: Date.now, zone,
  cfg: env.MS_CLIENT_ID ? { clientId: env.MS_CLIENT_ID, tenant: env.MS_TENANT ?? 'organizations', redirectUri: `${publicUrl}/api/outlook/callback`, clientSecret: env.MS_CLIENT_SECRET } : undefined,
};
const outlookSync = createOutlookSync(outlook);
const kakao: KakaoDeps = {
  db, hub, adminSecret: env.ADMIN_SECRET, fetchImpl: fetch, now: Date.now, zone,
  cfg: env.KAKAO_CLIENT_ID ? { clientId: env.KAKAO_CLIENT_ID, clientSecret: env.KAKAO_CLIENT_SECRET, redirectUri: `${publicUrl}/api/kakao/callback` } : undefined,
};
const kakaoSync = createKakaoSync(kakao);
const extras: ((app: Hono<Env>, hub: ReturnType<typeof createHub>) => void)[] = [pushRoutes(db), outlookRoutes(outlook), kakaoRoutes(kakao)];
const webDir = env.WEB_DIR && existsSync(env.WEB_DIR) ? resolve(env.WEB_DIR) : undefined;

const app = createApp({
  db, hub, adminSecret: env.ADMIN_SECRET, now: Date.now,
  extend: (a, h) => {
    for (const f of extras) f(a, h);
    if (webDir) {
      a.use('/*', serveStatic({ root: webDir }));
      const index = readFileSync(join(webDir, 'index.html'), 'utf8');
      a.get('*', (c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'not found' }, 404) : c.html(index)));
    }
  },
});

const server = serve({ fetch: app.fetch, port });
attachWs(server as never, db, hub);

const scheduler = createScheduler({ db, hub, send: webPushSender(db, vapidSubject(env.VAPID_SUBJECT, publicUrl)), now: Date.now, zone });
let running = false;
const runAlerts = async () => {
  if (running) return;
  running = true;
  try { await scheduler.runOnce(); } catch (e) { console.error('alerts', e); } finally { running = false; }
};
void runAlerts();
let minute = 0;
const runOutlook = async () => { try { await outlookSync.importNow(); await outlookSync.reconcileNow(); } catch (e) { console.error('outlook', e); } };
const runKakao = async () => { try { await kakaoSync.importNow(); } catch (e) { console.error('kakao', e); } };
// Personal events and blocks change on devices: mirror them to Outlook 30s after the last change.
let busyTimer: ReturnType<typeof setTimeout> | undefined;
hub.subscribe(() => { clearTimeout(busyTimer); busyTimer = setTimeout(() => void outlookSync.reconcileNow().catch((e) => console.error('outlook busy', e)), 30_000); });
void runOutlook();
void runKakao();
setInterval(() => { if (++minute % 15 === 0) { void runOutlook(); void runKakao(); } }, 60_000);
setTimeout(() => { void runAlerts(); setInterval(runAlerts, 60_000); }, 60_000 - (Date.now() % 60_000));
const backup = () => backupDb(db, join(dataDir, 'backups'), new Date()).catch((e) => console.error('backup', e));
const compact = () => { try { compactLog(db, hub, Date.now()); } catch (e) { console.error('compact', e); } };
void backup().then(compact);
setInterval(() => { void backup().then(compact); }, 24 * 3600_000);
console.log(`todo server on :${port}${webDir ? ` serving ${webDir}` : ''}`);
