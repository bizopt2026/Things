import { Temporal } from '@js-temporal/polyfill';
import { findPlace, type Place, type PlaceMatch } from './place';
import { parseQuickEntry, toZoned, type Ctx, type Deadline, type EventRepeat, type TodoRepeat, type When, type ZonedStr } from '@todo/core';

export interface Range { start: number; end: number }
export type Kind = 'todo' | 'event';
export interface Interpretation {
  title: string; kind: Kind; when: When; deadline?: Deadline;
  event?: { start: ZonedStr; end: ZonedStr; allDay: boolean; repeat?: EventRepeat };
  repeat?: TodoRepeat;
  /** Recognized ranges of the raw text (clickable to ignore). */
  spans: Range[];
  /** Whether a date or time was recognized at all (the kind toggle only matters then). */
  dated: boolean;
  /** A time of day was typed but the item stays a todo: the time it would take as an event (offered, never applied silently). */
  eventHint?: { start: ZonedStr; end: ZonedStr };
  /** The recognized words that carry the time of day (e.g. "오후 3시"), so they can be kept as plain title text. */
  timeSpan?: Range;
  /** `#업무`: the area or project the item goes into. */
  place?: PlaceMatch;
}
const IGNORED = '\u0002';
export const rangeKey = (text: string, r: Range) => `${r.start}:${r.end}:${text.slice(r.start, r.end)}`;

/** Parse `text`, treating `ignored` ranges as plain words, then apply a kind override. */
export function interpret(text: string, ignored: Set<string>, kindOverride: Kind | null, ctx: Ctx, places: Place[] = []): Interpretation {
  let masked = text;
  for (const key of ignored) {
    const [s, e, ...rest] = key.split(':'); const start = Number(s), end = Number(e);
    if (text.slice(start, end) !== rest.join(':')) continue; // stale after editing
    masked = masked.slice(0, start) + IGNORED.repeat(end - start) + masked.slice(end);
  }
  // `#이름` first, so a place named like a date ("#내일 준비") is not read as one.
  const place = findPlace(masked, places) ?? undefined;
  if (place) masked = masked.slice(0, place.span.start) + IGNORED.repeat(place.span.end - place.span.start) + masked.slice(place.span.end);
  const r = parseQuickEntry(masked, ctx);
  const spans = place ? [...r.spans, place.span].sort((a, b) => a.start - b.start) : r.spans;
  let title = text;
  for (const s of spans) title = title.slice(0, s.start) + ' '.repeat(s.end - s.start) + title.slice(s.end);
  title = title.replace(/\s+/g, ' ').trim();
  const dated = r.spans.length > 0 && r.when.kind !== 'someday';
  const base: Interpretation = { title, kind: r.kind, when: r.when, deadline: r.deadline, spans: spans.map(({ start, end }) => ({ start, end })), dated, ...(r.repeat ? { repeat: r.repeat } : {}), ...(place ? { place } : {}) };
  if (r.kind === 'event') {
    // The span whose removal stops it reading as a timed event is the time of day.
    const t = r.spans.find((sp) => parseQuickEntry(masked.slice(0, sp.start) + IGNORED.repeat(sp.end - sp.start) + masked.slice(sp.end), ctx).kind !== 'event');
    if (t) base.timeSpan = { start: t.start, end: t.end };
  }
  if (r.kind === 'event') base.event = { start: r.eventStart!, end: r.eventEnd!, allDay: false, ...(r.eventRepeat ? { repeat: r.eventRepeat } : {}) };
  // A typed time suggests an event but never makes one on its own: events can mark the work Outlook calendar busy.
  const kind = kindOverride ?? (r.kind === 'event' ? 'todo' : r.kind);
  if (kind === r.kind) return base;
  if (kind === 'todo') {
    const date = toZoned(r.eventStart!).toPlainDate().toString();
    const repeat: TodoRepeat | undefined = r.eventRepeat && { mode: 'schedule', freq: r.eventRepeat.freq, interval: 1, anchorDate: date,
      ...(r.eventRepeat.freq === 'weekly' ? { weekdays: [Temporal.PlainDate.from(date).dayOfWeek] } : {}) };
    return { ...base, kind, when: { kind: 'date', date, evening: false }, event: undefined, eventHint: { start: r.eventStart!, end: r.eventEnd! }, ...(repeat ? { repeat } : {}) };
  }
  // todo → all-day event on the recognized day (When date, deadline date, or today)
  const day = r.when.kind === 'date' ? r.when.date
    : r.deadline ? (r.deadline.kind === 'date' ? r.deadline.date : toZoned(r.deadline.at).toPlainDate().toString())
    : Temporal.Now.plainDateISO(ctx.zone).toString();
  const start = Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: ctx.zone });
  const evRepeat: EventRepeat | undefined = r.repeat?.mode === 'schedule' ? { freq: r.repeat.freq, interval: 1 } : undefined;
  return { ...base, kind, when: { kind: 'none' }, deadline: undefined, repeat: undefined,
    event: { start: start.toString(), end: start.add({ days: 1 }).toString(), allDay: true, ...(evRepeat ? { repeat: evRepeat } : {}) } };
}
