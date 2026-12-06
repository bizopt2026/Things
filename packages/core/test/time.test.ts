import { Temporal } from '@js-temporal/polyfill';
import { todayIn, deadlineDate, deadlineState } from '../src/time';
const at = (s: string) => Temporal.Instant.from(s);

test('todayIn uses the zone local date', () => {
  expect(todayIn(at('2026-12-06T16:00:00Z'), 'Asia/Seoul')).toBe('2026-12-07');
  expect(todayIn(at('2026-12-06T16:00:00Z'), 'America/New_York')).toBe('2026-12-06');
});
test('timed deadline keeps its instant across zones', () => {
  const d = { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' } as const;
  expect(deadlineDate(d, 'Asia/Seoul')).toBe('2026-12-11');
  expect(deadlineDate(d, 'America/New_York')).toBe('2026-12-11');
  expect(deadlineDate(d, 'America/Los_Angeles')).toBe('2026-12-10');
});
test('deadlineState thresholds', () => {
  const d = { kind: 'at', at: '2026-12-11T15:00:00+09:00[Asia/Seoul]' } as const;
  expect(deadlineState(d, at('2026-12-11T03:00:00Z'), 'Asia/Seoul')).toBe('normal');
  expect(deadlineState(d, at('2026-12-11T04:00:00Z'), 'Asia/Seoul')).toBe('soon');
  expect(deadlineState(d, at('2026-12-11T06:00:01Z'), 'Asia/Seoul')).toBe('overdue');
  const day = { kind: 'date', date: '2026-12-11' } as const;
  expect(deadlineState(day, at('2026-12-10T05:00:00Z'), 'Asia/Seoul')).toBe('normal');
  expect(deadlineState(day, at('2026-12-11T05:00:00Z'), 'Asia/Seoul')).toBe('soon');
  expect(deadlineState(day, at('2026-12-11T15:30:00Z'), 'Asia/Seoul')).toBe('overdue');
});
