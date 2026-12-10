import 'fake-indexeddb/auto';
import { Store, memoryPersist, idbPersist } from '../src/store/store';
import { createTodo, updateTodo, completeTodo, setDeadline, createEvent, deleteEvent, deleteTodo } from '../src/store/actions';
import type { Persist, Saved } from '../src/store/store';
import { applyOps, emptyReplica, newClock } from '@todo/core';

const persist = () => memoryPersist();

test('commit applies locally, queues op, persists; reopen restores replica, pending and clock', async () => {
  const p = persist();
  const s = await Store.open(p, () => 1000);
  const id = createTodo(s, { title: '우유' });
  await s.flush();
  expect(s.replica.state.todos.map((t) => t.title)).toEqual(['우유']);
  expect(s.pending).toHaveLength(1);
  const s2 = await Store.open(p, () => 2000);
  expect(s2.replica.state.todos[0]!.id).toBe(id);
  expect(s2.pending).toHaveLength(1);
  expect(s2.deviceId).toBe(s.deviceId);
  updateTodo(s2, id, { title: '두유' });
  expect(s2.pending[1]!.hlc > s2.pending[0]!.hlc).toBe(true);
});
test('undo reverts a title edit and a create', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: 'a' });
  updateTodo(s, id, { title: 'b' }, '제목 변경');
  expect(s.undo()).toBe('제목 변경');
  expect(s.replica.state.todos[0]!.title).toBe('a');
  s.undo();
  expect(s.replica.state.todos.filter((t) => !t.trashedAt)).toEqual([]);
  expect(s.undo()).toBeNull();
});
test('redo re-applies an undone change', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: 'a' });
  updateTodo(s, id, { title: 'b' });
  s.undo();
  s.redo();
  expect(s.replica.state.todos[0]!.title).toBe('b');
});
test('receive applies remote ops and advances seq; acked trims pending', async () => {
  const s = await Store.open(persist());
  createTodo(s, { title: 'mine' });
  s.receive([{ kind: 'put', collection: 'todos', id: 'r1', fields: { title: 'remote' }, hlc: '000000000000005-00000-X' }], 7);
  expect(s.seq).toBe(7);
  expect(s.replica.state.todos.map((t) => t.title).sort()).toEqual(['mine', 'remote']);
  s.acked(s.pending.slice(0, 1));
  expect(s.pending).toEqual([]);
});
test('completeTodo on a weekly repeating todo creates the next occurrence with anchorDate kept', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: '주간 보고', when: { kind: 'date', date: '2026-12-07', evening: false },
    repeat: { mode: 'schedule', freq: 'weekly', interval: 1, anchorDate: '2026-12-07' } });
  completeTodo(s, id, 'Asia/Seoul');
  const todos = s.replica.state.todos;
  expect(todos).toHaveLength(2);
  const next = todos.find((t) => t.id !== id)!;
  expect(next).toMatchObject({ title: '주간 보고', status: 'open', when: { kind: 'date', date: '2026-12-14' } });
  expect(next.repeat).toMatchObject({ anchorDate: '2026-12-07' });
  expect(todos.find((t) => t.id === id)!.repeat).toBeUndefined();
});
test('setDeadline with a time adds a reminder one hour before', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: 'x' });
  setDeadline(s, id, { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' });
  expect(s.replica.state.todos[0]!.reminders).toEqual(['2026-12-11T14:00:00+09:00[Asia/Seoul]']);
});
test('createTodo between two rows gets an order key between them', async () => {
  const s = await Store.open(persist());
  const a = createTodo(s, { title: 'a' });
  const c = createTodo(s, { title: 'c' }, { after: a });
  const b = createTodo(s, { title: 'b' }, { after: a, before: c });
  const order = [...s.replica.state.todos].sort((x, y) => (x.order < y.order ? -1 : 1)).map((t) => t.id);
  expect(order).toEqual([a, b, c]);
});

const live = (s: Store) => s.replica.state.todos.filter((t) => !t.trashedAt).map((t) => t.title).sort();
test('create, undo, redo brings the todo back', async () => {
  const s = await Store.open(persist());
  createTodo(s, { title: 'a' });
  s.undo();
  expect(live(s)).toEqual([]);
  s.redo();
  expect(live(s)).toEqual(['a']);
});
test('completing a repeating todo, undo, redo keeps the next occurrence', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: '주간', when: { kind: 'date', date: '2026-12-07', evening: false },
    repeat: { mode: 'schedule', freq: 'weekly', interval: 1, anchorDate: '2026-12-07' } });
  completeTodo(s, id, 'Asia/Seoul');
  s.undo();
  expect(live(s)).toEqual(['주간']);
  s.redo();
  expect(live(s)).toEqual(['주간', '주간']);
  expect(s.replica.state.todos.filter((t) => !t.trashedAt && t.status === 'open')).toHaveLength(1);
});
test('deleting an event can be undone', async () => {
  const s = await Store.open(persist());
  const id = createEvent(s, { title: '치과', start: '2026-12-07T14:00:00+09:00[Asia/Seoul]', end: '2026-12-07T15:00:00+09:00[Asia/Seoul]',
    allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto' });
  deleteEvent(s, id);
  expect(s.replica.state.events.filter((e) => !e.trashedAt)).toEqual([]);
  s.undo();
  expect(s.replica.state.events.filter((e) => !e.trashedAt).map((e) => e.id)).toEqual([id]);
});
test('a permanent delete is not put on the undo stack', async () => {
  const s = await Store.open(persist());
  const id = createTodo(s, { title: '' });
  deleteTodo(s, id);
  expect(s.undo()).toBe('할 일 추가');
});
test('a failed save does not stop later saves', async () => {
  const inner = memoryPersist();
  let fail = true;
  const p: Persist = { load: () => inner.load(), save: async (x: Saved) => { if (fail) { fail = false; throw new Error('quota'); } await inner.save(x); } };
  const s = await Store.open(p);
  createTodo(s, { title: 'a' });
  await s.flush().catch(() => {});
  createTodo(s, { title: 'b' });
  await s.flush();
  expect((await inner.load())!.replica.state.todos.map((t) => t.title).sort()).toEqual(['a', 'b']);
});
test('two tabs sharing storage keep each other\'s edits and stamp distinct clocks', async () => {
  const p = persist();
  const a = await Store.open(p, () => 1000);
  const b = await Store.open(p, () => 1000);
  createTodo(a, { title: 'from a' });
  createTodo(b, { title: 'from b' });
  expect(a.pending[0]!.hlc).not.toBe(b.pending[0]!.hlc);
  await a.flush();
  await b.flush();
  const disk = (await p.load())!;
  expect(disk.replica.state.todos.map((t) => t.title).sort()).toEqual(['from a', 'from b']);
  expect(disk.pending).toHaveLength(2);
  await a.reloadFromDisk();
  expect(live(a)).toEqual(['from a', 'from b']);
});
test('two tabs flushing at the same moment both land on disk', async () => {
  const p = persist();
  const a = await Store.open(p, () => 1000);
  const b = await Store.open(p, () => 1000);
  createTodo(a, { title: 'a' });
  createTodo(b, { title: 'b' });
  await Promise.all([a.flush(), b.flush()]);
  expect((await p.load())!.replica.state.todos.map((t) => t.title).sort()).toEqual(['a', 'b']);
});

describe('tombstone pruning and rebase', () => {
  const DAY = 86_400_000;
  const hAt = (ms: number) => `${String(ms).padStart(15, '0')}-00000-S`;
  const todo = (id: string, title: string, ms: number) => ({ kind: 'put' as const, collection: 'todos' as const, id,
    fields: { title, notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [], status: 'open', order: 'a0', links: [] }, hlc: hAt(ms) });
  const del = (id: string, ms: number) => ({ kind: 'del' as const, collection: 'todos' as const, id, hlc: hAt(ms) });

  test('open prunes tombstones older than 30 days', async () => {
    const now = 100 * DAY;
    const p = persist();
    const replica = applyOps(emptyReplica(), [todo('old', 'o', DAY), del('old', now - 31 * DAY), todo('recent', 'r', DAY), del('recent', now - 29 * DAY), todo('live', 'l', DAY)]);
    await p.save({ replica, pending: [], clock: newClock('d'), seq: 5, deviceId: 'd' });
    const s = await Store.open(p, () => now);
    expect(s.replica.meta['todos:old']).toBeUndefined();
    expect(s.replica.meta['todos:recent']?.deleted).toBe(hAt(now - 29 * DAY));
    expect(s.replica.meta['todos:live']).toBeDefined();
    // The pruned tombstone does not come back from disk on the next save.
    createTodo(s, { title: 'x' });
    await s.flush();
    expect((await p.load())!.replica.meta['todos:old']).toBeUndefined();
  });

  test('rebase keeps pending edits on top of the server state', async () => {
    const p = persist();
    const s = await Store.open(p, () => 10 * DAY);
    s.receive([todo('zombie', '서버에선 지워짐', DAY)], 3);
    const mine = createTodo(s, { title: '보내지 않은 편집' });
    await s.flush();
    expect(s.canUndo).toBe(true);
    let emitted = 0;
    s.subscribe(() => { emitted++; });
    const server = applyOps(emptyReplica(), [todo('r1', '서버 할 일', 2 * DAY)]);
    s.rebase(server, 50, 'e2');
    expect(emitted).toBeGreaterThan(0);
    expect(s.seq).toBe(50);
    expect(s.epoch).toBe('e2');
    expect(s.pending).toHaveLength(1);
    expect(s.replica.state.todos.map((t) => t.id).sort()).toEqual([mine, 'r1'].sort());
    expect(s.canUndo).toBe(false);
    // The old replica on disk is not merged back in.
    await s.flush();
    const reopened = await Store.open(p, () => 10 * DAY);
    expect(reopened.replica.state.todos.map((t) => t.id).sort()).toEqual([mine, 'r1'].sort());
    expect(reopened.pending).toHaveLength(1);
    expect(reopened.seq).toBe(50);
    expect(reopened.epoch).toBe('e2');
  });

  test('another tab adopts a rebase instead of merging its old replica back', async () => {
    const p = persist();
    const a = await Store.open(p, () => 10 * DAY);
    a.receive([todo('zombie', 'z', DAY)], 3);
    await a.flush();
    const b = await Store.open(p, () => 10 * DAY);
    const fromB = createTodo(b, { title: 'b 탭' });
    await b.flush();
    await a.reloadFromDisk();
    a.rebase(applyOps(emptyReplica(), [todo('r1', 'r', 2 * DAY)]), 50);
    await a.flush();
    await b.reloadFromDisk();
    expect(b.replica.state.todos.map((t) => t.id).sort()).toEqual([fromB, 'r1'].sort());
    expect(b.seq).toBe(50);
    const fromB2 = createTodo(b, { title: 'b 탭 2' });
    await b.flush();
    await a.reloadFromDisk();
    expect(a.replica.state.todos.map((t) => t.id).sort()).toEqual([fromB, fromB2, 'r1'].sort());
    expect(a.pending).toHaveLength(2);
  });

  test('the later of two tabs\' rebases wins in both tabs', async () => {
    const p = persist();
    let now = 10 * DAY;
    const a = await Store.open(p, () => now);
    const b = await Store.open(p, () => now);
    a.rebase(applyOps(emptyReplica(), [todo('fromA', 'a', 2 * DAY)]), 50);
    await a.flush();
    now += 5;
    b.rebase(applyOps(emptyReplica(), [todo('fromB', 'b', 2 * DAY)]), 60);
    await b.flush();
    await a.reloadFromDisk();
    expect(a.replica.state.todos.map((t) => t.id)).toEqual(['fromB']);
    expect(a.seq).toBe(60);
  });
});

test('a save skips reading the disk back when no other tab saved since, and reads it when one did', async () => {
  const inner = memoryPersist();
  let loads = 0;
  const p: Persist = { ...inner, load: () => { loads++; return inner.load(); } };
  const a = await Store.open(p, () => 1000);
  const b = await Store.open(p, () => 1000);
  createTodo(a, { title: 'a1' });
  await a.flush();
  loads = 0;
  createTodo(a, { title: 'a2' });
  await a.flush();
  expect(loads).toBe(0);
  createTodo(b, { title: 'b1' });
  await b.flush(); // b has not saved before: it reads a's save
  expect(loads).toBe(1);
  createTodo(a, { title: 'a3' });
  await a.flush(); // b saved since: a reads and keeps b's to-do
  expect(loads).toBe(2);
  expect((await inner.load())!.replica.state.todos.map((t) => t.title).sort()).toEqual(['a1', 'a2', 'a3', 'b1']);
});

test('idb storage: the version token changes on every save and a second store still merges', async () => {
  const { idbPersist } = await import('../src/store/store');
  const p = idbPersist('todo.version-test');
  const a = await Store.open(p, () => 1000);
  createTodo(a, { title: 'x' });
  await a.flush();
  const v1 = await p.version!();
  createTodo(a, { title: 'y' });
  await a.flush();
  const v2 = await p.version!();
  expect(v1).toBeTruthy();
  expect(v2).not.toBe(v1);
  const b = await Store.open(p, () => 1000);
  createTodo(b, { title: 'z' });
  await b.flush();
  createTodo(a, { title: 'w' });
  await a.flush();
  expect((await p.load())!.replica.state.todos.map((t) => t.title).sort()).toEqual(['w', 'x', 'y', 'z']);
});

describe('idb storage in chunks', () => {
  const titles = (s: Saved | undefined) => s!.replica.state.todos.map((t) => t.title).sort();

  test('round-trips the replica, pending ops and clock', async () => {
    const p = idbPersist('todo.chunks-roundtrip');
    const a = await Store.open(p, () => 1000);
    for (let i = 0; i < 40; i++) createTodo(a, { title: `t${i}` });
    createEvent(a, { title: '회의', start: '2026-12-10T09:00:00+09:00[Asia/Seoul]', end: '2026-12-10T10:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });
    await a.flush();
    const back = (await p.load())!;
    expect(back.replica).toEqual(a.replica);
    expect(back.pending).toEqual(a.pending);
    expect(back.clock).toEqual((a as unknown as { saved: Saved }).saved.clock);
    expect(back.deviceId).toBe(a.deviceId);
  });

  test('a save writes only the chunks that changed', async () => {
    const key = 'todo.chunks-incremental';
    const p = idbPersist(key);
    const a = await Store.open(p, () => 1000);
    const ids = Array.from({ length: 64 }, (_, i) => createTodo(a, { title: `t${i}` }));
    await a.flush();
    const { get, set, keys } = await import('idb-keyval');
    const db = (await import('idb-keyval')).createStore('keyval-store', 'keyval');
    const chunkKeys = (await keys<string>(db)).filter((k) => k.startsWith(`${key}.c.todos.`));
    // Mark every todos chunk; after editing one to-do only its chunk may be rewritten.
    expect(chunkKeys.length).toBe(16);
    for (const k of chunkKeys) await set(k, { ...(await get(k, db)), mark: true }, db);
    updateTodo(a, ids[5]!, { title: 'changed' });
    await a.flush();
    const rewritten: string[] = [];
    for (const k of chunkKeys) if (!(await get(k, db)).mark) rewritten.push(k);
    expect(rewritten).toHaveLength(1);
    expect((await p.load())!.replica.state.todos.find((t) => t.id === ids[5])!.title).toBe('changed');
  });

  test('moves the earlier single-value layout and removes it', async () => {
    const key = 'todo.chunks-legacy';
    const { set, get, createStore } = await import('idb-keyval');
    const db = createStore('keyval-store', 'keyval');
    const old = memoryPersist();
    const s0 = await Store.open(old, () => 1000);
    createTodo(s0, { title: 'old' });
    await s0.flush();
    await set(key, await old.load(), db);
    const p = idbPersist(key);
    const a = await Store.open(p, () => 2000);
    expect(live(a)).toEqual(['old']);
    createTodo(a, { title: 'new' });
    await a.flush();
    expect(await get(key, db)).toBeUndefined();
    expect(titles(await p.load())).toEqual(['new', 'old']);
  });

  test('two tabs: each keeps the other\'s edits across chunked saves', async () => {
    const key = 'todo.chunks-tabs';
    const a = await Store.open(idbPersist(key), () => 1000);
    const b = await Store.open(idbPersist(key), () => 1000);
    createTodo(a, { title: 'a1' }); await a.flush();
    createTodo(b, { title: 'b1' }); await b.flush();
    createTodo(a, { title: 'a2' }); await a.flush();
    createTodo(a, { title: 'a3' }); await a.flush();
    createTodo(b, { title: 'b2' }); await b.flush();
    expect(titles(await idbPersist(key).load())).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
  });

  test('a deleted row leaves its chunk', async () => {
    const p = idbPersist('todo.chunks-delete');
    const a = await Store.open(p, () => 1000);
    const id = createTodo(a, { title: 'gone' }); createTodo(a, { title: 'kept' });
    await a.flush();
    deleteTodo(a, id);
    await a.flush();
    expect(titles(await p.load())).toEqual(['kept']);
    expect((await p.load())!.replica).toEqual(a.replica);
  });
});
