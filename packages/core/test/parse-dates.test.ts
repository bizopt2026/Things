import { findDateToken } from '../src/parse/dates';

test.each([
  ['내일 장보기', '2026-12-08'], ['모레', '2026-12-09'],
  ['금 보고서', '2026-12-11'], ['월 회의', '2026-12-07'], ['next fri', '2026-12-18'],
  ['다음주 금', '2026-12-18'], ['3일 후', '2026-12-10'], ['in 2 weeks', '2026-12-21'],
  ['12/24 선물', '2026-12-24'], ['1/3 연차', '2027-01-03'], ['3월 2일 결산', '2027-03-02'],
  ['금요일 회의록 정리', '2026-12-11'], ['Friday review', '2026-12-11'], ['tomorrow gym', '2026-12-08'],
  ['보고서 금3pm까지', '2026-12-11'], ['다음 주 월요일', '2026-12-14'], ['치과 토 2pm', '2026-12-12'], ['마감 금 세금 신고', '2026-12-11'],
])('%s → %s', (text, date) => expect(findDateToken(text, '2026-12-07')).toMatchObject({ kind: 'date', date }));
test('evening', () => expect(findDateToken('저녁 운동', '2026-12-07')).toMatchObject({ date: '2026-12-07', evening: true }));
test('tonight', () => expect(findDateToken('call mom tonight', '2026-12-07')).toMatchObject({ date: '2026-12-07', evening: true }));
test('someday', () => expect(findDateToken('언젠가 일본 여행', '2026-12-07')?.kind).toBe('someday'));
test.each(['Q3 보고서', '지금 할 일', '금액 확인', 'monitor 교체', '3월 결산 자료', '13/45 코드', '할 수 있는 일', '오늘의 할 일'.slice(4), '책 읽기 일'])(
  'no date in %s', (text) => expect(findDateToken(text, '2026-12-07')).toBeNull());
test('12/24 typed on 12/26 rolls to next year', () =>
  expect(findDateToken('12/24', '2026-12-26')).toMatchObject({ date: '2027-12-24' }));
test('span covers the token', () =>
  expect(findDateToken('보고서 내일 제출', '2026-12-07')?.span).toEqual({ start: 4, end: 6 }));
test('span includes 요일 suffix', () =>
  expect(findDateToken('금요일 회의록', '2026-12-07')?.span).toEqual({ start: 0, end: 3 }));
