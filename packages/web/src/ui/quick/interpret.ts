import { Temporal } from '@js-temporal/polyfill';
import { parseQuickEntry, toZoned, type Ctx, type Deadline, type When, type ZonedStr } from '@todo/core';

export interface Range { start: number; end: number }
export type Kind = 'todo' | 'event';
export interface Interpretation {
  title: string; kind: Kind; when: When; deadline?: Deadline;
  event?: { start: ZonedStr; end: ZonedStr; allDay: boolean };
  /** Recognized ranges of the raw text (clickable to ignore). */
  spans: Range[];
  /** Whether a date or time was recognized at all (the kind toggle only matters then). */
  dated: boolean;
}
const IGNORED = '\u0002';
export const rangeKey = (text: string, r: Range) => `${r.start}:${r.end}:${text.slice(r.start, r.end)}`;

/** Parse `text`, treating `ignored` ranges as plain words, then apply a kind override. */
export function interpret(text: string, ignored: Set<string>, kindOverride: Kind | null, ctx: Ctx): Interpretation {
  let masked = text;
  for (const key of ignored) {
    const [s, e, ...rest] = key.split(':'); const start = Number(s), end = Number(e);
    if (text.slice(start, end) !== rest.join(':')) continue; // stale after editing
    masked = masked.slice(0, start) + IGNORED.repeat(end - start) + masked.slice(end);
  }
  const r = parseQuickEntry(masked, ctx);
  let title = text;
  for (const s of r.spans) title = title.slice(0, s.start) + ' '.repeat(s.end - s.start) + title.slice(s.end);
  title = title.replace(/\s+/g, ' ').trim();
  const dated = r.spans.length > 0 && r.when.kind !== 'someday';
  const base: Interpretation = { title, kind: r.kind, when: r.when, deadline: r.deadline, spans: r.spans.map(({ start, end }) => ({ start, end })), dated };
  if (r.kind === 'event') base.event = { start: r.eventStart!, end: r.eventEnd!, allDay: false };
  const kind = kindOverride ?? r.kind;
  if (kind === r.kind) return base;
  if (kind === 'todo') {
    const date = toZoned(r.eventStart!).toPlainDate().toString();
    return { ...base, kind, when: { kind: 'date', date, evening: false }, event: undefined };
  }
  // todo → all-day event on the recognized day (When date, deadline date, or today)
  const day = r.when.kind === 'date' ? r.when.date
    : r.deadline ? (r.deadline.kind === 'date' ? r.deadline.date : toZoned(r.deadline.at).toPlainDate().toString())
    : Temporal.Now.plainDateISO(ctx.zone).toString();
  const start = Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: ctx.zone });
  return { ...base, kind, when: { kind: 'none' }, deadline: undefined, event: { start: start.toString(), end: start.add({ days: 1 }).toString(), allDay: true } };
}
