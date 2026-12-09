import { Temporal } from '@js-temporal/polyfill';
import type { CalendarEvent, Id, TimeBlock, Todo } from './model';
import { toZoned, type Deadline, type ZonedStr } from './time';

export interface WorkHours { days: number[] /* 1=Mon..7=Sun */; start: string /* "HH:MM" */; end: string; zone: string }
export const DEFAULT_WORK_HOURS: Omit<WorkHours, 'zone'> = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };
export const DEFAULT_BLOCK_MINUTES = 60;
export const DEFAULT_EVENT_ALERT_MINUTES = 10;
export const DEFAULT_DEADLINE_REMINDER_MINUTES = 60;
export const BUSY_SUBJECT = '바쁨';

export function newBlock(todoId: Id, start: ZonedStr, end?: ZonedStr): Omit<TimeBlock, 'id'> {
  return { todoId, start, end: end ?? toZoned(start).add({ minutes: DEFAULT_BLOCK_MINUTES }).toString() };
}

/** A block on a day makes the todo visible that day: pull its When forward, never push it back. */
export function applyBlockToTodo(todo: Todo, block: TimeBlock, zone: string): Todo {
  const date = toZoned(block.start).withTimeZone(zone).toPlainDate();
  const w = todo.when;
  if (w.kind === 'date' && Temporal.PlainDate.compare(Temporal.PlainDate.from(w.date), date) <= 0) return todo;
  return { ...todo, when: { kind: 'date', date: date.toString(), evening: false } };
}

export function shouldMarkBusy(ev: CalendarEvent, wh: WorkHours): boolean {
  if (ev.outlookBusy !== 'auto') return ev.outlookBusy === 'on';
  if (ev.allDay) return false;
  const s = toZoned(ev.start).withTimeZone(wh.zone);
  const e = toZoned(ev.end).withTimeZone(wh.zone);
  for (let d = s.toPlainDate(); Temporal.PlainDate.compare(d, e.toPlainDate()) <= 0; d = d.add({ days: 1 })) {
    if (!wh.days.includes(d.dayOfWeek)) continue;
    const ws = d.toZonedDateTime({ timeZone: wh.zone, plainTime: Temporal.PlainTime.from(wh.start) }).epochMilliseconds;
    const we = d.toZonedDateTime({ timeZone: wh.zone, plainTime: Temporal.PlainTime.from(wh.end) }).epochMilliseconds;
    if (s.epochMilliseconds < we && e.epochMilliseconds > ws) return true;
  }
  return false;
}

/** What gets written to Outlook: never the personal event's own title, notes or place. */
export function busyPayload() {
  return { subject: BUSY_SUBJECT, body: '', location: '', sensitivity: 'private', showAs: 'busy' } as const;
}

export function defaultDeadlineReminder(d: Deadline): ZonedStr | null {
  return d.kind === 'at' ? toZoned(d.at).subtract({ minutes: DEFAULT_DEADLINE_REMINDER_MINUTES }).toString() : null;
}
