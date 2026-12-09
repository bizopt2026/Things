import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { createApp } from '../src/app';
import { syncEpoch } from '../src/compact';
import { backupToBucket, restoreFromBucket, type Bucket } from '../src/cloudBackup';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const hlc = (ms: number, dev = 'A') => `${String(ms).padStart(15, '0')}-00000-${dev}`;
const put = (id: string, title: string, ms = NOW) => ({ kind: 'put' as const, collection: 'todos' as const, id, fields: { title }, hlc: hlc(ms) });

function memBucket() {
  const files = new Map<string, string>();
  const bucket: Bucket = {
    async put(key, body) { files.set(key, body); },
    async get(key) { return files.get(key) ?? null; },
    async list(prefix) { return [...files.keys()].filter((k) => k.startsWith(prefix)); },
    async delete(keys) { for (const k of keys) files.delete(k); },
  };
  return { files, bucket };
}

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
  return { db, hub, call, register };
}
const titles = (hub: ReturnType<typeof createHub>) => hub.replica().state.todos.map((t) => t.title).sort();

test('writes one backup per UTC day and keeps seven', async () => {
  const { db, hub } = setup();
  const { files, bucket } = memBucket();
  hub.append('d', [put('a', 'one')]);
  const day0 = new Date(Date.UTC(2026, 11, 1, 23, 30));
  expect(await backupToBucket(db, hub, bucket, day0)).toBe('backups/todo-2026-12-01.json');
  // Same UTC day: nothing new.
  expect(await backupToBucket(db, hub, bucket, new Date(Date.UTC(2026, 11, 1, 23, 59)))).toBeNull();
  expect(files.size).toBe(1);
  for (let i = 1; i <= 8; i++) {
    hub.append('d', [put(`t${i}`, `day ${i}`)]);
    expect(await backupToBucket(db, hub, bucket, new Date(day0.getTime() + i * DAY))).toBe(`backups/todo-2026-12-${String(1 + i).padStart(2, '0')}.json`);
  }
  expect([...files.keys()].sort()).toEqual(['03', '04', '05', '06', '07', '08', '09'].map((d) => `backups/todo-2026-12-${d}.json`));
  const last = JSON.parse(files.get('backups/todo-2026-12-09.json')!);
  expect(last).toEqual({ version: 1, seq: db.lastSeq(), replica: hub.replica() });
  // Other files in the bucket are left alone.
  files.set('backups/notes.txt', 'x');
  files.set('other/todo-2020-01-01.json', 'x');
  await backupToBucket(db, hub, bucket, new Date(day0.getTime() + 9 * DAY));
  expect(files.has('backups/notes.txt')).toBe(true);
  expect(files.has('other/todo-2020-01-01.json')).toBe(true);
  expect(files.has('backups/todo-2026-12-03.json')).toBe(false);
});

test('backup leaves tokens out', async () => {
  const { db, hub } = setup();
  const { files, bucket } = memBucket();
  db.kvSet('outlook.refresh_token', 'OUTLOOK-SECRET');
  db.kvSet('kakao.refresh_token', 'KAKAO-SECRET');
  hub.append('d', [put('a', 'one')]);
  const key = (await backupToBucket(db, hub, bucket, new Date(NOW)))!;
  const body = files.get(key)!;
  expect(body).not.toMatch(/SECRET/);
  expect(Object.keys(JSON.parse(body)).sort()).toEqual(['replica', 'seq', 'version']);
});

test('restore replaces state, keeps seq increasing and changes the epoch', async () => {
  const { db, hub, call, register } = setup();
  const { bucket } = memBucket();
  const a = await register();
  db.kvSet('kakao.refresh_token', 'KEEP');
  hub.append('d', [put('a', 'backed up')]);
  const key = (await backupToBucket(db, hub, bucket, new Date(NOW)))!;
  hub.append('d', [put('b', 'after backup'), put('c', 'after backup too')]);
  const epochBefore = syncEpoch(db);
  const seqBefore = db.lastSeq();
  // A device that synced everything before the restore.
  const synced = await call('/api/sync', { since: 0, ops: [], epoch: epochBefore }, a.token);
  expect(synced.seq).toBe(seqBefore);

  expect(await restoreFromBucket(db, hub, bucket, key)).toEqual({ seq: db.lastSeq() });
  expect(titles(hub)).toEqual(['backed up']);
  expect(db.opsSince(0, 100)).toEqual([]);
  expect(db.lastSeq()).toBeGreaterThan(seqBefore);
  expect(syncEpoch(db)).not.toBe(epochBefore);
  // Tokens and devices are not part of the backup and survive the restore.
  expect(db.kvGet('kakao.refresh_token')).toBe('KEEP');
  // The log no longer holds the state: a hub rebuilt from it alone starts empty, so the caller must persist the
  // restored replica as its snapshot (the Worker does, G2).
  expect(createHub(db).replica().state.todos).toEqual([]);

  // The up-to-date device and a fresh device both reset and get the restored state.
  expect(await call('/api/sync', { since: seqBefore, ops: [], epoch: epochBefore }, a.token)).toEqual({ reset: true });
  expect(await call('/api/sync', { since: 0, ops: [], epoch: null }, a.token)).toEqual({ reset: true });
  // Devices without an epoch (never synced since epochs shipped) are reset too, at any pre-restore since,
  // including exactly the last seq handed out before the restore.
  for (const since of [1, seqBefore - 1, seqBefore]) {
    expect(await call('/api/sync', { since, ops: [put('p', 'pending')], epoch: null }, a.token)).toEqual({ reset: true });
  }
  expect(titles(hub)).toEqual(['backed up']);
  const st =await call('/api/state', undefined, a.token, 'GET') as { seq: number; replica: { state: { todos: { title: string }[] } }; epoch: string };
  expect(st.replica.state.todos.map((t) => t.title)).toEqual(['backed up']);
  expect(st.seq).toBe(db.lastSeq());
  expect(st.epoch).toBe(syncEpoch(db));
  // After resetting, the device syncs normally and new ops get higher seqs.
  const ok = await call('/api/sync', { since: st.seq, ops: [put('n', 'new')], epoch: st.epoch }, a.token);
  expect(ok.reset).toBeUndefined();
  expect(ok.seq).toBeGreaterThan(st.seq);
  expect(titles(hub)).toEqual(['backed up', 'new']);
  // A device resetting later gets the restored state plus what came after, and is not reset again.
  const st2 = await call('/api/state', undefined, a.token, 'GET') as { seq: number };
  expect((await call('/api/sync', { since: st2.seq, ops: [] }, a.token)).reset).toBeUndefined();
});

test('restore into an empty server still makes fresh devices reset', async () => {
  const src = setup();
  const { bucket } = memBucket();
  src.hub.append('d', [put('a', 'one')]);
  const key = (await backupToBucket(src.db, src.hub, bucket, new Date(NOW)))!;
  const { db, hub, call, register } = setup();
  const a = await register();
  await restoreFromBucket(db, hub, bucket, key);
  expect(db.lastSeq()).toBeGreaterThan(0);
  expect(await call('/api/sync', { since: 0, ops: [], epoch: null }, a.token)).toEqual({ reset: true });
});

test('restore rejects a file that is not a backup', async () => {
  const { db, hub } = setup();
  const { files, bucket } = memBucket();
  hub.append('d', [put('a', 'keep me')]);
  const epoch = syncEpoch(db);
  const good = JSON.parse(JSON.stringify({ version: 1, seq: 1, replica: hub.replica() }));
  const bad: Record<string, string> = {
    'backups/todo-2026-01-01.json': 'not json',
    'backups/todo-2026-01-02.json': JSON.stringify({ ...good, version: 2 }),
    'backups/todo-2026-01-03.json': JSON.stringify({ ...good, seq: -1 }),
    'backups/todo-2026-01-04.json': JSON.stringify({ ...good, replica: { state: {}, meta: {} } }),
    'backups/todo-2026-01-05.json': JSON.stringify({ ...good, replica: { ...good.replica, meta: { 'todos:a': { fields: { title: 'nope' } } } } }),
    'backups/todo-2026-01-06.json': JSON.stringify({ ...good, replica: { ...good.replica, state: { ...good.replica.state, todos: [{ title: 'no id' }] } } }),
    'backups/todo-2026-01-07.json': JSON.stringify([]),
  };
  for (const [k, v] of Object.entries(bad)) files.set(k, v);
  files.set('elsewhere/todo-2026-01-08.json', JSON.stringify(good));
  for (const k of [...Object.keys(bad), 'backups/missing.json', 'elsewhere/todo-2026-01-08.json']) {
    await expect(restoreFromBucket(db, hub, bucket, k)).rejects.toThrow();
  }
  // Nothing was touched.
  expect(titles(hub)).toEqual(['keep me']);
  expect(db.opsSince(0, 10).length).toBe(1);
  expect(syncEpoch(db)).toBe(epoch);
});

test('restore persists the replica in the same transaction, and a failing persist changes nothing', async () => {
  const { db, hub } = setup();
  const { bucket } = memBucket();
  hub.append('d', [put('a', 'backed up')]);
  const key = (await backupToBucket(db, hub, bucket, new Date(NOW)))!;
  hub.append('d', [put('b', 'after backup')]);
  const epochBefore = syncEpoch(db);
  const seqBefore = db.lastSeq();

  // A persist that fails rolls the whole restore back: log, epoch and state are as before.
  await expect(restoreFromBucket(db, hub, bucket, key, () => { db.kvSet('snap', 'half'); throw new Error('disk full'); })).rejects.toThrow('disk full');
  expect(db.kvGet('snap')).toBeUndefined();
  expect(syncEpoch(db)).toBe(epochBefore);
  expect(db.lastSeq()).toBe(seqBefore);
  expect(db.opsSince(0, 100)).toHaveLength(2);
  expect(titles(hub)).toEqual(['after backup', 'backed up']);

  // A persist that succeeds sees the restored replica and the new seq, with the log already cleared.
  let seen: { titles: string[]; seq: number; ops: number } | undefined;
  const { seq } = await restoreFromBucket(db, hub, bucket, key, (replica, s) => {
    db.kvSet('snap', JSON.stringify(replica));
    seen = { titles: replica.state.todos.map((t) => t.title as string), seq: s, ops: db.opsSince(0, 100).length };
  });
  expect(seen).toEqual({ titles: ['backed up'], seq, ops: 0 });
  expect(JSON.parse(db.kvGet('snap')!)).toEqual(hub.replica());
});
