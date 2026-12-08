import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Temporal } from '@js-temporal/polyfill';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { createScheduler, ensureVapid, pushRoutes, saveSubscription, vapidSubject, webPushSender, type Sender } from '../src/push';
import { registerDevice } from '../src/auth';

const z = (s: string) => `${s}+09:00[Asia/Seoul]`;
const ms = (s: string) => Temporal.ZonedDateTime.from(z(s)).epochMilliseconds;
const reminderOp = (id: string, at: string) => ({ kind: 'put' as const, collection: 'todos' as const, id,
  fields: { title: '약 먹기', status: 'open', reminders: [z(at)], notes: '', location: { kind: 'inbox' }, when: { kind: 'none' },
    tagIds: [], checklist: [], order: 'a', links: [] }, hlc: '000000000000001-00000-A' });

function fixture(file = ':memory:') {
  const db = openDb(file); const hub = createHub(db);
  const calls: { endpoint: string; payload: string }[] = [];
  const status: Record<string, number> = {};
  const send: Sender = async (sub, payload) => { calls.push({ endpoint: sub.endpoint!, payload }); return { statusCode: status[sub.endpoint!] ?? 201 }; };
  return { db, hub, calls, status, send };
}
const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } });

test('sends a due reminder once across two runs', async () => {
  const f = fixture(); let now = ms('2026-12-07T08:59:30');
  saveSubscription(f.db, 'dev', sub('https://push/1'));
  f.hub.append('d', [reminderOp('t1', '2026-12-07T09:00:00')]);
  const s = createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => now });
  await s.runOnce(); now = ms('2026-12-07T09:00:30');
  expect(await s.runOnce()).toBe(1);
  now = ms('2026-12-07T09:01:30');
  expect(await s.runOnce()).toBe(0);
  expect(JSON.parse(f.calls[0]!.payload)).toMatchObject({ title: '약 먹기', body: '리마인더', url: '/todo/t1' });
});
test('after restart (new scheduler, same db) does not resend', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'todo-')), 'db.sqlite');
  const f = fixture(file); let now = ms('2026-12-07T08:59:30');
  saveSubscription(f.db, 'dev', sub('https://push/1'));
  f.hub.append('d', [reminderOp('t1', '2026-12-07T09:00:00')]);
  await createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => now }).runOnce();
  now = ms('2026-12-07T09:00:30');
  await createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => now }).runOnce();
  const db2 = openDb(file);
  const s2 = createScheduler({ db: db2, hub: createHub(db2), send: f.send, now: () => now + 5000 });
  db2.kvSet('alerts_last_run', String(ms('2026-12-07T08:50:00')));
  expect(await s2.runOnce()).toBe(0);
  expect(f.calls).toHaveLength(1);
});
test('missed alert older than 15 minutes is not sent; 10-minute-old one is', async () => {
  const f = fixture();
  saveSubscription(f.db, 'dev', sub('https://push/1'));
  f.hub.append('d', [reminderOp('old', '2026-12-07T08:40:00'), reminderOp('new', '2026-12-07T08:50:00')]);
  f.db.kvSet('alerts_last_run', String(ms('2026-12-07T08:00:00')));
  const s = createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => ms('2026-12-07T09:00:00') });
  expect(await s.runOnce()).toBe(1);
  expect(JSON.parse(f.calls[0]!.payload).url).toBe('/todo/new');
});
test('a project due today is pushed once at 09:00 in the scheduler zone and opens the project', async () => {
  const f = fixture();
  saveSubscription(f.db, 'dev', sub('https://push/1'));
  f.hub.append('d', [{ kind: 'put', collection: 'projects', id: 'p1', hlc: '000000000000001-00000-A',
    fields: { title: '분기 보고서', notes: '', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a', deadline: { kind: 'date', date: '2026-12-07' } } }]);
  const run = (at: string) => createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => ms(at), zone: 'Asia/Seoul' }).runOnce();
  expect(await run('2026-12-07T08:59:00')).toBe(0);
  expect(await run('2026-12-07T09:00:30')).toBe(1);
  expect(await run('2026-12-07T09:05:00')).toBe(0);
  expect(JSON.parse(f.calls[0]!.payload)).toMatchObject({ title: '분기 보고서', body: '프로젝트 오늘 마감', url: '/project/p1' });
});
test('410 removes the subscription and other subscriptions still receive', async () => {
  const f = fixture(); f.status['https://push/gone'] = 410;
  saveSubscription(f.db, 'dev', sub('https://push/gone')); saveSubscription(f.db, 'dev', sub('https://push/ok'));
  f.hub.append('d', [reminderOp('t1', '2026-12-07T09:00:00')]);
  f.db.kvSet('alerts_last_run', String(ms('2026-12-07T08:59:00')));
  await createScheduler({ db: f.db, hub: f.hub, send: f.send, now: () => ms('2026-12-07T09:00:10') }).runOnce();
  expect(f.calls.map((c) => c.endpoint).sort()).toEqual(['https://push/gone', 'https://push/ok']);
  expect(f.db.raw.prepare('select endpoint from push_subs').all()).toEqual([{ endpoint: 'https://push/ok' }]);
});
test('subscribe requires auth; key endpoint is stable', async () => {
  const f = fixture();
  const app = createApp({ db: f.db, hub: f.hub, adminSecret: 's', now: Date.now, extend: pushRoutes(f.db) });
  const k1 = await (await app.request('/api/push/key')).json();
  const k2 = await (await app.request('/api/push/key')).json();
  expect(k1).toEqual(k2);
  expect(k1).toEqual({ publicKey: (await ensureVapid(f.db)).publicKey });
  const body = JSON.stringify({ subscription: sub('https://push/x') });
  expect((await app.request('/api/push/subscribe', { method: 'POST', body })).status).toBe(401);
  const { token } = registerDevice(f.db, 'x', Date.now());
  expect((await app.request('/api/push/subscribe', { method: 'POST', body, headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
  expect(f.db.raw.prepare('select count(*) n from push_subs').get()).toEqual({ n: 1 });
});

describe('VAPID subject (Apple rejects mailto:admin@localhost with 403 BadJwtToken)', () => {
  test('uses VAPID_SUBJECT when set', () => {
    expect(vapidSubject('mailto:me@example.com', 'https://things.example.workers.dev')).toBe('mailto:me@example.com');
  });
  test('falls back to the public https address, never a localhost mailto', () => {
    expect(vapidSubject(undefined, 'https://things.example.workers.dev/')).toBe('https://things.example.workers.dev');
  });
  test('the sender reads the subject when it sends, so an address learned later is used', async () => {
    const f = fixture(); let learned = '';
    const jwts: string[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => { jwts.push((init.headers as Record<string, string>).authorization!); return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
    const send = webPushSender(f.db, () => vapidSubject(undefined, learned), fetchImpl);
    learned = 'https://things.example.workers.dev';
    const b = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', b.publicKey) as ArrayBuffer).toString('base64url');
    await send({ endpoint: 'https://web.push.apple.com/abc', keys: { p256dh, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } }, '{}');
    const claims = JSON.parse(Buffer.from(jwts[0]!.split(' ')[1]!.slice(2).split('.')[1]!, 'base64url').toString());
    expect(claims.sub).toBe('https://things.example.workers.dev');
  });
});
