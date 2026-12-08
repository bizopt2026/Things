import { WebSocket } from 'ws';
import { serve } from '@hono/node-server';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { attachWs } from '../src/ws';
import { registerDevice } from '../src/auth';

test('websocket client is told when ops arrive; bad token is refused', async () => {
  const db = openDb(':memory:');
  const hub = createHub(db);
  const app = createApp({ db, hub, adminSecret: 's', now: Date.now });
  const server = serve({ fetch: app.fetch, port: 0 });
  attachWs(server as never, db, hub);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const { token } = registerDevice(db, 'x', Date.now());

  const bad = new WebSocket(`ws://localhost:${port}/api/ws?token=nope`);
  const badResult = await new Promise((r) => { bad.on('error', () => r('error')); bad.on('unexpected-response', () => r('refused')); });
  expect(badResult).toBe('refused');

  const ws = new WebSocket(`ws://localhost:${port}/api/ws?token=${token}`);
  await new Promise((r) => ws.on('open', r));
  const msg = new Promise<string>((r) => ws.on('message', (d) => r(String(d))));
  hub.append('d', [{ kind: 'put', collection: 'todos', id: 't', fields: { title: 'x' }, hlc: '000000000000001-00000-A' }]);
  expect(JSON.parse(await msg)).toEqual({ type: 'changed', seq: 1 });
  ws.close(); server.close();
});

test('revoking a device closes its websocket', async () => {
  const { revokeDevice } = await import('../src/auth');
  const db = openDb(':memory:'); const hub = createHub(db);
  const app = createApp({ db, hub, adminSecret: 's', now: Date.now });
  const server = serve({ fetch: app.fetch, port: 0 });
  attachWs(server as never, db, hub);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const { token, deviceId } = registerDevice(db, 'x', Date.now());
  const ws = new WebSocket(`ws://localhost:${port}/api/ws?token=${token}`);
  await new Promise((r) => ws.on('open', r));
  const closed = new Promise((r) => ws.on('close', r));
  revokeDevice(db, deviceId);
  await closed;
  server.close();
});
