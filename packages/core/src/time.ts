import { Temporal } from '@js-temporal/polyfill';

/** "YYYY-MM-DD" — floating local date. */
export type DateStr = string;
/** Temporal.ZonedDateTime#toString(), e.g. "2026-12-11T15:00:00+09:00[Asia/Seoul]". */
export type ZonedStr = string;
export type Deadline = { kind: 'date'; date: DateStr } | { kind: 'at'; at: ZonedStr };
export type DeadlineState = 'normal' | 'soon' | 'overdue';

export const SOON_THRESHOLD_MINUTES = 120;

export const toZoned = (s: ZonedStr): Temporal.ZonedDateTime => Temporal.ZonedDateTime.from(s);
export const toDate = (s: DateStr): Temporal.PlainDate => Temporal.PlainDate.from(s);

export function todayIn(now: Temporal.Instant, zone: string): DateStr {
  return now.toZonedDateTimeISO(zone).toPlainDate().toString();
}

export function deadlineDate(d: Deadline, zone: string): DateStr {
  return d.kind === 'date' ? d.date : toZoned(d.at).withTimeZone(zone).toPlainDate().toString();
}

export function deadlineState(d: Deadline, now: Temporal.Instant, zone: string): DeadlineState {
  if (d.kind === 'date') {
    const cmp = Temporal.PlainDate.compare(toDate(d.date), toDate(todayIn(now, zone)));
    return cmp < 0 ? 'overdue' : cmp === 0 ? 'soon' : 'normal';
  }
  const ms = toZoned(d.at).toInstant().epochMilliseconds - now.epochMilliseconds;
  if (ms < 0) return 'overdue';
  if (deadlineDate(d, zone) === todayIn(now, zone)) return 'soon';
  return ms <= SOON_THRESHOLD_MINUTES * 60_000 ? 'soon' : 'normal';
}
