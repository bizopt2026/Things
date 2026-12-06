import 'fake-indexeddb/auto';
import { Store, memoryPersist } from '../src/store/store';
import { createTodo, updateTodo, completeTodo, setDeadline } from '../src/store/actions';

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
  expect(s.replica.state.todos).toEqual([]);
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
  s.acked(1);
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
