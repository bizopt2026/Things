import { openDb } from '@todo/server/src/nodeDb';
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
