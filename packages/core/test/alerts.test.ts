import { Temporal } from '@js-temporal/polyfill';
import { dueAlerts } from '../src/alerts';
import type { CalendarEvent } from '../src/model';
import { todo, state } from './fixtures';

const z = (s: string) => `${s}+09:00[Asia/Seoul]`;
const I = (s: string) => Temporal.ZonedDateTime.from(z(s)).toInstant();

test('todo reminder inside window', () => {
  const t = todo({ title: '약 먹기', reminders: [z('2026-12-07T09:00:00')] });
  const a = dueAlerts(state({ todos: [t] }), I('2026-12-07T08:59:00'), I('2026-12-07T09:00:00'));
  expect(a).toEqual([{ key: `r:${t.id}:${z('2026-12-07T09:00:00')}`, at: z('2026-12-07T09:00:00'), title: '약 먹기', body: '리마인더', url: `/todo/${t.id}` }]);
});
test('timed deadline shows in body', () => {
  const t = todo({ reminders: [z('2026-12-07T14:00:00')], deadline: { kind: 'at', at: z('2026-12-07T15:00:00') } });
  expect(dueAlerts(state({ todos: [t] }), I('2026-12-07T13:59:00'), I('2026-12-07T14:00:00'))[0]!.body).toBe('마감 15:00');
});
test('done todo reminder skipped', () => {
  const t = todo({ status: 'done', reminders: [z('2026-12-07T09:00:00')] });
  expect(dueAlerts(state({ todos: [t] }), I('2026-12-07T08:00:00'), I('2026-12-07T10:00:00'))).toEqual([]);
});
const ev: CalendarEvent = { id: 'e1', title: '치과', start: z('2026-11-30T14:00:00'), end: z('2026-11-30T15:00:00'), allDay: false,
  notes: '', alertMinutes: 10, outlookBusy: 'auto', repeat: { freq: 'weekly', interval: 1 } };
test('event 10 min alert for weekly occurrence', () => {
  const a = dueAlerts(state({ events: [ev] }), I('2026-12-07T13:45:00'), I('2026-12-07T13:50:00'));
  expect(a).toEqual([{ key: `e:e1:${z('2026-12-07T14:00:00')}`, at: z('2026-12-07T13:50:00'), title: '치과', body: '14:00 시작', url: '/today' }]);
});
test('alertMinutes null → none', () => {
  expect(dueAlerts(state({ events: [{ ...ev, alertMinutes: null }] }), I('2026-12-07T13:00:00'), I('2026-12-07T14:00:00'))).toEqual([]);
});
test('window is (from, to] exclusive of from', () => {
  const t = todo({ reminders: [z('2026-12-07T09:00:00')] });
  expect(dueAlerts(state({ todos: [t] }), I('2026-12-07T09:00:00'), I('2026-12-07T09:05:00'))).toEqual([]);
});
test('sorted by time', () => {
  const t1 = todo({ reminders: [z('2026-12-07T09:30:00')] }); const t2 = todo({ reminders: [z('2026-12-07T09:10:00')] });
  expect(dueAlerts(state({ todos: [t1, t2] }), I('2026-12-07T09:00:00'), I('2026-12-07T10:00:00')).map((a) => a.at))
    .toEqual([z('2026-12-07T09:10:00'), z('2026-12-07T09:30:00')]);
});
