import { newBlock, applyBlockToTodo, shouldMarkBusy, busyPayload, defaultDeadlineReminder, DEFAULT_WORK_HOURS } from '../src/calendar';
import type { CalendarEvent, TimeBlock } from '../src/model';
import { todo, day } from './fixtures';

const z = (s: string) => `${s}+09:00[Asia/Seoul]`;
const wh = { ...DEFAULT_WORK_HOURS, zone: 'Asia/Seoul' };
const ev = (start: string, end: string, p: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'e', title: '치과',
  start: z(start), end: z(end), allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto', ...p });

test('newBlock end is start + 60m', () =>
  expect(newBlock('t1', z('2026-12-09T14:00:00'))).toEqual({ todoId: 't1', start: z('2026-12-09T14:00:00'), end: z('2026-12-09T15:00:00') }));
test('block pulls a later when forward, keeps an earlier one, sets none/someday', () => {
  const b: TimeBlock = { id: 'b', todoId: 'x', start: z('2026-12-09T14:00:00'), end: z('2026-12-09T15:00:00') };
  expect(applyBlockToTodo(todo({ when: day('2026-12-12') }), b, 'Asia/Seoul').when).toEqual(day('2026-12-09'));
  expect(applyBlockToTodo(todo({ when: day('2026-12-08') }), b, 'Asia/Seoul').when).toEqual(day('2026-12-08'));
  expect(applyBlockToTodo(todo({ when: { kind: 'someday' } }), b, 'Asia/Seoul').when).toEqual(day('2026-12-09'));
  expect(applyBlockToTodo(todo(), b, 'Asia/Seoul').when).toEqual(day('2026-12-09'));
});
test.each([
  ['2026-12-09T12:30:00', '2026-12-09T13:30:00', true],  // Wed lunch
  ['2026-12-12T12:30:00', '2026-12-12T13:30:00', false], // Sat
  ['2026-12-09T18:00:00', '2026-12-09T19:00:00', false], // after hours
  ['2026-12-09T17:59:00', '2026-12-09T19:00:00', true],  // overlaps 1 minute
  ['2026-12-09T07:00:00', '2026-12-09T09:00:00', false], // ends at start
])('auto busy %s–%s → %s', (s, e, expected) => expect(shouldMarkBusy(ev(s, e), wh)).toBe(expected));
test('auto busy uses work-hours zone', () => {
  const e = ev('x', 'x', { start: '2026-12-09T03:30:00Z[UTC]', end: '2026-12-09T04:30:00Z[UTC]' });
  expect(shouldMarkBusy(e, wh)).toBe(true);
});
test('overnight event overlapping next morning work hours is busy', () =>
  expect(shouldMarkBusy(ev('2026-12-08T22:00:00', '2026-12-09T10:00:00'), wh)).toBe(true));
test('on/off overrides; all-day auto is not busy', () => {
  expect(shouldMarkBusy(ev('2026-12-12T12:00:00', '2026-12-12T13:00:00', { outlookBusy: 'on' }), wh)).toBe(true);
  expect(shouldMarkBusy(ev('2026-12-09T12:00:00', '2026-12-09T13:00:00', { outlookBusy: 'off' }), wh)).toBe(false);
  expect(shouldMarkBusy(ev('2026-12-09T00:00:00', '2026-12-10T00:00:00', { allDay: true }), wh)).toBe(false);
});
test('busyPayload never contains event title', () => {
  expect(busyPayload()).toEqual({ subject: '바쁨', body: '', location: '', sensitivity: 'private', showAs: 'busy' });
  expect(JSON.stringify(busyPayload())).not.toContain('치과');
});
test('defaultDeadlineReminder', () => {
  expect(defaultDeadlineReminder({ kind: 'at', at: z('2026-12-11T15:00:00') })).toBe(z('2026-12-11T14:00:00'));
  expect(defaultDeadlineReminder({ kind: 'date', date: '2026-12-11' })).toBeNull();
});
