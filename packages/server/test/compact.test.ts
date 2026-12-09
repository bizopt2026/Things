import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { compactLog } from '../src/compact';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const hlc = (ms: number, dev = 'A') => `${String(ms).padStart(15, '0')}-00000-${dev}`;
const put = (id: string, title: string, ms: number) => ({ kind: 'put' as const, collection: 'todos' as const, id, fields: { title }, hlc: hlc(ms) });
const del = (id: string, ms: number) => ({ kind: 'del' as const, collection: 'todos' as const, id, hlc: hlc(ms) });

function setup() {
  const db = openDb(':memory:');
  const hub = createHub(db);
  const app = createApp({ db, hub, adminSecret: 'secret', now: () => NOW });
  const call = async (path: string, body?: unknown, token?: string, method = 'POST') => {
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return (await res.json()) as Record<string, unknown>;
  };
  const register = async (name = 'pc') => (await call('/api/devices', { name, secret: 'secret' })) as { deviceId: string; token: string };
  return { db, hub, app, call, register };
}
const opIds = (db: ReturnType<typeof openDb>) => db.opsSince(0, 1000).map((r) => `${r.op.kind}:${r.op.id}`);

test('compacts ops of rows deleted over 60 days ago and keeps newer ones', () => {
  const { db, hub } = setup();
  hub.append('d', [put('old', 'a', NOW - 90 * DAY), del('old', NOW - 61 * DAY)]);
  hub.append('d', [put('recent', 'b', NOW - 90 * DAY), del('recent', NOW - 10 * DAY)]);
  hub.append('d', [put('alive', 'c', NOW - 90 * DAY)]);
  const r = compactLog(db, hub, NOW);
  expect(r).toEqual({ removedOps: 2, prunedTombstones: 1 });
  expect(opIds(db)).toEqual(['put:recent', 'del:recent', 'put:alive']);
  expect(hub.replica().meta['todos:old']).toBeUndefined();
  expect(hub.replica().meta['todos:recent']?.deleted).toBe(hlc(NOW - 10 * DAY));
  expect(hub.replica().state.todos.map((t) => t.id)).toEqual(['alive']);
  expect(db.kvGet('compacted_through')).toBe('2');
  // Nothing old left: a second run changes nothing and keeps the mark.
  expect(compactLog(db, hub, NOW)).toEqual({ removedOps: 0, prunedTombstones: 0 });
  expect(db.kvGet('compacted_through')).toBe('2');
  // A rebuilt hub agrees with the compacted one.
  expect(createHub(db).replica()).toEqual(hub.replica());
});

test('a put for a tombstoned row is not logged', () => {
  const { db, hub } = setup();
  hub.append('d', [put('x', 'a', NOW - 5 * DAY), del('x', NOW - 4 * DAY)]);
  const seen: number[] = [];
  hub.subscribe((s) => seen.push(s));
  expect(hub.append('d', [put('x', 'again', NOW)])).toBe(2);
  expect(opIds(db)).toEqual(['put:x', 'del:x']);
  expect(seen).toEqual([]);
  // A put after a delete in the same batch is dropped too; other ops in the batch are kept.
  hub.append('d', [put('y', 'a', NOW), del('y', NOW + 1), put('y', 'b', NOW + 2), put('z', 'c', NOW)]);
  expect(opIds(db)).toEqual(['put:x', 'del:x', 'put:y', 'del:y', 'put:z']);
});

test('lastSeq does not go back after compaction', () => {
  const { db, hub } = setup();
  hub.append('d', [put('old', 'a', NOW - 90 * DAY), del('old', NOW - 61 * DAY)]);
  expect(db.lastSeq()).toBe(2);
  compactLog(db, hub, NOW);
  expect(db.opsSince(0, 10)).toEqual([]);
  expect(db.lastSeq()).toBe(2);
  expect(hub.append('d', [put('n', 'new', NOW)])).toBe(3);
});

test('sync with since before compacted_through answers reset', async () => {
  const { db, hub, call, register } = setup();
  const a = await register();
  hub.append('d', [put('old', 'a', NOW - 90 * DAY), del('old', NOW - 61 * DAY), put('keep', 'k', NOW - 90 * DAY)]);
  compactLog(db, hub, NOW);
  expect(await call('/api/sync', { since: 1, ops: [put('p', 'pending', NOW)], epoch: null }, a.token)).toEqual({ reset: true });
  // The stale device's ops are not taken: it resends them after resetting.
  expect(opIds(db)).toEqual(['put:keep']);
  // At or after the mark the device syncs normally.
  const ok = await call('/api/sync', { since: 2, ops: [] }, a.token);
  expect(ok.reset).toBeUndefined();
  expect(ok.ops).toEqual([put('keep', 'k', NOW - 90 * DAY)]);
});

test('a client that sends no epoch key (older app) gets an error, not a reset it would mistake for an ack', async () => {
  const { db, hub, app, call, register } = setup();
  const a = await register();
  hub.append('d', [put('old', 'a', NOW - 90 * DAY), del('old', NOW - 61 * DAY), put('keep', 'k', NOW - 90 * DAY)]);
  compactLog(db, hub, NOW);
  const res = await app.request('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}` },
    body: JSON.stringify({ since: 1, ops: [put('p', 'pending', NOW)] }) });
  expect(res.status).toBe(409);
  expect(opIds(db)).toEqual(['put:keep']);
  // Without a reset to give, an old client still syncs normally.
  const ok = await call('/api/sync', { since: 2, ops: [] }, a.token);
  expect(ok.reset).toBeUndefined();
  // A non-string epoch other than null is still refused.
  const bad = await app.request('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}` },
    body: JSON.stringify({ since: 2, ops: [], epoch: 5 }) });
  expect(bad.status).toBe(400);
});

test('sync with a different epoch answers reset', async () => {
  const { db, call, register } = setup();
  const a = await register();
  const first = await call('/api/sync', { since: 0, ops: [] }, a.token);
  expect(typeof first.epoch).toBe('string');
  expect(first.epoch).toBe(db.kvGet('sync_epoch'));
  const same = await call('/api/sync', { since: 0, ops: [], epoch: first.epoch }, a.token);
  expect(same.reset).toBeUndefined();
  expect(same.epoch).toBe(first.epoch);
  expect(await call('/api/sync', { since: 0, ops: [put('p', 'x', NOW)], epoch: 'other' }, a.token)).toEqual({ reset: true });
  expect(opIds(db)).toEqual([]);
  // The state a device resets from carries the epoch to keep.
  const state = await call('/api/state', undefined, a.token, 'GET');
  expect(state.epoch).toBe(first.epoch);
});

test('a fresh device (since 0) gets the compacted log without reset', async () => {
  const { db, hub, call, register } = setup();
  const a = await register();
  hub.append('d', [put('old', 'a', NOW - 90 * DAY), del('old', NOW - 61 * DAY), put('keep', 'k', NOW - 90 * DAY)]);
  compactLog(db, hub, NOW);
  const r = await call('/api/sync', { since: 0, ops: [] }, a.token);
  expect(r.reset).toBeUndefined();
  expect(r.ops).toEqual([put('keep', 'k', NOW - 90 * DAY)]);
  expect(r.seq).toBe(3);
});

test('a put arriving in a sync for a tombstoned row still answers normally', async () => {
  const { hub, call, register } = setup();
  const a = await register();
  hub.append('d', [put('x', 'a', NOW - 5 * DAY), del('x', NOW - 4 * DAY)]);
  const r = await call('/api/sync', { since: 2, ops: [put('x', 'again', NOW)] }, a.token);
  expect(r).toMatchObject({ seq: 2, ops: [], more: false });
});

test('compaction matches ids that contain a colon', () => {
  const { db, hub } = setup();
  const ext = (id: string, ms: number, kind: 'put' | 'del') => (kind === 'put'
    ? { kind, collection: 'external' as const, id, fields: { title: 'e' }, hlc: hlc(ms) }
    : { kind, collection: 'external' as const, id, hlc: hlc(ms) });
  hub.append('d', [ext('o:abc', NOW - 90 * DAY, 'put'), ext('o:abc', NOW - 61 * DAY, 'del'), ext('o:abcd', NOW - 90 * DAY, 'put')]);
  expect(compactLog(db, hub, NOW)).toEqual({ removedOps: 2, prunedTombstones: 1 });
  expect(opIds(db)).toEqual(['put:o:abcd']);
  expect(db.kvGet('compacted_through')).toBe('2');
});

test('compaction of many rows runs in one pass', () => {
  const { db, hub } = setup();
  const ops = [];
  for (let i = 0; i < 3000; i++) {
    for (let j = 0; j < 9; j++) ops.push(put(`r${i}`, `v${j}`, NOW - 90 * DAY + j));
    ops.push(del(`r${i}`, NOW - 61 * DAY));
  }
  hub.append('d', ops);
  const t = performance.now();
  expect(compactLog(db, hub, NOW)).toEqual({ removedOps: 30_000, prunedTombstones: 3000 });
  expect(performance.now() - t).toBeLessThan(2000);
  expect(db.opsSince(0, 10)).toEqual([]);
  expect(db.kvGet('compacted_through')).toBe('30000');
});

test('a device ahead of the server (wiped database) answers reset', async () => {
  const { hub, call, register } = setup();
  const a = await register();
  hub.append('d', [put('k', 'k', NOW)]);
  expect(await call('/api/sync', { since: 5, ops: [], epoch: null }, a.token)).toEqual({ reset: true });
  expect((await call('/api/sync', { since: 1, ops: [] }, a.token)).reset).toBeUndefined();
});
