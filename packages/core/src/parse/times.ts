import type { Span } from './dates';

/** A time of day; `minutes` is the length when an end time was typed too ("14시부터 17시까지", "오후 2~5시"). */
export interface TimeToken { hour: number; minute: number; span: Span; minutes?: number }

type Period = 'am' | 'pm';
const PERIOD: Record<string, Period> = { 오전: 'am', 아침: 'am', 새벽: 'am', 오후: 'pm', 저녁: 'pm', 밤: 'pm' };
const to24 = (h: number, p?: Period) => (p === 'pm' ? (h % 12) + 12 : p === 'am' ? h % 12 : h);
/** Korean period word + hour. 밤 12시 is midnight. */
const koHour = (word: string, h: number) => (word === '밤' && h === 12 ? 0 : to24(h, PERIOD[word]));
/** Bare "N시": 1–6시 almost always means afternoon in everyday Korean. */
const bareKoHour = (h: number) => (h >= 1 && h <= 6 ? h + 12 : h);

/** A matched time: `hour` read as a start time; `raw`, with `explicit` false, may still be either half of the day. */
interface Hit { hour: number; minute: number; raw: number; explicit: boolean }

const PERIOD_WORD = '(오전|오후|아침|새벽|저녁|밤)';
const KO_MIN = '(?:\\s?(\\d{1,2})분|\\s?(반))?';
const RULES: [string, (m: RegExpExecArray) => Hit][] = [
  [`${PERIOD_WORD}\\s?(\\d{1,2})시(?!간)${KO_MIN}`,
    (m) => ({ hour: koHour(m[1]!, +m[2]!), minute: m[4] ? 30 : +(m[3] ?? 0), raw: +m[2]!, explicit: true })],
  ['(?<![\\d:])(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)(?![A-Za-z])',
    (m) => ({ hour: to24(+m[1]!, m[3]!.toLowerCase() as Period), minute: +(m[2] ?? 0), raw: +m[1]!, explicit: true })],
  ['(?<![\\d:])(\\d{1,2}):(\\d{2})(?![\\d:])', (m) => ({ hour: +m[1]!, minute: +m[2]!, raw: +m[1]!, explicit: +m[1]! > 12 })],
  [`(?<![\\d:])(\\d{1,2})시(?!간)${KO_MIN}`,
    (m) => ({ hour: bareKoHour(+m[1]!), minute: m[3] ? 30 : +(m[2] ?? 0), raw: +m[1]!, explicit: +m[1]! > 12 })],
];
const GLOBAL = RULES.map(([src, f]) => [new RegExp(src, 'gi'), f] as const);
const STICKY = RULES.map(([src, f]) => [new RegExp(src, 'yi'), f] as const);
const valid = (h: Hit) => h.hour <= 23 && h.minute <= 59;

/** "오후 2~5시", "14-17시": two hours sharing one 시 (and one period word). */
const SHORT_RANGE = new RegExp(`(?:${PERIOD_WORD}\\s?)?(?<![\\d:])(\\d{1,2})\\s?[~\\-–]\\s?(\\d{1,2})시(?!간)${KO_MIN}`, 'g');
/** Between the two times of a range: 부터/에서 and/or a dash or tilde. */
const RANGE_SEP = /\s?(?:(?:부터|에서)\s?(?:[~\-–]\s?)?|[~\-–]\s?)/y;
const UNTIL = /\s?까지/y;

/** Minutes from the start's midnight to the end: a bare hour takes whichever half of the day comes first after the start. */
function endMinutes(start: number, end: Hit): number {
  const at = (h: number) => h * 60 + end.minute;
  const options = end.explicit || end.raw > 12 ? [end.hour] : [end.raw % 12, (end.raw % 12) + 12];
  const later = options.find((h) => at(h) > start);
  return later !== undefined ? at(later) : at(options[0]!) + 24 * 60;
}

/** A time that starts exactly at `pos`. */
function timeAt(text: string, pos: number): { hit: Hit; end: number } | null {
  let best: { hit: Hit; end: number } | null = null;
  for (const [re, f] of STICKY) {
    re.lastIndex = pos;
    const m = re.exec(text);
    if (!m) continue;
    const hit = f(m);
    if (valid(hit) && (!best || pos + m[0].length > best.end)) best = { hit, end: pos + m[0].length };
  }
  return best;
}

/** Earliest time token; ties → longest. A following end time ("~17시", "부터 5시까지") makes it a range. */
export function findTimeToken(text: string): TimeToken | null {
  let best: TimeToken | null = null;
  for (const [re, f] of GLOBAL) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const hit = f(m);
      if (!valid(hit)) continue;
      const span = { start: m.index, end: m.index + m[0].length };
      if (!best || span.start < best.span.start || (span.start === best.span.start && span.end > best.span.end))
        best = { hour: hit.hour, minute: hit.minute, span };
      break;
    }
  }
  if (best) {
    RANGE_SEP.lastIndex = best.span.end;
    const sep = RANGE_SEP.exec(text);
    const end = sep && timeAt(text, best.span.end + sep[0].length);
    if (end) best = { ...best, span: { start: best.span.start, end: end.end }, minutes: endMinutes(best.hour * 60 + best.minute, end.hit) - (best.hour * 60 + best.minute) };
  }
  SHORT_RANGE.lastIndex = 0;
  for (let m = SHORT_RANGE.exec(text); m; m = SHORT_RANGE.exec(text)) {
    if (best && m.index > best.span.start) break;
    const period = m[1];
    const startHour = period ? koHour(period, +m[2]!) : +m[2]! > 12 ? +m[2]! : bareKoHour(+m[2]!);
    const end: Hit = { hour: period ? koHour(period, +m[3]!) : +m[3]!, minute: m[5] ? 30 : +(m[4] ?? 0), raw: +m[3]!, explicit: !!period || +m[3]! > 12 };
    if (startHour > 23 || !valid(end)) continue;
    best = { hour: startHour, minute: 0, span: { start: m.index, end: m.index + m[0].length }, minutes: endMinutes(startHour * 60, end) - startHour * 60 };
    break;
  }
  if (best?.minutes !== undefined) {
    UNTIL.lastIndex = best.span.end;
    const until = UNTIL.exec(text);
    if (until) best = { ...best, span: { start: best.span.start, end: best.span.end + until[0].length } };
  }
  return best;
}
