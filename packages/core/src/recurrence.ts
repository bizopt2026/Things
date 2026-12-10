import { Temporal } from '@js-temporal/polyfill';
import type { CalendarEvent } from './model';
import { dayEndMs, dayStartMs, epochMs, toZoned, type DateStr, type Deadline, type ZonedStr } from './time';

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';
export interface DeadlineOffset { days: number; time?: string /* "HH:MM" */ }
export type TodoRepeat =
  | { mode: 'schedule'; freq: Freq; interval: number; weekdays?: number[] /* 1=Mon..7=Sun */; monthDay?: number;
      /** First occurrence; keeps month-end and Feb 29 series from drifting. */ anchorDate?: DateStr; deadlineOffset?: DeadlineOffset }
  | { mode: 'afterCompletion'; unit: 'day' | 'week' | 'month'; amount: number; deadlineOffset?: DeadlineOffset };
export interface EventRepeat { freq: Freq; interval: number }

const UNIT = { daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years' } as const;
const PD = Temporal.PlainDate;

function nextScheduled(r: Extract<TodoRepeat, { mode: 'schedule' }>, last: Temporal.PlainDate): Temporal.PlainDate {
  const n = Math.max(1, r.interval);
  if (r.freq === 'weekly' && r.weekdays?.length) {
    const days = [...r.weekdays].sort((a, b) => a - b);
    const laterThisWeek = days.find((d) => d > last.dayOfWeek);
    if (laterThisWeek) return last.add({ days: laterThisWeek - last.dayOfWeek });
    const monday = last.subtract({ days: last.dayOfWeek - 1 }).add({ weeks: n });
    return monday.add({ days: days[0]! - 1 });
  }
  const anchor = r.anchorDate ? PD.from(r.anchorDate) : undefined;
  if (r.freq === 'monthly') {
    const target = last.with({ day: 1 }).add({ months: n });
    return target.with({ day: Math.min(r.monthDay ?? anchor?.day ?? last.day, target.daysInMonth) });
  }
  if (r.freq === 'yearly' && anchor) {
    const target = PD.from({ year: last.year + n, month: anchor.month, day: 1 });
    return target.with({ day: Math.min(anchor.day, target.daysInMonth) });
  }
  return last.add({ [UNIT[r.freq]]: n });
}

export function nextTodoOccurrence(rule: TodoRepeat, lastWhen: DateStr, completedOn: DateStr, zone: string):
  { when: DateStr; deadline?: Deadline } {
  const when = rule.mode === 'schedule'
    ? nextScheduled(rule, PD.from(lastWhen))
    : PD.from(completedOn).add({ [`${rule.unit}s`]: Math.max(1, rule.amount) });
  const out: { when: DateStr; deadline?: Deadline } = { when: when.toString() };
  const off = rule.deadlineOffset;
  if (off) {
    const d = when.add({ days: off.days });
    out.deadline = off.time
      ? { kind: 'at', at: d.toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from(off.time) }).toString() }
      : { kind: 'date', date: d.toString() };
  }
  return out;
}

const MAX_OCCURRENCES = 20000;

/** Occurrences overlapping local days [from, to] in `zone`. Each keeps the event's own wall-clock time. */
export function expandEventOccurrences(ev: CalendarEvent, from: DateStr, to: DateStr, zone: string): { start: ZonedStr; end: ZonedStr }[] {
  const rangeStart = dayStartMs(from, zone);
  const rangeEnd = dayEndMs(to, zone);
  if (!ev.repeat) {
    // One occurrence: decide with cached numbers, and build Temporal values only for one that is in range.
    const s = epochMs(ev.start), e = epochMs(ev.end);
    if (!(s < rangeEnd && Math.max(e, s + 1) > rangeStart)) return [];
  }
  const s0 = toZoned(ev.start);
  const dur = toZoned(ev.end).epochMilliseconds - s0.epochMilliseconds;
  const out: { start: ZonedStr; end: ZonedStr }[] = [];
  const push = (s: Temporal.ZonedDateTime) => {
    const e = s.add({ milliseconds: dur });
    if (s.epochMilliseconds < rangeEnd && Math.max(e.epochMilliseconds, s.epochMilliseconds + 1) > rangeStart)
      out.push({ start: s.toString(), end: e.toString() });
  };
  if (!ev.repeat) { push(s0); return out; }
  const unit = UNIT[ev.repeat.freq];
  const step = Math.max(1, ev.repeat.interval);
  // Skip ahead for fixed-length units so long-running series stay cheap.
  let k = 0;
  if (unit === 'days' || unit === 'weeks') {
    const periodMs = (unit === 'days' ? 1 : 7) * step * 86_400_000;
    k = Math.max(0, Math.floor((rangeStart - dur - s0.epochMilliseconds) / periodMs) - 1);
  }
  for (let i = 0; k < MAX_OCCURRENCES && i < MAX_OCCURRENCES; k++, i++) {
    const s = s0.add({ [unit]: k * step });
    if (s.epochMilliseconds >= rangeEnd) break;
    push(s);
  }
  return out;
}
