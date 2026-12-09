import { openDb } from '@todo/server/src/nodeDb';
import { applyOp, emptyReplica, type Op } from '@todo/core';
import { createApp } from '@todo/server/src/app';
import { Store, memoryPersist } from '../src/store/store';
import { createTodo, updateTodo } from '../src/store/actions';
import { createSyncClient } from '../src/sync/client';
import { registerWithSecret } from '../src/sync/connection';

const SECRET = 'secret-secret-secret';
function server() {
  const app = createApp({ db: openDb(':memory:'), adminSecret: SECRET, now: Date.now });
  let down = false;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (down) throw new TypeError('Failed to fetch');
    return app.request(new URL(url).pathname, init);
  }) as typeof fetch;
  return { fetchImpl, setDown: (d: boolean) => { down = d; } };
}

test('two stores converge through the server after offline edits on both', async () => {
  const srv = server();
  const a = await Store.open(memoryPersist()); const b = await Store.open(memoryPersist());
  const ca = createSyncClient(a, await registerWithSecret('http://x', SECRET, 'pc', srv.fetchImpl), srv.fetchImpl);
  const cb = createSyncClient(b, await registerWithSecret('http://x', SECRET, 'phone', srv.fetchImpl), srv.fetchImpl);
  const id = createTodo(a, { title: '보고서' });
  await ca.syncNow(); await cb.syncNow();
  updateTodo(a, id, { title: '보고서 v2' });
  updateTodo(b, id, { when: { kind: 'someday' } });
  await ca.syncNow(); await cb.syncNow(); await ca.syncNow();
  for (const s of [a, b]) expect(s.replica.state.todos[0]).toMatchObject({ title: '보고서 v2', when: { kind: 'someday' } });
  expect(a.pending).toEqual([]); expect(b.pending).toEqual([]);
});
test('pending ops survive a failed request and are sent on the next sync', async () => {
  const srv = server();
  const a = await Store.open(memoryPersist());
  const c = createSyncClient(a, await registerWithSecret('http://x', SECRET, 'pc', srv.fetchImpl), srv.fetchImpl);
  createTodo(a, { title: 'offline' });
  srv.setDown(true);
  await c.syncNow();
  expect(c.status).toBe('offline');
  expect(a.pending).toHaveLength(1);
  srv.setDown(false);
  await c.syncNow();
  expect(c.status).toBe('idle');
  expect(a.pending).toHaveLength(0);
});
test('401 clears the connection and reports error', async () => {
  const srv = server();
  const a = await Store.open(memoryPersist());
  let cleared = false;
  const c = createSyncClient(a, { server: 'http://x', token: 'bogus', deviceId: 'd' }, srv.fetchImpl, () => { cleared = true; });
  await c.syncNow();
  expect(c.status).toBe('error');
  expect(cleared).toBe(true);
});
test('edits made while a sync is in flight are not lost', async () => {
  const srv = server();
  const a = await Store.open(memoryPersist());
  const c = createSyncClient(a, await registerWithSecret('http://x', SECRET, 'pc', srv.fetchImpl), srv.fetchImpl);
  createTodo(a, { title: 'one' });
  const p = c.syncNow();
  createTodo(a, { title: 'two' });
  await p;
  expect(a.pending).toHaveLength(1);
  await c.syncNow();
  expect(a.pending).toHaveLength(0);
});

describe('reset after the server log was compacted or restored', () => {
  const conn = { server: 'http://x', token: 't', deviceId: 'd' };
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const serverTodo = { kind: 'put' as const, collection: 'todos' as const, id: 'r1', hlc: '000000000000005-00000-S',
    fields: { title: '서버', notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [], status: 'open', order: 'a0', links: [] } };

  test('a stale device is reset and keeps its pending ops', async () => {
    const a = await Store.open(memoryPersist());
    a.receive([{ ...serverTodo, id: 'zombie' }], 3);
    const mine = createTodo(a, { title: '보내지 않은 편집' });
    const calls: { path: string; body?: { since: number; ops: Op[]; epoch?: string } }[] = [];
    let syncs = 0;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path, body });
      if (path === '/api/state') return json({ seq: 40, replica: applyOp(emptyReplica(), serverTodo), epoch: 'e2' });
      if (syncs++ === 0) return json({ reset: true });
      return json({ seq: 41, ops: [], more: false, epoch: 'e2' });
    }) as typeof fetch;
    const c = createSyncClient(a, conn, fetchImpl);
    await c.syncNow();
    expect(c.status).toBe('idle');
    expect(calls.map((x) => x.path)).toEqual(['/api/sync', '/api/state', '/api/sync']);
    // No epoch yet, but the key is sent: the server tells this app (which can reset) from an older one.
    expect(calls[0]!.body).toHaveProperty('epoch', null);
    expect(calls[2]!.body!.since).toBe(40);
    expect(calls[2]!.body!.epoch).toBe('e2');
    expect(calls[2]!.body!.ops.map((o) => o.id)).toEqual([mine]);
    expect(a.pending).toEqual([]);
    expect(a.replica.state.todos.map((t) => t.id).sort()).toEqual([mine, 'r1'].sort());
    await c.syncNow();
    expect(calls[3]!.body!.epoch).toBe('e2');
  });

  test('a server that keeps answering reset does not loop forever', async () => {
    const a = await Store.open(memoryPersist());
    createTodo(a, { title: 'x' });
    let count = 0;
    const fetchImpl = (async (url: string) => {
      count++;
      if (new URL(url).pathname === '/api/state') return json({ seq: 1, replica: emptyReplica(), epoch: 'e' });
      return json({ reset: true });
    }) as typeof fetch;
    const c = createSyncClient(a, conn, fetchImpl);
    await c.syncNow();
    expect(c.status).toBe('offline');
    expect(count).toBeLessThanOrEqual(4);
    expect(a.pending).toHaveLength(1);
  });

  test('a device without an epoch, ahead of a wiped server, is reset by the real server and keeps its edit', async () => {
    const db = openDb(':memory:');
    const app = createApp({ db, adminSecret: SECRET, now: Date.now });
    const fetchImpl = (async (url: string, init?: RequestInit) => app.request(new URL(url).pathname, init)) as typeof fetch;
    const a = await Store.open(memoryPersist());
    a.receive([], 7); // synced with an older server, before epochs existed
    const c = createSyncClient(a, await registerWithSecret('http://x', SECRET, 'pc', fetchImpl), fetchImpl);
    createTodo(a, { title: '남길 편집' });
    await c.syncNow();
    expect(c.status).toBe('idle');
    expect(a.pending).toEqual([]);
    expect(a.epoch).toBe(db.kvGet('sync_epoch'));
    expect(a.replica.state.todos.map((t) => t.title)).toEqual(['남길 편집']);
  });

  test('after a restore changes the epoch, the device resyncs and its edit reaches the server', async () => {
    const db = openDb(':memory:');
    const app = createApp({ db, adminSecret: SECRET, now: Date.now });
    const fetchImpl = (async (url: string, init?: RequestInit) => app.request(new URL(url).pathname, init)) as typeof fetch;
    const a = await Store.open(memoryPersist());
    const c = createSyncClient(a, await registerWithSecret('http://x', SECRET, 'pc', fetchImpl), fetchImpl);
    createTodo(a, { title: '처음' });
    await c.syncNow();
    expect(a.epoch).toBeTruthy();
    db.kvSet('sync_epoch', 'restored');
    createTodo(a, { title: '복원 뒤' });
    await c.syncNow();
    expect(c.status).toBe('idle');
    expect(a.epoch).toBe('restored');
    expect(a.pending).toEqual([]);
    const state = (await (await fetchImpl('http://x/api/state', { headers: { authorization: `Bearer ${(await registerWithSecret('http://x', SECRET, 'x', fetchImpl)).token}` } })).json()) as { replica: { state: { todos: { title: string }[] } } };
    expect(state.replica.state.todos.map((t) => t.title).sort()).toEqual(['복원 뒤', '처음'].sort());
  });
});

test('a long-running device prunes old tombstones after a sync', async () => {
  const DAY = 86_400_000;
  let now = 10 * DAY;
  const a = await Store.open(memoryPersist(), () => now);
  a.receive([{ kind: 'del', collection: 'external', id: 'o:1', hlc: `${String(10 * DAY).padStart(15, '0')}-00000-S` }], 1);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const fetchImpl = (async () => json({ seq: 1, ops: [], more: false, epoch: 'e' })) as typeof fetch;
  const c = createSyncClient(a, { server: 'http://x', token: 't', deviceId: 'd' }, fetchImpl);
  await c.syncNow();
  expect(a.replica.meta['external:o:1']?.deleted).toBeDefined();
  now = 41 * DAY;
  await c.syncNow();
  expect(a.replica.meta['external:o:1']).toBeUndefined();
});

test('a reset does not revive a row the server forgot, and keeps a brand-new to-do', async () => {
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const row = { kind: 'put' as const, collection: 'todos' as const, id: 'gone', hlc: '000000000000005-00000-S',
    fields: { title: '지워짐', notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [], status: 'open', order: 'a0', links: [] } };
  const a = await Store.open(memoryPersist());
  a.receive([row], 3);
  updateTodo(a, 'gone', { title: '고침' });
  const fresh = createTodo(a, { title: '새 할 일' });
  const sent: Op[][] = [];
  let syncs = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (new URL(url).pathname === '/api/state') return json({ seq: 40, replica: emptyReplica(), epoch: 'e' });
    if (syncs++ === 0) return json({ reset: true });
    sent.push(JSON.parse(String(init!.body)).ops);
    return json({ seq: 41, ops: [], more: false, epoch: 'e' });
  }) as typeof fetch;
  const c = createSyncClient(a, { server: 'http://x', token: 't', deviceId: 'd' }, fetchImpl);
  await c.syncNow();
  expect(sent[0]!.map((o) => o.id)).toEqual([fresh]);
  expect(a.replica.state.todos.map((t) => t.id)).toEqual([fresh]);
  expect(a.replica.meta['todos:gone']).toBeUndefined();
  expect(a.pending).toEqual([]);
});
