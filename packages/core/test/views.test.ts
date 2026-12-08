import { buildToday, buildUpcoming, externalSourceLabel } from '../src/views';
import type { CalendarEvent, ExternalEvent, TimeBlock } from '../src/model';
import { ctx, todo, state, day } from './fixtures';

const z = (s: string) => `${s}+09:00[Asia/Seoul]`;
const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({ id: 'e1', title: '점심 약속', start: z('2026-12-07T12:30:00'),
  end: z('2026-12-07T13:30:00'), allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto', ...p });
const ext = (p: Partial<ExternalEvent>): ExternalEvent => ({ id: 'x1', title: '주간회의', start: z('2026-12-07T09:00:00'),
  end: z('2026-12-07T10:00:00'), allDay: false, ...p });

test('today timeline orders external 09:00, event 12:30, block 14:00', () => {
  const t = todo({ title: '보고서 초안', when: day('2026-12-07') });
  const b: TimeBlock = { id: 'b1', todoId: t.id, start: z('2026-12-07T14:00:00'), end: z('2026-12-07T15:00:00') };
  const v = buildToday(state({ todos: [t], events: [ev({})], external: [ext({})], blocks: [b] }), ctx);
  expect(v.timeline.map((i) => i.kind)).toEqual(['external', 'event', 'block']);
  expect(v.todos.map((x) => x.id)).toEqual([t.id]);
});
test('same start time orders external, event, block', () => {
  const t = todo({ when: day('2026-12-07') });
  const b: TimeBlock = { id: 'b1', todoId: t.id, start: z('2026-12-07T09:00:00'), end: z('2026-12-07T10:00:00') };
  const v = buildToday(state({ todos: [t], blocks: [b], events: [ev({ start: z('2026-12-07T09:00:00') })], external: [ext({})] }), ctx);
  expect(v.timeline.map((i) => i.kind)).toEqual(['external', 'event', 'block']);
});
test('event 23:00–01:00 appears in Today on both local days', () => {
  const e = ev({ start: z('2026-12-06T23:00:00'), end: z('2026-12-07T01:00:00') });
  expect(buildToday(state({ events: [e] }), ctx).timeline).toHaveLength(1);
  const prev = { ...ctx, now: ctx.now.subtract({ hours: 24 }) };
  expect(buildToday(state({ events: [e] }), prev).timeline).toHaveLength(1);
});
test('all-day external event goes to allDay, not timeline', () => {
  const x = ext({ allDay: true, start: z('2026-12-07T00:00:00'), end: z('2026-12-08T00:00:00') });
  const v = buildToday(state({ external: [x] }), ctx);
  expect(v.allDay).toHaveLength(1);
  expect(v.timeline).toHaveLength(0);
});
test('evening todos are separated and todos sorted by order', () => {
  const a = todo({ when: day('2026-12-07'), order: 'b' });
  const b = todo({ when: day('2026-12-07'), order: 'a' });
  const c = todo({ when: day('2026-12-07', true) });
  const v = buildToday(state({ todos: [a, b, c] }), ctx);
  expect(v.todos.map((x) => x.id)).toEqual([b.id, a.id]);
  expect(v.evening.map((x) => x.id)).toEqual([c.id]);
});
test('upcoming groups todo dated 12-09 under 12-09 and skips empty days', () => {
  const t = todo({ when: day('2026-12-09') });
  const u = buildUpcoming(state({ todos: [t] }), ctx, 14);
  expect(u.map((d) => d.date)).toEqual(['2026-12-09']);
  expect(u[0]!.todos.map((x) => x.id)).toEqual([t.id]);
});
test('upcoming lists a deadline-only todo under its deadline date', () => {
  const t = todo({ deadline: { kind: 'date', date: '2026-12-10' } });
  const u = buildUpcoming(state({ todos: [t] }), ctx, 14);
  expect(u.map((d) => d.date)).toEqual(['2026-12-10']);
  expect(u[0]!.deadlines.map((x) => x.id)).toEqual([t.id]);
  expect(u[0]!.todos).toHaveLength(0);
});
test('upcoming includes events on their days', () => {
  const u = buildUpcoming(state({ events: [ev({ start: z('2026-12-12T14:00:00'), end: z('2026-12-12T15:00:00') })] }), ctx, 14);
  expect(u.map((d) => d.date)).toEqual(['2026-12-12']);
  expect(u[0]!.timeline[0]!.kind).toBe('event');
});

test('upcoming lists next occurrence of a repeating todo under repeats', () => {
  const t = todo({ when: day('2026-12-07'), repeat: { mode: 'schedule', freq: 'weekly', interval: 1 } });
  const u = buildUpcoming(state({ todos: [t] }), ctx, 14);
  expect(u.map((d) => d.date)).toEqual(['2026-12-14']);
  expect(u[0]!.repeats.map((x) => x.id)).toEqual([t.id]);
});
test('repeating event appears in today', () => {
  const e = ev({ start: z('2026-11-30T12:30:00'), end: z('2026-11-30T13:30:00'), repeat: { freq: 'weekly', interval: 1 } });
  expect(buildToday(state({ events: [e] }), ctx).timeline).toHaveLength(1);
});

test('externalSourceLabel names the source by id prefix', () => {
  expect(externalSourceLabel('k:abc')).toBe('카카오');
  expect(externalSourceLabel('o:abc')).toBe('Outlook');
});

test('upcoming lists an open project under its deadline date; done and trashed projects stay out', () => {
  const p = (id: string, x = {}) => ({ id, title: id, notes: '', when: { kind: 'none' }, tagIds: [], status: 'open', order: id, deadline: { kind: 'date', date: '2026-12-11' }, ...x }) as never;
  const u = buildUpcoming(state({ projects: [p('a'), p('b', { status: 'done' }), p('c', { trashedAt: '2026-12-07T10:00:00+09:00[Asia/Seoul]' })] }), ctx, 14);
  expect(u.map((d) => d.date)).toEqual(['2026-12-11']);
  expect(u[0]!.projects.map((x) => x.id)).toEqual(['a']);
});

test('today lists open projects due today or already overdue, soonest first; later, done and trashed ones stay out', () => {
  const p = (id: string, date: string, x = {}) => ({ id, title: id, notes: '', when: { kind: 'none' }, tagIds: [], status: 'open', order: id, deadline: { kind: 'date', date }, ...x }) as never;
  const v = buildToday(state({ projects: [
    p('due', '2026-12-07'), p('late', '2026-12-01'), p('later', '2026-12-08'),
    p('done', '2026-12-07', { status: 'done' }), p('gone', '2026-12-07', { trashedAt: '2026-12-07T10:00:00+09:00[Asia/Seoul]' }),
  ] }), ctx);
  expect(v.projects.map((x) => x.id)).toEqual(['late', 'due']);
});
test('a malformed imported or personal event is skipped, not fatal, and the rest of the day still shows', () => {
  const bad = ext({ id: 'x2', title: '깨진 일정', start: '2026-12-07T09:00:00+09:00', end: '2026-12-07T10:00:00+09:00' });
  const badEv = ev({ id: 'e2', start: 'not-a-time', end: 'not-a-time' });
  const v = buildToday(state({ events: [ev({}), badEv], external: [ext({}), bad] }), ctx);
  expect(v.timeline.map((i) => (i.kind === 'block' ? '' : i.event.id))).toEqual(['x1', 'e1']);
});
