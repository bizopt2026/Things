import { applyOps, emptyReplica, type Op } from '../src/sync/replica';
test('replaying 30k ops over 3k todos is fast (< 1.5s)', () => {
  const ops: Op[] = [];
  for (let i = 0; i < 30_000; i++)
    ops.push({ kind: 'put', collection: 'todos', id: `t${i % 3000}`, fields: { title: `v${i}` }, hlc: `${String(i + 1).padStart(15, '0')}-00000-A` });
  const t0 = performance.now();
  const r = applyOps(emptyReplica(), ops);
  expect(performance.now() - t0).toBeLessThan(1500);
  expect(r.state.todos).toHaveLength(3000);
  expect(r.state.todos.find((t) => t.id === 't0')!.title).toBe('v27000');
});
