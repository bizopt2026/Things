import { Temporal } from '@js-temporal/polyfill';
import { shouldMarkBusy, type WorkHours } from './calendar';
import type { CalendarEvent, State } from './model';
import { expandEventOccurrences } from './recurrence';
import { toZoned, type ZonedStr } from './time';
import { overlapsDay } from './views';

export interface Wanted { key: string; start: ZonedStr; end: ZonedStr }

/**
 * Busy placeholders Outlook should hold for [from, to] (dates): work-hours personal events (per occurrence), time blocks and Kakao events (never company `o:` events).
 * Keys are stable across a reschedule (a one-off event by its id, a series occurrence by id + date), so moving an
 * event updates its placeholder — and one the user deleted stays deleted.
 */
export function wantedBusy(state: State, wh: WorkHours, from: string, to: string): Wanted[] {
  const out: Wanted[] = [];
  for (const ev of state.events)
    if (!ev.trashedAt) for (const o of expandEventOccurrences(ev, from, to, wh.zone))
      if (shouldMarkBusy({ ...ev, start: o.start, end: o.end }, wh)) {
        const key = ev.repeat ? `event:${ev.id}:${toZoned(o.start).withTimeZone(wh.zone).toPlainDate().toString()}` : `event:${ev.id}`;
        out.push({ key, start: o.start, end: o.end });
      }
  const inWindow = (s: ZonedStr, e: ZonedStr) => {
    for (let d = Temporal.PlainDate.from(from); Temporal.PlainDate.compare(d, Temporal.PlainDate.from(to)) <= 0; d = d.add({ days: 1 }))
      if (overlapsDay(s, e, d.toString(), wh.zone)) return true;
    return false;
  };
  for (const b of state.blocks) {
    const t = state.todos.find((x) => x.id === b.todoId);
    if (!t || t.trashedAt || b.trashedAt || t.status === 'canceled' || !inWindow(b.start, b.end)) continue;
    const asEvent: CalendarEvent = { id: b.id, title: '', start: b.start, end: b.end, allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' };
    if (shouldMarkBusy(asEvent, wh)) out.push({ key: `block:${b.id}`, start: b.start, end: b.end });
  }
  for (const ev of state.external) {
    if (!ev.id.startsWith('k:') || !inWindow(ev.start, ev.end)) continue;
    const asEvent: CalendarEvent = { id: ev.id, title: '', start: ev.start, end: ev.end, allDay: ev.allDay, notes: '', alertMinutes: null, outlookBusy: ev.outlookBusy ?? 'auto' };
    if (shouldMarkBusy(asEvent, wh)) out.push({ key: `kakao:${ev.id}`, start: ev.start, end: ev.end });
  }
  return out;
}
