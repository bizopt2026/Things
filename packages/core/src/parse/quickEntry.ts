import { Temporal } from '@js-temporal/polyfill';
import type { Ctx, When } from '../model';
import { todayIn, type Deadline, type ZonedStr } from '../time';
import { findDateToken, TIME_MARK, type Span } from './dates';
import { findTimeToken } from './times';

export type QuickEntryKind = 'todo' | 'event';
export interface QuickEntryResult {
  title: string;
  kind: QuickEntryKind;
  when: When;
  deadline?: Deadline;
  eventStart?: ZonedStr;
  eventEnd?: ZonedStr;
  spans: Span[];
}

export const EVENT_DEFAULT_MINUTES = 60;
const MARKERS = [/까지/g, /마감/g, /(?<![A-Za-z])(?:due|by)(?![A-Za-z])/gi];

const mask = (text: string, s: Span, ch = ' ') => text.slice(0, s.start) + ch.repeat(s.end - s.start) + text.slice(s.end);

export function parseQuickEntry(text: string, ctx: Ctx): QuickEntryResult {
  const time = findTimeToken(text);
  const date = findDateToken(time ? mask(text, time.span, TIME_MARK) : text, todayIn(ctx.now, ctx.zone));
  const spans: Span[] = [date?.span, time?.span].filter((s): s is Span => !!s);

  const markerSpans: Span[] = [];
  if (spans.length)
    for (const re of MARKERS) {
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) markerSpans.push({ start: m.index, end: m.index + m[0].length });
    }
  const all = [...spans, ...markerSpans].sort((a, b) => a.start - b.start);
  let title = text;
  for (const s of all) title = mask(title, s);
  title = title.replace(/\s+/g, ' ').trim();

  const result: QuickEntryResult = { title, kind: 'todo', when: { kind: 'none' }, spans: all };
  if (!date && !time) return result;
  if (date?.kind === 'someday') return { ...result, when: { kind: 'someday' } };

  const today = Temporal.PlainDate.from(todayIn(ctx.now, ctx.zone));
  let day = date ? Temporal.PlainDate.from(date.date) : today;
  const isDeadline = markerSpans.length > 0;

  if (!time) {
    return isDeadline
      ? { ...result, deadline: { kind: 'date', date: day.toString() } }
      : { ...result, when: { kind: 'date', date: day.toString(), evening: date!.evening } };
  }
  const at = (d: Temporal.PlainDate) =>
    d.toZonedDateTime({ timeZone: ctx.zone, plainTime: Temporal.PlainTime.from({ hour: time.hour, minute: time.minute }) });
  let start = at(day);
  if (!date && start.epochMilliseconds <= ctx.now.epochMilliseconds) start = at((day = day.add({ days: 1 })));
  if (isDeadline) return { ...result, deadline: { kind: 'at', at: start.toString() } };
  return { ...result, kind: 'event', eventStart: start.toString(), eventEnd: start.add({ minutes: EVENT_DEFAULT_MINUTES }).toString() };
}
