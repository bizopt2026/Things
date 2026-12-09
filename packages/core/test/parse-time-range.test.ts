import { Temporal } from '@js-temporal/polyfill';
import { parseQuickEntry } from '../src/parse/quickEntry';

// 2026-12-07 (Mon) 10:00 in Seoul.
const ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: 'Asia/Seoul' };
const z = (s: string) => `${s}+09:00[Asia/Seoul]`;

test.each([
  ['오늘 14시부터 17시까지 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['오늘 14시~17시 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['오늘 14시 - 17시 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['오늘 14-17시 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['오늘 오후 2시~5시 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['오늘 오후 2~5시 회의', '2026-12-07T14:00:00', '2026-12-07T17:00:00'],
  ['내일 2시부터 4시 반까지 회의', '2026-12-08T14:00:00', '2026-12-08T16:30:00'],
  ['내일 오전 9시~오후 6시 회의', '2026-12-08T09:00:00', '2026-12-08T18:00:00'],
  ['내일 오전 10시~12시 회의', '2026-12-08T10:00:00', '2026-12-08T12:00:00'],
  ['금 9:00-10:30 회의', '2026-12-11T09:00:00', '2026-12-11T10:30:00'],
  ['금 3pm-5pm 회의', '2026-12-11T15:00:00', '2026-12-11T17:00:00'],
  ['금 밤 11시~1시 회의', '2026-12-11T23:00:00', '2026-12-12T01:00:00'],
])('range %s', (text, start, end) => expect(parseQuickEntry(text, ctx)).toMatchObject({
  title: '회의', kind: 'event', eventStart: z(start), eventEnd: z(end) }));

test('a range is one span, 까지 included', () =>
  expect(parseQuickEntry('회의 14시부터 17시까지', ctx).spans).toEqual([{ start: 3, end: 14 }]));
test('a range rolled to tomorrow keeps its length', () => expect(parseQuickEntry('9시~11시 회의', ctx)).toMatchObject({
  eventStart: z('2026-12-08T09:00:00'), eventEnd: z('2026-12-08T11:00:00') }));
test('single 까지 is still a deadline', () => expect(parseQuickEntry('보고서 오늘 17시까지', ctx)).toMatchObject({
  title: '보고서', deadline: { kind: 'at', at: z('2026-12-07T17:00:00') } }));
