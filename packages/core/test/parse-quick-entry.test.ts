import { Temporal } from '@js-temporal/polyfill';
import { parseQuickEntry } from '../src/parse/quickEntry';
import { findTimeToken } from '../src/parse/times';

const ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: 'Asia/Seoul' };
const z = (s: string) => `${s}+09:00[Asia/Seoul]`;

test.each([
  ['3pm', 15, 0], ['3:30pm', 15, 30], ['15:00', 15, 0], ['15시', 15, 0], ['오후 3시', 15, 0],
  ['오후3시 30분', 15, 30], ['오전 9시', 9, 0], ['밤 9시', 21, 0], ['아침 8시', 8, 0], ['12am', 0, 0], ['12pm', 12, 0],
  ['오후 3시 반', 15, 30],
])('time %s', (text, hour, minute) => expect(findTimeToken(text)).toMatchObject({ hour, minute }));
test('bare number is not a time', () => expect(findTimeToken('3 사과')).toBeNull());

test('timed deadline', () => expect(parseQuickEntry('보고서 금 3pm까지', ctx)).toMatchObject({
  title: '보고서', kind: 'todo', deadline: { kind: 'at', at: z('2026-12-11T15:00:00') } }));
test('timed deadline without spaces', () => expect(parseQuickEntry('금3pm까지 보고서', ctx)).toMatchObject({
  title: '보고서', kind: 'todo', deadline: { kind: 'at', at: z('2026-12-11T15:00:00') } }));
test('event with weekday and time', () => expect(parseQuickEntry('토 2pm 치과', ctx)).toMatchObject({
  title: '치과', kind: 'event', eventStart: z('2026-12-12T14:00:00'), eventEnd: z('2026-12-12T15:00:00') }));
test('event without spaces', () => expect(parseQuickEntry('내일오후3시 미팅', ctx)).toMatchObject({
  title: '미팅', kind: 'event', eventStart: z('2026-12-08T15:00:00') }));
test('past time today rolls to tomorrow', () => expect(parseQuickEntry('9am 스탠드업', ctx)).toMatchObject({
  kind: 'event', eventStart: z('2026-12-08T09:00:00') }));
test('date deadline with 마감', () => expect(parseQuickEntry('마감 금 세금 신고', ctx)).toMatchObject({
  title: '세금 신고', kind: 'todo', deadline: { kind: 'date', date: '2026-12-11' } }));
test('date only is when', () => expect(parseQuickEntry('장보기 내일', ctx)).toMatchObject({
  title: '장보기', kind: 'todo', when: { kind: 'date', date: '2026-12-08', evening: false } }));
test('nothing recognized', () => expect(parseQuickEntry('우유 사기', ctx)).toEqual({
  title: '우유 사기', kind: 'todo', when: { kind: 'none' }, spans: [] }));
test('numbers in title survive', () => expect(parseQuickEntry('Q3 보고서 3pm', ctx)).toMatchObject({
  title: 'Q3 보고서', kind: 'event', eventStart: z('2026-12-07T15:00:00') }));
test('english due marker', () => expect(parseQuickEntry('tax filing due fri', ctx)).toMatchObject({
  title: 'tax filing', deadline: { kind: 'date', date: '2026-12-11' } }));
test('evening word with time is an event that evening', () => expect(parseQuickEntry('저녁 7시 가족 식사', ctx)).toMatchObject({
  title: '가족 식사', kind: 'event', eventStart: z('2026-12-07T19:00:00') }));
test('someday', () => expect(parseQuickEntry('언젠가 일본 여행', ctx)).toMatchObject({
  title: '일본 여행', when: { kind: 'someday' } }));
test('spans returned for highlighting', () =>
  expect(parseQuickEntry('보고서 내일', ctx).spans).toEqual([{ start: 4, end: 6 }]));
test('DST: next sun 3pm in New York', () => {
  const ny = { now: Temporal.Instant.from('2026-03-07T15:00:00Z'), zone: 'America/New_York' };
  expect(parseQuickEntry('next sun 3pm', ny).eventStart).toBe('2026-03-15T15:00:00-04:00[America/New_York]');
});

// ctx is Monday 2026-12-07 10:00 in Seoul.
test('evening after a date sets that evening', () => expect(parseQuickEntry('12월 24일 저녁 케이크', ctx)).toMatchObject({
  title: '케이크', when: { kind: 'date', date: '2026-12-24', evening: true } }));
test('내일 저녁 is tomorrow evening', () => expect(parseQuickEntry('내일 저녁 장보기', ctx)).toMatchObject({
  title: '장보기', when: { kind: 'date', date: '2026-12-08', evening: true } }));
test('매주 금 repeats weekly from the next Friday', () => expect(parseQuickEntry('주간 보고 매주 금', ctx)).toMatchObject({
  title: '주간 보고', kind: 'todo', when: { kind: 'date', date: '2026-12-11' },
  repeat: { mode: 'schedule', freq: 'weekly', interval: 1, weekdays: [5] } }));
test('매일 repeats daily from today', () => expect(parseQuickEntry('매일 물 마시기', ctx)).toMatchObject({
  title: '물 마시기', when: { kind: 'date', date: '2026-12-07' }, repeat: { mode: 'schedule', freq: 'daily', interval: 1 } }));
test('매달 with a date repeats monthly from that date', () => expect(parseQuickEntry('월세 매달 12/25', ctx)).toMatchObject({
  title: '월세', when: { kind: 'date', date: '2026-12-25' }, repeat: { freq: 'monthly', interval: 1, anchorDate: '2026-12-25' } }));
test('매주 with a time is a weekly event', () => expect(parseQuickEntry('매주 화 오후 3시 팀 회의', ctx)).toMatchObject({
  title: '팀 회의', kind: 'event', eventStart: z('2026-12-08T15:00:00'), eventRepeat: { freq: 'weekly', interval: 1 } }));
test('the repeat word is a recognized span', () => {
  const r = parseQuickEntry('매주 금 주간 보고', ctx);
  expect(r.spans.some((s) => '매주 금 주간 보고'.slice(s.start, s.end).startsWith('매주'))).toBe(true);
});
