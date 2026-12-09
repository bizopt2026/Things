import { newClock, tick, receive, hlcFloor, isHlc } from '../src/sync/hlc';
import { emptyReplica, applyOp, applyOps, pruneTombstones, CLIENT_TOMBSTONE_DAYS, SERVER_TOMBSTONE_DAYS, type Op } from '../src/sync/replica';

const base = { title: 'a', notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [],
  reminders: [], status: 'open', order: 'a', links: [] };

test('tick is monotonic even when the wall clock goes backwards', () => {
  let c = newClock('A'); let h1: string, h2: string;
  [c, h1] = tick(c, 1000); [c, h2] = tick(c, 500);
  expect(h2 > h1).toBe(true);
});
test('receive adopts a remote stamp from the future so the next tick sorts after it', () => {
  let a = newClock('A'); let b = newClock('B'); let ha: string, hb: string;
  [a, ha] = tick(a, 10_000_000);
  b = receive(b, ha, 1000);
  [b, hb] = tick(b, 1000);
  expect(hb > ha).toBe(true);
});
const put = (id: string, fields: Record<string, unknown>, hlc: string): Op => ({ kind: 'put', collection: 'todos', id, fields, hlc });
const h = (ms: number, dev = 'A') => `${String(ms).padStart(15, '0')}-00000-${dev}`;

test('concurrent edits to different fields both survive', () => {
  const r = applyOps(emptyReplica(), [put('t', base, h(1)), put('t', { title: 'A title' }, h(2, 'A')), put('t', { when: { kind: 'someday' } }, h(2, 'B'))]);
  expect(r.state.todos[0]).toMatchObject({ id: 't', title: 'A title', when: { kind: 'someday' } });
});
test('same field: later HLC wins regardless of apply order', () => {
  const ops = [put('t', base, h(1)), put('t', { title: 'x' }, h(3)), put('t', { title: 'y' }, h(2, 'B'))];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const results = perms.map((p) => JSON.stringify(applyOps(emptyReplica(), p.map((i) => ops[i]!)).state));
  expect(new Set(results).size).toBe(1);
  expect(applyOps(emptyReplica(), ops).state.todos[0]!.title).toBe('x');
});
test('delete beats earlier put and later put does not resurrect', () => {
  const del: Op = { kind: 'del', collection: 'todos', id: 't', hlc: h(5) };
  const r1 = applyOps(emptyReplica(), [put('t', base, h(1)), del, put('t', { title: 'late' }, h(9))]);
  const r2 = applyOps(emptyReplica(), [put('t', { title: 'late' }, h(9)), del, put('t', base, h(1))]);
  expect(r1.state.todos).toEqual([]);
  expect(r2.state.todos).toEqual([]);
});
test('applying an op twice equals applying once', () => {
  const o = put('t', base, h(1));
  expect(applyOps(emptyReplica(), [o, o])).toEqual(applyOp(emptyReplica(), o));
});
test('applyOp does not mutate its input', () => {
  const r = applyOp(emptyReplica(), put('t', base, h(1)));
  const snap = JSON.stringify(r);
  applyOp(r, put('t', { title: 'z' }, h(2)));
  expect(JSON.stringify(r)).toBe(snap);
});
test('slow-clock device edit after receiving remote op wins', () => {
  let a = newClock('A'); let b = newClock('B'); let ha: string, hb: string;
  [a, ha] = tick(a, 1_000_000 + 300_000);          // A's clock 5 min ahead
  b = receive(b, ha, 1_000_000 + 1000);
  [b, hb] = tick(b, 1_000_000 + 2000);             // B edits later in real time
  const r = applyOps(emptyReplica(), [put('t', { ...base, title: 'B' }, hb), put('t', { ...base, title: 'A' }, ha)]);
  expect(r.state.todos[0]!.title).toBe('B');
});

describe('tombstone pruning', () => {
  const del = (id: string, hlc: string): Op => ({ kind: 'del', collection: 'todos', id, hlc });
  test('hlcFloor is a valid HLC that sorts at or before every stamp of that ms', () => {
    const f = hlcFloor(5000);
    expect(isHlc(f)).toBe(true);
    expect(f <= h(5000, 'A')).toBe(true);
    expect(f <= h(5000, '0')).toBe(true);
    expect(f > h(4999, 'zzz')).toBe(true);
  });
  test('prune drops old tombstones and keeps recent ones', () => {
    const r = applyOps(emptyReplica(), [put('old', base, h(1)), del('old', h(2)), put('new', base, h(1)), del('new', h(9000)), put('live', base, h(1))]);
    const p = pruneTombstones(r, hlcFloor(5000));
    expect(p.meta['todos:old']).toBeUndefined();
    expect(p.meta['todos:new']?.deleted).toBe(h(9000));
    expect(p.meta['todos:live']).toBeDefined();
    expect(p.state).toBe(r.state);
  });
  test('prune returns the same replica when nothing is old', () => {
    const r = applyOps(emptyReplica(), [put('a', base, h(1)), del('b', h(9000))]);
    expect(pruneTombstones(r, hlcFloor(5000))).toBe(r);
  });
  test('after pruning, a put for the id creates the row again', () => {
    const r = applyOps(emptyReplica(), [put('x', base, h(1)), del('x', h(2))]);
    const p = applyOp(pruneTombstones(r, hlcFloor(5000)), put('x', base, h(9000)));
    expect(p.state.todos.map((t) => t.id)).toEqual(['x']);
  });
  test('retention constants', () => {
    expect(CLIENT_TOMBSTONE_DAYS).toBe(30);
    expect(SERVER_TOMBSTONE_DAYS).toBe(60);
  });
});
