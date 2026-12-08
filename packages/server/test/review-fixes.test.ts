import { Temporal } from '@js-temporal/polyfill';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createScheduler, saveSubscription } from '../src/push';
import { setup } from './helpers';

const H = (n: number) => `${String(n).padStart(15, '0')}-00000-A`;

test('5 wrong pair codes wipe outstanding codes and lock registration', async () => {
  const { call, register } = setup();
  const a = await register();
  const { code } = (await (await call('POST', '/api/pair', {}, a.token)).json()) as { code: string };
  for (let i = 0; i < 5; i++) {
    const wrong = String((Number(code) + 1 + i) % 1_000_000).padStart(6, '0');
    expect((await call('POST', '/api/devices', { name: 'x', code: wrong })).status).toBe(401);
  }
  expect((await call('POST', '/api/devices', { name: 'x', code })).status).toBe(429);
});
test('repeated wrong admin secrets lock registration', async () => {
  const { call, advance } = setup();
  for (let i = 0; i < 5; i++) await call('POST', '/api/devices', { name: 'x', secret: 'nope' });
  expect((await call('POST', '/api/devices', { name: 'x', secret: 'secret' })).status).toBe(429);
  advance(16 * 60_000);
  expect((await call('POST', '/api/devices', { name: 'x', secret: 'secret' })).status).toBe(200);
});
test('a new pair code replaces the previous one', async () => {
  const { call, register } = setup();
  const a = await register();
  const c1 = ((await (await call('POST', '/api/pair', {}, a.token)).json()) as { code: string }).code;
  await call('POST', '/api/pair', {}, a.token);
  expect((await call('POST', '/api/devices', { name: 'x', code: c1 })).status).toBe(401);
});
test('malformed hlc is rejected', async () => {
  const { call, register } = setup();
  const a = await register();
  const op = { kind: 'put', collection: 'todos', id: 't', fields: { title: 'x' }, hlc: 'zzz' };
  expect((await call('POST', '/api/sync', { since: 0, ops: [op] }, a.token)).status).toBe(400);
});
test('token in query string is refused on normal API routes', async () => {
  const { call, register } = setup();
  const a = await register();
  expect((await call('GET', `/api/state?token=${a.token}`)).status).toBe(401);
});
const z = (s: string) => `${s}+09:00[Asia/Seoul]`;
const ms = (s: string) => Temporal.ZonedDateTime.from(z(s)).epochMilliseconds;
test('a malformed todo does not stop other alerts', async () => {
  const db = openDb(':memory:'); const hub = createHub(db);
  saveSubscription(db, 'd', { endpoint: 'https://p/1', keys: {} });
  hub.append('d', [
    { kind: 'put', collection: 'todos', id: 'bad', fields: { title: 'bad', status: 'open', reminders: null }, hlc: H(1) },
    { kind: 'put', collection: 'todos', id: 'ok', fields: { title: 'ok', status: 'open', reminders: [z('2026-12-07T09:00:00')] }, hlc: H(2) },
  ]);
  const sent: string[] = [];
  const s = createScheduler({ db, hub, now: () => ms('2026-12-07T09:00:10'), send: async (_s, p) => { sent.push(JSON.parse(p).url); return { statusCode: 201 }; } });
  expect(await s.runOnce()).toBe(1);
  expect(sent).toEqual(['/todo/ok']);
});
test('a reminder that syncs in late (within 15 min) is still sent', async () => {
  const db = openDb(':memory:'); const hub = createHub(db);
  saveSubscription(db, 'd', { endpoint: 'https://p/1', keys: {} });
  const send = async () => ({ statusCode: 201 });
  let now = ms('2026-12-07T10:04:00');
  const s = createScheduler({ db, hub, now: () => now, send });
  await s.runOnce();
  hub.append('d', [{ kind: 'put', collection: 'todos', id: 'late', fields: { title: 'late', status: 'open', reminders: [z('2026-12-07T10:00:00')] }, hlc: H(3) }]);
  now = ms('2026-12-07T10:05:00');
  expect(await s.runOnce()).toBe(1);
});
