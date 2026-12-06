import { nextTodoOccurrence, expandEventOccurrences, type TodoRepeat } from '../src/recurrence';
import type { CalendarEvent } from '../src/model';

const Z = 'Asia/Seoul';
test('monthly on 31 clamps to month end and returns to 31', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'monthly', interval: 1, monthDay: 31 };
  expect(nextTodoOccurrence(r, '2026-12-31', '2026-12-31', Z).when).toBe('2027-01-31');
  expect(nextTodoOccurrence(r, '2027-01-31', '2027-01-31', Z).when).toBe('2027-02-28');
  expect(nextTodoOccurrence(r, '2027-02-28', '2027-02-28', Z).when).toBe('2027-03-31');
});
test('yearly 2028-02-29 → 2029-02-28', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'yearly', interval: 1 };
  expect(nextTodoOccurrence(r, '2028-02-29', '2028-02-29', Z).when).toBe('2029-02-28');
});
test('weekly Mon/Thu', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'weekly', interval: 1, weekdays: [1, 4] };
  expect(nextTodoOccurrence(r, '2026-12-07', '2026-12-07', Z).when).toBe('2026-12-10');
  expect(nextTodoOccurrence(r, '2026-12-10', '2026-12-10', Z).when).toBe('2026-12-14');
});
test('every 2 weeks on Mon/Thu skips a week after Thursday', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'weekly', interval: 2, weekdays: [1, 4] };
  expect(nextTodoOccurrence(r, '2026-12-10', '2026-12-10', Z).when).toBe('2026-12-21');
});
test('daily every 3 days', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'daily', interval: 3 };
  expect(nextTodoOccurrence(r, '2026-12-30', '2026-12-30', Z).when).toBe('2027-01-02');
});
test('afterCompletion 3 days', () => {
  const r: TodoRepeat = { mode: 'afterCompletion', unit: 'day', amount: 3 };
  expect(nextTodoOccurrence(r, '2026-12-01', '2026-12-09', Z).when).toBe('2026-12-12');
});
test('deadlineOffset with time gives a timed deadline', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'weekly', interval: 1, deadlineOffset: { days: 2, time: '15:00' } };
  expect(nextTodoOccurrence(r, '2026-12-07', '2026-12-07', Z)).toEqual({
    when: '2026-12-14', deadline: { kind: 'at', at: '2026-12-16T15:00:00+09:00[Asia/Seoul]' } });
});
test('deadlineOffset without time gives a date deadline', () => {
  const r: TodoRepeat = { mode: 'afterCompletion', unit: 'week', amount: 1, deadlineOffset: { days: 1 } };
  expect(nextTodoOccurrence(r, '2026-12-07', '2026-12-07', Z).deadline).toEqual({ kind: 'date', date: '2026-12-15' });
});

const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({ id: 'e', title: 'x', start: '2026-03-02T09:00:00-05:00[America/New_York]',
  end: '2026-03-02T10:00:00-05:00[America/New_York]', allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto', ...p });
test('weekly event keeps 09:00 local across DST', () => {
  const e = ev({ repeat: { freq: 'weekly', interval: 1 } });
  expect(expandEventOccurrences(e, '2026-03-09', '2026-03-09', 'America/New_York')).toEqual([
    { start: '2026-03-09T09:00:00-04:00[America/New_York]', end: '2026-03-09T10:00:00-04:00[America/New_York]' }]);
});
test('non-repeating event yields itself only when in range', () => {
  expect(expandEventOccurrences(ev({}), '2026-03-02', '2026-03-02', 'America/New_York')).toHaveLength(1);
  expect(expandEventOccurrences(ev({}), '2026-03-03', '2026-03-05', 'America/New_York')).toHaveLength(0);
});
test('monthly event on 31st does not drift', () => {
  const e = ev({ start: '2027-01-31T09:00:00+09:00[Asia/Seoul]', end: '2027-01-31T10:00:00+09:00[Asia/Seoul]', repeat: { freq: 'monthly', interval: 1 } });
  const starts = expandEventOccurrences(e, '2027-01-01', '2027-03-31', Z).map((o) => o.start.slice(0, 10));
  expect(starts).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
});
test('event before range start is skipped', () => {
  const e = ev({ repeat: { freq: 'daily', interval: 1 } });
  expect(expandEventOccurrences(e, '2026-03-01', '2026-03-01', 'America/New_York')).toHaveLength(0);
});
