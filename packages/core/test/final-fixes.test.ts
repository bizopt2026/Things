import { Temporal } from '@js-temporal/polyfill';
import { buildToday } from '../src/views';
import { dueAlerts } from '../src/alerts';
import { applyOps, emptyReplica, mergeReplicas, type Op } from '../src/sync/replica';
import type { CalendarEvent } from '../src/model';
import { ctx, todo, state } from './fixtures';

const ev = (p: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'e1', title: '치과', start: '2026-12-07T14:00:00+09:00[Asia/Seoul]',
  end: '2026-12-07T15:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto', ...p });
const TR = '2026-12-07T09:00:00+09:00[Asia/Seoul]';

test('trashed events, trashed blocks and blocks of trashed todos are not on the timeline', () => {
  const t1 = todo({ id: 'x1' }); const t2 = todo({ id: 'x2', trashedAt: TR });
  const b = (id: string, todoId: string, trashedAt?: string) => ({ id, todoId, start: '2026-12-07T16:00:00+09:00[Asia/Seoul]', end: '2026-12-07T17:00:00+09:00[Asia/Seoul]', ...(trashedAt ? { trashedAt } : {}) });
  const v = buildToday(state({ todos: [t1, t2], events: [ev({ trashedAt: TR })], blocks: [b('b1', 'x1', TR), b('b2', 'x2'), b('b3', 'x1')] }), ctx);
  expect(v.timeline.map((i) => (i.kind === 'block' ? i.block.id : i.kind))).toEqual(['b3']);
});

test('a trashed event raises no alert', () => {
  const I = (s: string) => Temporal.Instant.from(`${s}+09:00`);
  expect(dueAlerts(state({ events: [ev({ trashedAt: TR })] }), I('2026-12-07T13:40:00'), I('2026-12-07T13:55:00'))).toEqual([]);
  expect(dueAlerts(state({ events: [ev()] }), I('2026-12-07T13:40:00'), I('2026-12-07T13:55:00'))).toHaveLength(1);
});

const put = (id: string, fields: Record<string, unknown>, hlc: string): Op => ({ kind: 'put', collection: 'todos', id, fields, hlc });
const H = (n: number, d = 'a') => `${String(n).padStart(15, '0')}-00000-${d}`;

test('mergeReplicas keeps the newer value of each field from either side', () => {
  const base = applyOps(emptyReplica(), [put('t1', { title: 'x', notes: '' }, H(1))]);
  const a = applyOps(base, [put('t1', { title: 'A' }, H(2, 'a')), put('t2', { title: 'only a' }, H(3, 'a'))]);
  const b = applyOps(base, [put('t1', { notes: 'B' }, H(4, 'b'))]);
  const m = mergeReplicas(a, b);
  const t1 = m.state.todos.find((t) => t.id === 't1');
  expect(t1).toMatchObject({ title: 'A', notes: 'B' });
  expect(m.state.todos.map((t) => t.id)).toEqual(['t1', 't2']);
  const d = applyOps(base, [{ kind: 'del', collection: 'todos', id: 't1', hlc: H(9, 'd') }]);
  expect(mergeReplicas(a, d).state.todos.map((t) => t.id)).toEqual(['t2']);
  expect(mergeReplicas(d, a).state.todos.map((t) => t.id)).toEqual(['t2']);
});
