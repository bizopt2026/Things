import { expect, test } from 'vitest';
import { parseIcs } from '../src/outlook/ics';

const wrap = (...ev: string[][]) => ['BEGIN:VCALENDAR', ...ev.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const from = '2026-12-01', to = '2026-12-31', zone = 'Asia/Seoul';

test('Windows time zone names, UTC times and all-day dates', () => {
  const evs = parseIcs(wrap(
    ['UID:a', 'SUMMARY:한국 시간', 'DTSTART;TZID=Korea Standard Time:20261207T090000', 'DTEND;TZID=Korea Standard Time:20261207T100000', 'LOCATION:3층'],
    ['UID:b', 'SUMMARY:UTC', 'DTSTART:20261208T010000Z', 'DTEND:20261208T020000Z'],
    ['UID:c', 'SUMMARY:종일', 'DTSTART;VALUE=DATE:20261209', 'DTEND;VALUE=DATE:20261210'],
  ), from, to, zone);
  expect(evs.find((e) => e.title === '한국 시간')).toMatchObject({ start: '2026-12-07T09:00:00+09:00[Asia/Seoul]', end: '2026-12-07T10:00:00+09:00[Asia/Seoul]', allDay: false, location: '3층' });
  expect(evs.find((e) => e.title === 'UTC')).toMatchObject({ start: '2026-12-08T10:00:00+09:00[Asia/Seoul]' });
  expect(evs.find((e) => e.title === '종일')).toMatchObject({ start: '2026-12-09T00:00:00+09:00[Asia/Seoul]', end: '2026-12-10T00:00:00+09:00[Asia/Seoul]', allDay: true });
});

test('weekly RRULE with BYDAY, EXDATE and a moved occurrence expands inside the window', () => {
  const evs = parseIcs(wrap(
    ['UID:w', 'SUMMARY:주간', 'DTSTART;TZID=Korea Standard Time:20261201T100000', 'DTEND;TZID=Korea Standard Time:20261201T110000',
      'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261218T000000Z', 'EXDATE;TZID=Korea Standard Time:20261208T100000'],
    ['UID:w', 'RECURRENCE-ID;TZID=Korea Standard Time:20261210T100000', 'SUMMARY:주간(옮김)', 'DTSTART;TZID=Korea Standard Time:20261210T150000', 'DTEND;TZID=Korea Standard Time:20261210T160000'],
  ), from, to, zone);
  const starts = evs.map((e) => `${e.title}@${e.start.slice(0, 16)}`).sort();
  expect(starts).toEqual([
    '주간(옮김)@2026-12-10T15:00', '주간@2026-12-01T10:00', '주간@2026-12-03T10:00', '주간@2026-12-15T10:00', '주간@2026-12-17T10:00',
  ]);
  expect(new Set(evs.map((e) => e.id)).size).toBe(evs.length);
});

test('cancelled events and folded lines', () => {
  const evs = parseIcs(wrap(
    ['UID:x', 'STATUS:CANCELLED', 'SUMMARY:취소', 'DTSTART:20261207T010000Z', 'DTEND:20261207T020000Z'],
    ['UID:y', 'SUMMARY:아주 긴 제목이', ' 이어집니다', 'DTSTART:20261207T010000Z', 'DTEND:20261207T020000Z'],
  ), from, to, zone);
  expect(evs.map((e) => e.title)).toEqual(['아주 긴 제목이이어집니다']);
});

const startsOf = (rrule: string, dtstart = '20261013T100000') => parseIcs(wrap(
  ['UID:r', 'SUMMARY:반복', `DTSTART;TZID=Korea Standard Time:${dtstart}`, `DTEND;TZID=Korea Standard Time:${dtstart.slice(0, 9)}${String(Number(dtstart.slice(9, 11)) + 1).padStart(2, '0')}${dtstart.slice(11)}`, `RRULE:${rrule}`],
), from, to, zone).map((e) => e.start.slice(0, 16)).sort();

test('Outlook monthly patterns: nth weekday, BYSETPOS, last weekday, day of month', () => {
  expect(startsOf('FREQ=MONTHLY;BYDAY=2TU')).toEqual(['2026-12-08T10:00']);
  expect(startsOf('FREQ=MONTHLY;BYDAY=TU;BYSETPOS=2')).toEqual(['2026-12-08T10:00']);
  expect(startsOf('FREQ=MONTHLY;BYDAY=-1FR', '20261030T100000')).toEqual(['2026-12-25T10:00']);
  expect(startsOf('FREQ=MONTHLY;BYMONTHDAY=15', '20261015T100000')).toEqual(['2026-12-15T10:00']);
  expect(startsOf('FREQ=YEARLY;BYMONTH=12;BYDAY=1MO', '20251201T100000')).toEqual(['2026-12-07T10:00']);
});

test('an old daily series without COUNT still shows inside the window', () => {
  const daily = startsOf('FREQ=DAILY', '20190107T100000');
  expect(daily).toHaveLength(31);
  expect(daily[0]).toBe('2026-12-01T10:00');
});

test('an unsupported rule shows only its first occurrence instead of wrong dates', () => {
  expect(startsOf('FREQ=WEEKLY;BYWEEKNO=2', '20261201T100000')).toEqual(['2026-12-01T10:00']);
});
