import { isInbox, isToday, isEvening, isAnytime, isSomeday, logbook } from '../src/lists';
import { ctx, todo, project, state, day } from './fixtures';

test('inbox item with a date leaves Inbox and appears in Today', () => {
  const plain = todo({ location: { kind: 'inbox' } });
  const dated = todo({ location: { kind: 'inbox' }, when: day('2026-12-07') });
  const s = state({ todos: [plain, dated] });
  expect(isInbox(plain, s, ctx)).toBe(true);
  expect(isInbox(dated, s, ctx)).toBe(false);
  expect(isToday(dated, s, ctx)).toBe(true);
});
test('overdue when is in Today', () => {
  const t = todo({ when: day('2026-12-01') });
  expect(isToday(t, state({ todos: [t] }), ctx)).toBe(true);
});
test('deadline today with future when is in Today', () => {
  const t = todo({ when: day('2026-12-20'), deadline: { kind: 'date', date: '2026-12-07' } });
  expect(isToday(t, state({ todos: [t] }), ctx)).toBe(true);
});
test('evening flag today is Evening; evening flag yesterday is Today but not Evening', () => {
  const a = todo({ when: day('2026-12-07', true) });
  const b = todo({ when: day('2026-12-06', true) });
  const s = state({ todos: [a, b] });
  expect(isEvening(a, s, ctx)).toBe(true);
  expect(isToday(b, s, ctx)).toBe(true);
  expect(isEvening(b, s, ctx)).toBe(false);
});
test('todo in someday project is Someday even with its own date', () => {
  const p = project({ when: { kind: 'someday' } });
  const t = todo({ location: { kind: 'project', projectId: p.id }, when: day('2026-12-07') });
  const s = state({ projects: [p], todos: [t] });
  expect(isSomeday(t, s, ctx)).toBe(true);
  expect(isToday(t, s, ctx)).toBe(false);
});
test('todo dated 12-08 in project dated 12-10 is neither Anytime nor Today on 12-07', () => {
  const p = project({ when: day('2026-12-10') });
  const t = todo({ location: { kind: 'project', projectId: p.id }, when: day('2026-12-08') });
  const s = state({ projects: [p], todos: [t] });
  expect(isAnytime(t, s, ctx)).toBe(false);
  expect(isToday(t, s, ctx)).toBe(false);
});
test('anytime includes undated and today items, excludes inbox', () => {
  const a = todo();
  const b = todo({ when: day('2026-12-07') });
  const c = todo({ location: { kind: 'inbox' } });
  const s = state({ todos: [a, b, c] });
  expect([a, b, c].map((t) => isAnytime(t, s, ctx))).toEqual([true, true, false]);
});
test('done and canceled todos appear only in logbook, newest first', () => {
  const d1 = todo({ status: 'done', when: day('2026-12-07'), completedAt: '2026-12-05T10:00:00+09:00[Asia/Seoul]' });
  const d2 = todo({ status: 'canceled', location: { kind: 'inbox' }, completedAt: '2026-12-06T10:00:00+09:00[Asia/Seoul]' });
  const s = state({ todos: [d1, d2] });
  for (const f of [isInbox, isToday, isEvening, isAnytime, isSomeday]) {
    expect(f(d1, s, ctx)).toBe(false);
    expect(f(d2, s, ctx)).toBe(false);
  }
  expect(logbook(s).map((t) => t.id)).toEqual([d2.id, d1.id]);
});

test('liveState hides deleted areas, projects, headings and tags, and keeps identity when none are deleted', async () => {
  const { liveState } = await import('../src/lists');
  const base = { areas: [{ id: 'a', title: 'A', order: 'a', tagIds: [] }], projects: [], headings: [], tags: [{ id: 't', title: 'T', trashedAt: '2026-12-07T10:00:00+09:00[Asia/Seoul]' }], todos: [], events: [], blocks: [] } as never;
  const live = liveState(base);
  expect((live as { tags: unknown[] }).tags).toHaveLength(0);
  expect((live as { areas: unknown[] }).areas).toHaveLength(1);
  const clean = { ...(base as object), tags: [] } as never;
  expect(liveState(clean)).toBe(clean);
});
test('a 언제든지 to-do with no project or area is in Anytime, not Inbox or Today', () => {
  const t = todo({ location: { kind: 'inbox' }, when: { kind: 'anytime' } });
  const s = state({ todos: [t] });
  expect([isAnytime(t, s, ctx), isInbox(t, s, ctx), isToday(t, s, ctx), isSomeday(t, s, ctx)]).toEqual([true, false, false, false]);
});
