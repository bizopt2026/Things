import { parseDeadline, parseWhen } from '../src/dates';
import { ctxAt } from './helpers';

const c = ctxAt(); // Friday 2026-12-11 10:00 Seoul

describe('parseDeadline', () => {
  it('reads ISO dates and times', () => {
    expect(parseDeadline('2026-12-15', c)).toEqual({ kind: 'date', date: '2026-12-15' });
    expect(parseDeadline(' 2026-12-15 15:00 ', c)).toEqual({ kind: 'at', at: '2026-12-15T15:00:00+09:00[Asia/Seoul]' });
  });
  it('reads Korean words with the app quick-entry parser', () => {
    expect(parseDeadline('내일', c)).toEqual({ kind: 'date', date: '2026-12-12' });
    expect(parseDeadline('다음주 월', c)).toEqual({ kind: 'date', date: '2026-12-14' });
    expect(parseDeadline('모레까지', c)).toEqual({ kind: 'date', date: '2026-12-13' });
    expect(parseDeadline('내일 오후 3시', c)).toEqual({ kind: 'at', at: '2026-12-12T15:00:00+09:00[Asia/Seoul]' });
  });
  it('rejects text that is not a date, and impossible dates', () => {
    expect(() => parseDeadline('회의', c)).toThrow(/마감일을 읽지 못했습니다/);
    expect(() => parseDeadline('언젠가', c)).toThrow();
    expect(() => parseDeadline('2026-02-30', c)).toThrow(/날짜를 읽지 못했습니다/);
    expect(() => parseDeadline('2026-12-15 25:00', c)).toThrow();
  });
});

describe('parseWhen', () => {
  it('reads start dates', () => {
    expect(parseWhen('오늘', c)).toEqual({ kind: 'date', date: '2026-12-11', evening: false });
    expect(parseWhen('내일 저녁', c)).toEqual({ kind: 'date', date: '2026-12-12', evening: true });
    expect(parseWhen('2026-12-20', c)).toEqual({ kind: 'date', date: '2026-12-20', evening: false });
    expect(parseWhen('언젠가', c)).toEqual({ kind: 'someday' });
  });
  it('refuses times (they make calendar events in the app) and plain words', () => {
    expect(() => parseWhen('내일 3시', c)).toThrow(/시각은 넣지 않습니다/);
    expect(() => parseWhen('회의', c)).toThrow();
  });
});
