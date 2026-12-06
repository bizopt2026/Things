import { Temporal } from '@js-temporal/polyfill';
import type { DateStr } from '../time';

/** Placeholder the quick-entry parser writes over an already-found time token. */
export const TIME_MARK = '\u0001';

export interface Span { start: number; end: number }
export type DateToken =
  | { kind: 'date'; date: DateStr; evening: boolean; span: Span }
  | { kind: 'someday'; span: Span };

type Resolve = (m: RegExpExecArray, today: Temporal.PlainDate) => { date: Temporal.PlainDate; evening?: boolean } | 'someday' | null;

const KO_DAYS = '월화수목금토일';
const EN_DAYS: [RegExp, number][] = [
  [/^mon/i, 1], [/^tue/i, 2], [/^wed/i, 3], [/^thu/i, 4], [/^fri/i, 5], [/^sat/i, 6], [/^sun/i, 7],
];
const EN_DAY = '(?:mon(?:day)?|tues?(?:day)?|wed(?:nesday)?|thu(?:rs?)?(?:day)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const KO_DAY = `([${KO_DAYS}])(?:요일)?`;
// Korean weekday after 다음주: any word end. Standalone single syllable (e.g. 일, 수 are common words):
// only with 요일, or at text start, or after 마감, or right before a time/까지.
const KO_AFTER = '(?=$|\\s|\\d|\\u0001|까지|오전|오후|아침|저녁|밤)';
const KO_TIMEISH = '(?=\\s?(?:\\d|\\u0001|까지|오전|오후|아침|저녁|밤))';
const EN_B = '(?<![A-Za-z0-9])';
const EN_A = '(?![A-Za-z])';

export const weekdayOf = (s: string): number => {
  const ko = KO_DAYS.indexOf(s[0]!);
  if (ko >= 0) return ko + 1;
  return EN_DAYS.find(([re]) => re.test(s))![1];
};
/** Nearest given weekday on or after today. */
export const onOrAfter = (today: Temporal.PlainDate, wd: number) => today.add({ days: (wd - today.dayOfWeek + 7) % 7 });
/** Given weekday in the next Monday-based week. */
const nextWeek = (today: Temporal.PlainDate, wd: number) => today.add({ days: 7 - today.dayOfWeek + wd });

function monthDay(today: Temporal.PlainDate, m: number, d: number): Temporal.PlainDate | null {
  if (m < 1 || m > 12 || d < 1) return null;
  let c: Temporal.PlainDate;
  try { c = Temporal.PlainDate.from({ year: today.year, month: m, day: d }, { overflow: 'reject' }); } catch { return null; }
  return Temporal.PlainDate.compare(c, today) < 0 ? c.with({ year: today.year + 1 }, { overflow: 'constrain' }) : c;
}

const RULES: [RegExp, Resolve][] = [
  [new RegExp(`다음\\s?주\\s?${KO_DAY}${KO_AFTER}`, 'g'), (m, t) => ({ date: nextWeek(t, weekdayOf(m[1]!)) })],
  [new RegExp(`${EN_B}next\\s+(${EN_DAY})${EN_A}`, 'gi'), (m, t) => ({ date: nextWeek(t, weekdayOf(m[1]!)) })],
  [/(\d{1,3})\s?(일|주)\s?(?:후|뒤)/g, (m, t) => ({ date: t.add(m[2] === '일' ? { days: +m[1]! } : { weeks: +m[1]! }) })],
  [new RegExp(`${EN_B}in\\s+(\\d{1,3})\\s+(days?|weeks?)${EN_A}`, 'gi'),
    (m, t) => ({ date: t.add(/^d/i.test(m[2]!) ? { days: +m[1]! } : { weeks: +m[1]! }) })],
  [/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (m, t) => { const d = monthDay(t, +m[1]!, +m[2]!); return d && { date: d }; }],
  [/(?<!\d)(\d{1,2})월\s?(\d{1,2})일/g, (m, t) => { const d = monthDay(t, +m[1]!, +m[2]!); return d && { date: d }; }],
  [/오늘\s?저녁/g, (_m, t) => ({ date: t, evening: true })],
  [new RegExp(`${EN_B}(?:tonight|this evening)${EN_A}`, 'gi'), (_m, t) => ({ date: t, evening: true })],
  [/저녁/g, (_m, t) => ({ date: t, evening: true })],
  [/오늘/g, (_m, t) => ({ date: t })],
  [/내일/g, (_m, t) => ({ date: t.add({ days: 1 }) })],
  [/모레/g, (_m, t) => ({ date: t.add({ days: 2 }) })],
  [new RegExp(`${EN_B}today${EN_A}`, 'gi'), (_m, t) => ({ date: t })],
  [new RegExp(`${EN_B}(?:tomorrow|tmr)${EN_A}`, 'gi'), (_m, t) => ({ date: t.add({ days: 1 }) })],
  [new RegExp(`(?<=^|\\s)([${KO_DAYS}])요일`, 'g'), (m, t) => ({ date: onOrAfter(t, weekdayOf(m[1]!)) })],
  [new RegExp(`(?<=^|마감\\s?)([${KO_DAYS}])${KO_AFTER}`, 'g'), (m, t) => ({ date: onOrAfter(t, weekdayOf(m[1]!)) })],
  [new RegExp(`(?<=\\s)([${KO_DAYS}])${KO_TIMEISH}`, 'g'), (m, t) => ({ date: onOrAfter(t, weekdayOf(m[1]!)) })],
  [new RegExp(`${EN_B}(${EN_DAY})${EN_A}`, 'gi'), (m, t) => ({ date: onOrAfter(t, weekdayOf(m[1]!)) })],
  [/언젠가/g, () => 'someday'],
  [new RegExp(`${EN_B}someday${EN_A}`, 'gi'), () => 'someday'],
];

/** Earliest date token in `text`; on a tie the longer match wins. */
export function findDateToken(text: string, today: DateStr): DateToken | null {
  const t = Temporal.PlainDate.from(today);
  let best: DateToken | null = null;
  for (const [re, resolve] of RULES) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const r = resolve(m, t);
      if (!r) continue;
      const span = { start: m.index, end: m.index + m[0].length };
      const better = !best || span.start < best.span.start ||
        (span.start === best.span.start && span.end > best.span.end);
      if (better) best = r === 'someday' ? { kind: 'someday', span } : { kind: 'date', date: r.date.toString(), evening: !!r.evening, span };
      break;
    }
  }
  // "내일 저녁", "12월 24일 저녁": the evening word right after a date belongs to it.
  if (best?.kind === 'date' && !best.evening) {
    const ev = /^\s?(?:저녁|tonight|evening)(?![A-Za-z])/i.exec(text.slice(best.span.end));
    if (ev) best = { ...best, evening: true, span: { start: best.span.start, end: best.span.end + ev[0].length } };
  }
  return best;
}
