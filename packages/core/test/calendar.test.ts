import { newBlock, applyBlockToTodo, shouldMarkBusy, busyPayload, defaultDeadlineReminder, DEFAULT_WORK_HOURS } from '../src/calendar';
import { wantedBusy } from '../src/busy';
import type { CalendarEvent, TimeBlock } from '../src/model';
import { todo, day, state } from './fixtures';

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

describe('wantedBusy for Kakao events', () => {
  const ext = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) =>
    ({ id, title: '개인 일정', start: `${start}+09:00[Asia/Seoul]`, end: `${end}+09:00[Asia/Seoul]`, allDay: false, ...extra });
  const run = (external: any[]) => wantedBusy(state({ external }), wh, '2026-12-07', '2026-12-13');

  test('kakao event is personal: not busy unless set to always busy', () => {
    expect(run([ext('k:abc', '2026-12-08T14:00:00', '2026-12-08T15:00:00')])).toEqual([]);
    expect(run([ext('k:abc', '2026-12-08T14:00:00', '2026-12-08T15:00:00', { outlookBusy: 'on' })]))
      .toEqual([{ key: 'kakao:k:abc', start: '2026-12-08T14:00:00+09:00[Asia/Seoul]', end: '2026-12-08T15:00:00+09:00[Asia/Seoul]' }]);
  });
  test('outlook external events are never wanted busy', () => {
    expect(run([ext('o:abc', '2026-12-08T14:00:00', '2026-12-08T15:00:00')])).toEqual([]);
  });
  test('kakao event with outlookBusy off is skipped; on forces a weekend event', () => {
    expect(run([ext('k:abc', '2026-12-08T14:00:00', '2026-12-08T15:00:00', { outlookBusy: 'off' })])).toEqual([]);
    expect(run([ext('k:w', '2026-12-12T14:00:00', '2026-12-12T15:00:00')])).toEqual([]);
    expect(run([ext('k:w', '2026-12-12T14:00:00', '2026-12-12T15:00:00', { outlookBusy: 'on' })]).map((w) => w.key)).toEqual(['kakao:k:w']);
  });
  test('kakao all-day event is not busy by default', () => {
    expect(run([ext('k:d', '2026-12-08T00:00:00', '2026-12-09T00:00:00', { allDay: true })])).toEqual([]);
  });
  test('setting one occurrence busy leaves the others alone', () => {
    const keys = run([
      ext('k:e_20261208T0500', '2026-12-08T14:00:00', '2026-12-08T15:00:00', { outlookBusy: 'off' }),
      ext('k:e_20261209T0500', '2026-12-09T14:00:00', '2026-12-09T15:00:00', { outlookBusy: 'on' }),
    ]).map((w) => w.key);
    expect(keys).toEqual(['kakao:k:e_20261209T0500']);
  });
});
