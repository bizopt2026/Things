import type { Span } from './dates';

export interface TimeToken { hour: number; minute: number; span: Span }

const PERIOD: Record<string, 'am' | 'pm'> = { 오전: 'am', 아침: 'am', 새벽: 'am', 오후: 'pm', 저녁: 'pm', 밤: 'pm' };
const to24 = (h: number, p?: 'am' | 'pm') => (p === 'pm' ? (h % 12) + 12 : p === 'am' ? h % 12 : h);
/** Korean period word + hour. 밤 12시 is midnight. */
const koHour = (word: string, h: number) => (word === '밤' && h === 12 ? 0 : to24(h, PERIOD[word]));
/** Bare "N시": 1–6시 almost always means afternoon in everyday Korean. */
const bareKoHour = (h: number) => (h >= 1 && h <= 6 ? h + 12 : h);

const RULES: [RegExp, (m: RegExpExecArray) => [number, number] | null][] = [
  [/(오전|오후|아침|새벽|저녁|밤)\s?(\d{1,2})시(?!간)(?:\s?(\d{1,2})분|\s?(반))?/g,
    (m) => [koHour(m[1]!, +m[2]!), m[4] ? 30 : +(m[3] ?? 0)]],
  [/(?<![\d:])(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?![A-Za-z])/gi,
    (m) => [to24(+m[1]!, m[3]!.toLowerCase() as 'am' | 'pm'), +(m[2] ?? 0)]],
  [/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g, (m) => [+m[1]!, +m[2]!]],
  [/(?<![\d:])(\d{1,2})시(?!간)(?:\s?(\d{1,2})분|\s?(반))?/g, (m) => [bareKoHour(+m[1]!), m[3] ? 30 : +(m[2] ?? 0)]],
];

/** Earliest time token; ties → longest. */
export function findTimeToken(text: string): TimeToken | null {
  let best: TimeToken | null = null;
  for (const [re, f] of RULES) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const r = f(m);
      if (!r || r[0] > 23 || r[1] > 59) continue;
      const span = { start: m.index, end: m.index + m[0].length };
      if (!best || span.start < best.span.start || (span.start === best.span.start && span.end > best.span.end))
        best = { hour: r[0], minute: r[1], span };
      break;
    }
  }
  return best;
}
