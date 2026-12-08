import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { setup } from './helpers';

const op = (id: string, title: string, hlc: string) => ({ kind: 'put', collection: 'todos', id, fields: { title }, hlc });

test('health is public', async () => {
  const { call } = setup();
  expect(await (await call('GET', '/api/health')).json()).toEqual({ ok: true });
});
test('sync without token → 401', async () => {
  const { call } = setup();
  expect((await call('POST', '/api/sync', { since: 0, ops: [] })).status).toBe(401);
});
test('register with admin secret, wrong secret → 401', async () => {
  const { call, register } = setup();
  const r = await register();
  expect(r.token).toMatch(/.{32,}/);
  expect((await call('POST', '/api/devices', { name: 'x', secret: 'nope' })).status).toBe(401);
});
test('token is stored hashed', async () => {
  const { db, register } = setup();
  const r = await register();
  expect(JSON.stringify(db.raw.prepare('select * from devices').all())).not.toContain(r.token);
});
test('pair code registers a second device once; reuse and expiry fail', async () => {
  const { call, register, advance } = setup();
  const a = await register();
  const { code } = (await (await call('POST', '/api/pair', {}, a.token)).json()) as { code: string };
  expect(code).toMatch(/^\d{6}$/);
  expect((await call('POST', '/api/devices', { name: 'phone', code })).status).toBe(200);
  expect((await call('POST', '/api/devices', { name: 'phone2', code })).status).toBe(401);
  const { code: c2 } = (await (await call('POST', '/api/pair', {}, a.token)).json()) as { code: string };
  advance(11 * 60_000);
  expect((await call('POST', '/api/devices', { name: 'late', code: c2 })).status).toBe(401);
});
test('device A pushes op, device B receives it; B since=seq gets nothing new', async () => {
  const { call, register } = setup();
  const a = await register('a'); const b = await register('b');
  const r1 = (await (await call('POST', '/api/sync', { since: 0, ops: [op('t1', 'hi', '000000000000001-00000-A')] }, a.token)).json()) as { seq: number };
  const r2 = (await (await call('POST', '/api/sync', { since: 0, ops: [] }, b.token)).json()) as { seq: number; ops: unknown[] };
  expect(r2.ops).toEqual([op('t1', 'hi', '000000000000001-00000-A')]);
  expect(r2.seq).toBe(r1.seq);
  const r3 = (await (await call('POST', '/api/sync', { since: r2.seq, ops: [] }, b.token)).json()) as { ops: unknown[] };
  expect(r3.ops).toEqual([]);
});
test('malformed ops are rejected with 400', async () => {
  const { call, register } = setup();
  const a = await register();
  expect((await call('POST', '/api/sync', { since: 0, ops: [{ kind: 'zap' }] }, a.token)).status).toBe(400);
});
test('state endpoint returns replica with applied ops', async () => {
  const { call, register } = setup();
  const a = await register();
  await call('POST', '/api/sync', { since: 0, ops: [op('t1', 'hi', '000000000000001-00000-A')] }, a.token);
  const s = (await (await call('GET', '/api/state', undefined, a.token)).json()) as { seq: number; replica: { state: { todos: unknown[] } } };
  expect(s.replica.state.todos).toEqual([{ id: 't1', title: 'hi' }]);
  expect(s.seq).toBe(1);
});
test('revoked device token → 401', async () => {
  const { call, register } = setup();
  const a = await register('a'); const b = await register('b');
  expect((await call('DELETE', `/api/devices/${b.deviceId}`, undefined, a.token)).status).toBe(200);
  expect((await call('POST', '/api/sync', { since: 0, ops: [] }, b.token)).status).toBe(401);
});
test('hub rebuilds replica from db on restart', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'todo-')), 'db.sqlite');
  const h1 = createHub(openDb(file));
  h1.append('dev', [op('t1', 'kept', '000000000000001-00000-A') as never]);
  const h2 = createHub(openDb(file));
  expect(h2.replica().state.todos).toEqual([{ id: 't1', title: 'kept' }]);
});
