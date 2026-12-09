import { Temporal } from '@js-temporal/polyfill';
import { shouldMarkBusy, type WorkHours } from './calendar';
import type { CalendarEvent, State, Todo } from './model';
import { expandEventOccurrences } from './recurrence';
import { toZoned, type ZonedStr } from './time';
import { overlapsDay } from './views';

export interface Wanted { key: string; start: ZonedStr; end: ZonedStr }

/** The area whose items Outlook shows as busy: the live area titled 업무. */
export const WORK_AREA_TITLE = '업무';
export function workArea(state: State): string | undefined {
  return state.areas.find((a) => !a.trashedAt && a.title.trim() === WORK_AREA_TITLE)?.id;
}
/** A to-do of the work area: filed in it directly or in one of its projects. */
export function isWorkTodo(state: State, t: Pick<Todo, 'location'>): boolean {
  const w = workArea(state);
  if (!w) return false;
  if (t.location.kind === 'area') return t.location.areaId === w;
  if (t.location.kind === 'project') { const { projectId } = t.location; return state.projects.find((p) => p.id === projectId)?.areaId === w; }
  return false;
}
export const isWorkEvent = (state: State, ev: Pick<CalendarEvent, 'areaId'>) => !!ev.areaId && ev.areaId === workArea(state);
/**
 * Whether Outlook should hold this event as busy: 'on' always, 'off' never, 'auto' only for a work-area event
 * (to-do time blocks count as the to-do's area) during work hours. Personal items stay off the work calendar.
 */
export function marksBusy(state: State, ev: CalendarEvent, wh: WorkHours, work = isWorkEvent(state, ev)): boolean {
  if (ev.outlookBusy === 'auto' && !work) return false;
  return shouldMarkBusy(ev, wh);
}

/**
 * Busy placeholders Outlook should hold for [from, to] (dates): work-hours work-area events (per occurrence) and time blocks of work-area to-dos,
 * and Kakao events the user set to always busy (Kakao is a personal calendar; never company `o:` events).
 * Keys are stable across a reschedule (a one-off event by its id, a series occurrence by id + date), so moving an
 * event updates its placeholder — and one the user deleted stays deleted.
 */
export function wantedBusy(state: State, wh: WorkHours, from: string, to: string): Wanted[] {
  const out: Wanted[] = [];
  for (const ev of state.events)
    if (!ev.trashedAt) for (const o of expandEventOccurrences(ev, from, to, wh.zone))
      if (marksBusy(state, { ...ev, start: o.start, end: o.end }, wh)) {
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
    if (marksBusy(state, asEvent, wh, isWorkTodo(state, t))) out.push({ key: `block:${b.id}`, start: b.start, end: b.end });
  }
  for (const ev of state.external) {
    if (!ev.id.startsWith('k:') || !inWindow(ev.start, ev.end)) continue;
    const asEvent: CalendarEvent = { id: ev.id, title: '', start: ev.start, end: ev.end, allDay: ev.allDay, notes: '', alertMinutes: null, outlookBusy: ev.outlookBusy ?? 'auto' };
    if (marksBusy(state, asEvent, wh, false)) out.push({ key: `kakao:${ev.id}`, start: ev.start, end: ev.end });
  }
  return out;
}
