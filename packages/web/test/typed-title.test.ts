import 'fake-indexeddb/auto';
import { Temporal } from '@js-temporal/polyfill';
import { readRenamedTitle, readTypedTitle } from '../src/ui/quick/typedTitle';
import { Store, memoryPersist } from '../src/store/store';
import { createTodo, createTodoWithBlock, fillTodo } from '../src/store/actions';

// 2026-12-07 (Mon) 10:00 in Seoul.
const ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: 'Asia/Seoul' };
const z = (s: string) => `${s}+09:00[Asia/Seoul]`;

test('a new row typed with a day and a time range', () => expect(readTypedTitle('회의 오늘 14시부터 17시까지', ctx)).toEqual({
  patch: { title: '회의', when: { kind: 'date', date: '2026-12-07', evening: false } },
  block: { start: z('2026-12-07T14:00:00'), end: z('2026-12-07T17:00:00') } }));
test('a day alone sets when, no block', () => expect(readTypedTitle('장보기 내일', ctx)).toEqual({
  patch: { title: '장보기', when: { kind: 'date', date: '2026-12-08', evening: false } } }));
test('까지 after one time is a deadline', () => expect(readTypedTitle('보고서 금 3시까지', ctx)).toEqual({
  patch: { title: '보고서', deadline: { kind: 'at', at: z('2026-12-11T15:00:00') } } }));
test('plain words are left alone', () => expect(readTypedTitle('우유 사기', ctx)).toBeNull());

test('fillTodo sets the fields and the block in one undo step', async () => {
  const s = await Store.open(memoryPersist());
  const id = createTodo(s, { title: '' });
  const typed = readTypedTitle('회의 내일 14시~17시', ctx)!;
  fillTodo(s, id, typed.patch, typed.block, 'Asia/Seoul');
  const t = s.replica.state.todos.find((x) => x.id === id)!;
  expect(t).toMatchObject({ title: '회의', when: { kind: 'date', date: '2026-12-08' } });
  expect(s.replica.state.blocks.filter((b) => b.todoId === id)).toMatchObject([{ start: z('2026-12-08T14:00:00'), end: z('2026-12-08T17:00:00') }]);
  s.undo();
  expect(s.replica.state.todos.find((x) => x.id === id)!.title).toBe('');
  expect(s.replica.state.blocks.filter((b) => b.todoId === id && !b.trashedAt)).toEqual([]);
});
test('quick entry keeps a typed end time on the block', async () => {
  const s = await Store.open(memoryPersist());
  const id = createTodoWithBlock(s, { title: '회의' }, z('2026-12-08T14:00:00'), { top: true }, z('2026-12-08T17:00:00'));
  expect(s.replica.state.blocks.find((b) => b.todoId === id)).toMatchObject({ end: z('2026-12-08T17:00:00') });
});

test('renaming an existing to-do reads newly typed date words', () => expect(readRenamedTitle('보고서', '보고서 내일 14시~17시', ctx)).toEqual({
  patch: { title: '보고서', when: { kind: 'date', date: '2026-12-08', evening: false } },
  block: { start: z('2026-12-08T14:00:00'), end: z('2026-12-08T17:00:00') } }));
test('date words kept as plain title text stay plain on later edits', () =>
  expect(readRenamedTitle('3시 회의 준비', '3시 회의 자료 준비', ctx)).toBeNull());
test('a new row (no old title) is read', () => expect(readRenamedTitle('', '장보기 내일', ctx)).not.toBeNull());
