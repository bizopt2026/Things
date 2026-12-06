import { Temporal } from '@js-temporal/polyfill';
import { nextTodoOccurrence, type TodoRepeat } from '../src/recurrence';
import { parseQuickEntry } from '../src/parse/quickEntry';
import { findTimeToken } from '../src/parse/times';

const Z = 'Asia/Seoul';
const ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: Z };
const zz = (s: string) => `${s}+09:00[Asia/Seoul]`;

test('yearly Feb 29 anchored repeat returns to Feb 29 in leap years', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'yearly', interval: 1, anchorDate: '2028-02-29' };
  let d = '2028-02-29';
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) { d = nextTodoOccurrence(r, d, d, Z).when; seen.push(d); }
  expect(seen).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
});
test('monthly anchored on the 31st returns to 31 after a short month', () => {
  const r: TodoRepeat = { mode: 'schedule', freq: 'monthly', interval: 1, anchorDate: '2027-01-31' };
  expect(nextTodoOccurrence(r, '2027-02-28', '2027-02-28', Z).when).toBe('2027-03-31');
});
test('까지 not next to a date does not make a deadline', () =>
  expect(parseQuickEntry('부산까지 기차표 예매 내일', ctx)).toMatchObject({
    title: '부산까지 기차표 예매', when: { kind: 'date', date: '2026-12-08' } }));
test('english by inside title is not a marker', () =>
  expect(parseQuickEntry('drop by office tomorrow', ctx)).toMatchObject({ title: 'drop by office', when: { kind: 'date', date: '2026-12-08' } }));
test('stand by me 3pm is an event', () =>
  expect(parseQuickEntry('stand by me 3pm', ctx)).toMatchObject({ kind: 'event', title: 'stand by me' }));
test('N시간 is not a time', () => {
  expect(findTimeToken('3시간 운동')).toBeNull();
  expect(parseQuickEntry('2시간 회의 내일', ctx)).toMatchObject({ title: '2시간 회의' });
});
test.each([['회의 3시', 15, 0], ['3시 반 회의', 15, 30], ['9시 출근', 9, 0], ['새벽 3시', 3, 0], ['밤 12시', 0, 0], ['저녁 7시', 19, 0]])(
  'bare hour %s', (text, hour, minute) => expect(findTimeToken(text)).toMatchObject({ hour, minute }));
test('금 3시 → Friday 15:00 event', () =>
  expect(parseQuickEntry('금 3시 치과', ctx)).toMatchObject({ eventStart: zz('2026-12-11T15:00:00') }));
