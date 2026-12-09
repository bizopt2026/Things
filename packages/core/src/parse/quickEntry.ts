import { Temporal } from '@js-temporal/polyfill';
import type { Ctx, When } from '../model';
import { todayIn, type Deadline, type ZonedStr } from '../time';
import { findDateToken, onOrAfter, TIME_MARK, weekdayOf, type Span } from './dates';
import type { EventRepeat, Freq, TodoRepeat } from '../recurrence';
import { findTimeToken } from './times';

export type QuickEntryKind = 'todo' | 'event';
export interface QuickEntryResult {
  title: string;
  kind: QuickEntryKind;
  when: When;
  deadline?: Deadline;
  eventStart?: ZonedStr;
  eventEnd?: ZonedStr;
  /** Repeat for a to-do (when/repeat words like 매주 금, 매일). */
  repeat?: TodoRepeat;
  /** Repeat for an event (a repeat word with a time). */
  eventRepeat?: EventRepeat;
  spans: Span[];
}

const KO_FREQ: Record<string, Freq> = { 일: 'daily', 주: 'weekly', 달: 'monthly', 월: 'monthly', 년: 'yearly' };
const EN_FREQ: Record<string, Freq> = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' };
const REPEAT_KO = /매\s?(일|주|달|월|년)(?:\s?([월화수목금토일])(?:요일)?(?=$|\s|\d|\u0001|까지|오전|오후|아침|저녁|밤))?/;
const REPEAT_EN = /(?<![A-Za-z])every\s+(day|week|month|year|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?![A-Za-z])/i;

/** A repeat phrase: its frequency, an optional weekday (1=Mon), and where it is. */
function findRepeat(text: string): { freq: Freq; weekday?: number; span: Span } | null {
  const ko = REPEAT_KO.exec(text);
  if (ko) {
    const freq = KO_FREQ[ko[1]!]!;
    // A weekday belongs to the phrase only after 매주 ("매월 금" keeps 금 for the date parser).
    const wd = ko[2] && freq === 'weekly' ? weekdayOf(ko[2]) : undefined;
    const len = wd ? ko[0].length : ko[0].indexOf(ko[1]!) + 1;
    return { freq, ...(wd ? { weekday: wd } : {}), span: { start: ko.index, end: ko.index + len } };
  }
  const en = REPEAT_EN.exec(text);
  if (en) {
    const w = en[1]!.toLowerCase();
    const freq = EN_FREQ[w];
    return freq ? { freq, span: { start: en.index, end: en.index + en[0].length } }
      : { freq: 'weekly', weekday: weekdayOf(w), span: { start: en.index, end: en.index + en[0].length } };
  }
  return null;
}

export const EVENT_DEFAULT_MINUTES = 60;
// 까지 counts only right after a recognized date/time; 마감/due/by only right before one.
const AFTER_MARKER = /^\s?까지/;
const BEFORE_MARKER = /(?:마감|(?<![A-Za-z])(?:due|by))\s?$/i;

const mask = (text: string, s: Span, ch = ' ') => text.slice(0, s.start) + ch.repeat(s.end - s.start) + text.slice(s.end);

export function parseQuickEntry(text: string, ctx: Ctx): QuickEntryResult {
  const rep = findRepeat(text);
  const plain = rep ? mask(text, rep.span) : text;
  const time = findTimeToken(plain);
  const date = findDateToken(time ? mask(plain, time.span, TIME_MARK) : plain, todayIn(ctx.now, ctx.zone));
  const spans: Span[] = [rep?.span, date?.span, time?.span].filter((s): s is Span => !!s);

  const markerSpans: Span[] = [];
  for (const s of spans) {
    const after = AFTER_MARKER.exec(text.slice(s.end));
    if (after) markerSpans.push({ start: s.end, end: s.end + after[0].length });
    const before = BEFORE_MARKER.exec(text.slice(0, s.start));
    if (before) markerSpans.push({ start: before.index, end: s.start });
  }
  const all = [...spans, ...markerSpans].sort((a, b) => a.start - b.start);
  let title = text;
  for (const s of all) title = mask(title, s);
  title = title.replace(/\s+/g, ' ').trim();

  const result: QuickEntryResult = { title, kind: 'todo', when: { kind: 'none' }, spans: all };
  if (!date && !time && !rep) return result;
  if (date?.kind === 'someday') return { ...result, when: { kind: 'someday' } };

  const today = Temporal.PlainDate.from(todayIn(ctx.now, ctx.zone));
  const dated = date?.kind === 'date';
  let day = dated ? Temporal.PlainDate.from(date.date) : rep?.weekday ? onOrAfter(today, rep.weekday) : today;
  const isDeadline = markerSpans.length > 0;

  if (!time || (rep && isDeadline)) {
    if (rep) {
      const repeat: TodoRepeat = { mode: 'schedule', freq: rep.freq, interval: 1, anchorDate: day.toString(),
        ...(rep.freq === 'weekly' ? { weekdays: [rep.weekday ?? day.dayOfWeek] } : {}) };
      return { ...result, when: { kind: 'date', date: day.toString(), evening: date?.kind === 'date' && date.evening }, repeat };
    }
    return isDeadline
      ? { ...result, deadline: { kind: 'date', date: day.toString() } }
      : { ...result, when: { kind: 'date', date: day.toString(), evening: date?.kind === 'date' && date.evening } };
  }
  const at = (d: Temporal.PlainDate) =>
    d.toZonedDateTime({ timeZone: ctx.zone, plainTime: Temporal.PlainTime.from({ hour: time.hour, minute: time.minute }) });
  let start = at(day);
  if (start.epochMilliseconds <= ctx.now.epochMilliseconds && !dated)
    start = at((day = day.add(rep?.weekday ? { weeks: 1 } : { days: 1 })));
  if (isDeadline) return { ...result, deadline: { kind: 'at', at: start.toString() } };
  return { ...result, kind: 'event', eventStart: start.toString(), eventEnd: start.add({ minutes: time.minutes ?? EVENT_DEFAULT_MINUTES }).toString(),
    ...(rep ? { eventRepeat: { freq: rep.freq, interval: 1 } } : {}) };
}
