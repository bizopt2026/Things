import { expect, test } from 'vitest';
import type { Todo } from '@todo/core';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { quickRoutes } from '../src/quick';

const SECRET = 'admin-secret-0123456789';
function setup() {
  const now = Date.parse('2026-12-09T05:30:00Z'); // 14:30 in Seoul
  const db = openDb(':memory:');
  const hub = createHub(db);
  const app = createApp({ db, hub, adminSecret: SECRET, now: () => now, extend: (a, h) => quickRoutes({ db, now: () => now, zone: 'Asia/Seoul' })(a, h) });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const register = async (name = 'pc') => ((await (await call('POST', '/api/devices', { name, secret: SECRET })).json()) as { token: string }).token;
  const makeKey = async (device: string) => ((await (await call('POST', '/api/quick/key', {}, device)).json()) as { key: string }).key;
  const area = (device: string, id: string, title: string, extra: object = {}) =>
    call('POST', '/api/sync', { since: 0, epoch: null, ops: [{ kind: 'put', collection: 'areas', id, fields: { id, title, order: 'a0', tagIds: [], ...extra }, hlc: '000000000000001-00000-A' }] }, device);
  const todos = () => hub.replica().state.todos as Todo[];
  return { db, hub, call, register, makeKey, area, todos };
}

test('key: create returns a qk_ key once, status shows it exists, and a device token is required', async () => {
  const { call, register } = setup();
  expect((await call('POST', '/api/quick/key', {})).status).toBe(401);
  expect((await call('GET', '/api/quick/key')).status).toBe(401);
  const device = await register();
  expect(await (await call('GET', '/api/quick/key', undefined, device)).json()).toEqual({ exists: false });
  const { key } = (await (await call('POST', '/api/quick/key', {}, device)).json()) as { key: string };
  expect(key.startsWith('qk_')).toBe(true);
  expect(key.length).toBeGreaterThan(40);
  const status = (await (await call('GET', '/api/quick/key', undefined, device)).json()) as Record<string, unknown>;
  expect(status.exists).toBe(true);
  expect(status.createdAt).toBe(Date.parse('2026-12-09T05:30:00Z'));
  expect(JSON.stringify(status)).not.toContain(key);
});

test('quick: a wrong or missing key is 401 and creates nothing', async () => {
  const { call, register, makeKey, todos } = setup();
  const device = await register();
  await makeKey(device);
  expect((await call('POST', '/api/quick', { title: 'x' })).status).toBe(401);
  expect((await call('POST', '/api/quick', { title: 'x' }, 'qk_wrong')).status).toBe(401);
  expect((await call('POST', '/api/quick', { title: 'x' }, device)).status).toBe(401); // a device token is not the key
  expect(todos()).toHaveLength(0);
});

test('quick: with no key made, nothing is accepted', async () => {
  const { call, todos } = setup();
  expect((await call('POST', '/api/quick', { title: 'x' }, 'qk_')).status).toBe(401);
  expect((await call('POST', '/api/quick', { title: 'x' }, '')).status).toBe(401);
  expect(todos()).toHaveLength(0);
});

test('quick: makes a done to-do in the 업무 area', async () => {
  const { call, register, makeKey, area, todos } = setup();
  const device = await register();
  await area(device, 'w1', '업무');
  const key = await makeKey(device);
  const res = await call('POST', '/api/quick', { title: '[회의] 2026-12-09 14:30', notes: '전사', done: true }, key);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; id: string; placed: string };
  expect(body.ok).toBe(true);
  expect(body.placed).toBe('area');
  const [t] = todos();
  expect(t!.id).toBe(body.id);
  expect(t!.title).toBe('[회의] 2026-12-09 14:30');
  expect(t!.notes).toBe('전사');
  expect(t!.location).toEqual({ kind: 'area', areaId: 'w1' });
  expect(t!.status).toBe('done');
  expect(t!.completedAt).toBe('2026-12-09T14:30:00+09:00[Asia/Seoul]');
  expect(t!.when).toEqual({ kind: 'none' });
  expect([t!.tagIds, t!.checklist, t!.reminders, t!.links]).toEqual([[], [], [], []]);
  expect(typeof t!.order).toBe('string');
  expect(t!.order.length).toBeGreaterThan(0);
});

test('quick: a named area is used, an unknown or trashed one goes to the inbox and says so', async () => {
  const { call, register, makeKey, area, todos } = setup();
  const device = await register();
  await area(device, 'w1', '회사 일');
  await area(device, 'w2', '지운 영역', { trashedAt: '2026-12-01T00:00:00+09:00[Asia/Seoul]' });
  const key = await makeKey(device);
  const placed = async (a?: string) => ((await (await call('POST', '/api/quick', { title: 't', ...(a === undefined ? {} : { area: a }) }, key)).json()) as { placed: string }).placed;
  expect(await placed(' 회사 일 ')).toBe('area');
  expect(await placed('없는영역')).toBe('inbox');
  expect(await placed('지운 영역')).toBe('inbox');
  expect(await placed()).toBe('inbox'); // no 업무 area here
  expect(todos().map((t) => t.location.kind).sort()).toEqual(['area', 'inbox', 'inbox', 'inbox']);
});

test('quick: without done the to-do stays open', async () => {
  const { call, register, makeKey, todos } = setup();
  const key = await makeKey(await register());
  await call('POST', '/api/quick', { title: '우유 사기' }, key);
  expect(todos()[0]!.status).toBe('open');
  expect(todos()[0]!.completedAt).toBeUndefined();
  expect(todos()[0]!.notes).toBe('');
});

test('quick: a blank title or bad JSON is 400, oversized notes or body is 413, and none creates a to-do', async () => {
  const { call, register, makeKey, todos } = setup();
  const key = await makeKey(await register());
  expect((await call('POST', '/api/quick', { title: '   ' }, key)).status).toBe(400);
  expect((await call('POST', '/api/quick', { notes: 'x' }, key)).status).toBe(400);
  expect((await call('POST', '/api/quick', { title: 5 }, key)).status).toBe(400);
  expect((await call('POST', '/api/quick', '{not json', key)).status).toBe(400);
  expect((await call('POST', '/api/quick', '[1]', key)).status).toBe(400);
  expect((await call('POST', '/api/quick', { title: 't', notes: '가'.repeat(100_001) }, key)).status).toBe(413);
  expect((await call('POST', '/api/quick', { title: 't', notes: 'x'.repeat(1_000_001) }, key)).status).toBe(413);
  expect(todos()).toHaveLength(0);
  expect((await call('POST', '/api/quick', { title: 't', notes: '가'.repeat(100_000) }, key)).status).toBe(200);
  expect(todos()[0]!.notes).toHaveLength(100_000);
});

test('quick: a long title is cut to 500 characters', async () => {
  const { call, register, makeKey, todos } = setup();
  const key = await makeKey(await register());
  await call('POST', '/api/quick', { title: 'x'.repeat(600) }, key);
  expect(todos()[0]!.title).toHaveLength(500);
});

test('quick: a new key retires the old one, and deleting turns it off', async () => {
  const { call, register, makeKey } = setup();
  const device = await register();
  const first = await makeKey(device);
  const second = await makeKey(device);
  expect((await call('POST', '/api/quick', { title: 't' }, first)).status).toBe(401);
  expect((await call('POST', '/api/quick', { title: 't' }, second)).status).toBe(200);
  expect(((await (await call('GET', '/api/quick/key', undefined, device)).json()) as { lastUsedAt?: number }).lastUsedAt).toBe(Date.parse('2026-12-09T05:30:00Z'));
  expect((await call('DELETE', '/api/quick/key', undefined, device)).status).toBe(200);
  expect((await call('POST', '/api/quick', { title: 't' }, second)).status).toBe(401);
  expect(await (await call('GET', '/api/quick/key', undefined, device)).json()).toEqual({ exists: false });
});

test('quick: the new to-do reaches a device through /api/sync', async () => {
  const { call, register, makeKey } = setup();
  const device = await register();
  const key = await makeKey(device);
  const { id } = (await (await call('POST', '/api/quick', { title: '동기화' }, key)).json()) as { id: string };
  const other = await register('phone');
  const { ops } = (await (await call('POST', '/api/sync', { since: 0, ops: [], epoch: null }, other)).json()) as { ops: { id: string; collection: string }[] };
  expect(ops.some((o) => o.id === id && o.collection === 'todos')).toBe(true);
});
