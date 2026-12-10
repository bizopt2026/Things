import { Temporal } from '@js-temporal/polyfill';

/** "YYYY-MM-DD" — floating local date. */
export type DateStr = string;
/** Temporal.ZonedDateTime#toString(), e.g. "2026-12-11T15:00:00+09:00[Asia/Seoul]". */
export type ZonedStr = string;
export type Deadline = { kind: 'date'; date: DateStr } | { kind: 'at'; at: ZonedStr };
export type DeadlineState = 'normal' | 'soon' | 'overdue';

export const SOON_THRESHOLD_MINUTES = 120;

export const toZoned = (s: ZonedStr): Temporal.ZonedDateTime => Temporal.ZonedDateTime.from(s);

const epochCache = new Map<string, number>();
/** `toZoned(s).epochMilliseconds`, remembered: views read the same few thousand times on every change. Throws as toZoned does. */
export function epochMs(s: ZonedStr): number {
  let v = epochCache.get(s);
  if (v === undefined) {
    v = toZoned(s).epochMilliseconds;
    if (epochCache.size > 100_000) epochCache.clear();
    epochCache.set(s, v);
  }
  return v;
}
const dayCache = new Map<string, number>();
/** Epoch ms of the start of local day `date` in `zone`, remembered. */
export function dayStartMs(date: DateStr, zone: string): number {
  const k = `${date}|${zone}`;
  let v = dayCache.get(k);
  if (v === undefined) {
    v = Temporal.PlainDate.from(date).toZonedDateTime(zone).epochMilliseconds;
    if (dayCache.size > 10_000) dayCache.clear();
    dayCache.set(k, v);
  }
  return v;
}
const localDateCache = new Map<string, DateStr>();
/** The local date of a zoned time seen in `zone`, remembered. */
export function localDate(z: ZonedStr, zone: string): DateStr {
  const k = `${z}|${zone}`;
  let v = localDateCache.get(k);
  if (v === undefined) {
    v = toZoned(z).withTimeZone(zone).toPlainDate().toString();
    if (localDateCache.size > 100_000) localDateCache.clear();
    localDateCache.set(k, v);
  }
  return v;
}
/** Epoch ms of the end of local day `date` (the next day's start). */
const nextDay = new Map<string, string>();
export function dayEndMs(date: DateStr, zone: string): number {
  let n = nextDay.get(date);
  if (n === undefined) { n = Temporal.PlainDate.from(date).add({ days: 1 }).toString(); if (nextDay.size > 10_000) nextDay.clear(); nextDay.set(date, n); }
  return dayStartMs(n, zone);
}
export const toDate = (s: DateStr): Temporal.PlainDate => Temporal.PlainDate.from(s);

const todayCache = new WeakMap<Temporal.Instant, Map<string, DateStr>>();
/** Today's date at `now` in `zone`. Remembered per instant: lists ask once per to-do while the clock stands still. */
export function todayIn(now: Temporal.Instant, zone: string): DateStr {
  let m = todayCache.get(now);
  if (!m) { m = new Map(); todayCache.set(now, m); }
  let v = m.get(zone);
  if (v === undefined) { v = now.toZonedDateTimeISO(zone).toPlainDate().toString(); m.set(zone, v); }
  return v;
}

export function deadlineDate(d: Deadline, zone: string): DateStr {
  return d.kind === 'date' ? d.date : localDate(d.at, zone);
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
