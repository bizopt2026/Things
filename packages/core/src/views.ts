import { Temporal } from '@js-temporal/polyfill';
import type { CalendarEvent, Ctx, ExternalEvent, State, TimeBlock, Todo } from './model';
import { effectiveWhen, isEvening, isToday } from './lists';
import { deadlineDate, todayIn, toZoned, type DateStr, type ZonedStr } from './time';

export type TimelineItem =
  | { kind: 'event'; event: CalendarEvent; start: ZonedStr; end: ZonedStr }
  | { kind: 'external'; event: ExternalEvent }
  | { kind: 'block'; block: TimeBlock; todo: Todo };
export interface TodayView { allDay: TimelineItem[]; timeline: TimelineItem[]; todos: Todo[]; evening: Todo[] }
export interface UpcomingDay { date: DateStr; timeline: TimelineItem[]; todos: Todo[]; deadlines: Todo[]; repeats: Todo[] }

const KIND_RANK = { external: 0, event: 1, block: 2 } as const;
export const itemStart = (i: TimelineItem): ZonedStr => (i.kind === 'event' ? i.start : i.kind === 'external' ? i.event.start : i.block.start);
const itemEnd = (i: TimelineItem): ZonedStr => (i.kind === 'event' ? i.end : i.kind === 'external' ? i.event.end : i.block.end);
const isAllDay = (i: TimelineItem) => i.kind !== 'block' && i.event.allDay;
const byOrder = (a: Todo, b: Todo) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);

/** True when [start, end) overlaps the local day `date` in `zone`. */
export function overlapsDay(start: ZonedStr, end: ZonedStr, date: DateStr, zone: string): boolean {
  const dayStart = Temporal.PlainDate.from(date).toZonedDateTime(zone);
  const dayEnd = dayStart.add({ days: 1 });
  const s = toZoned(start).epochMilliseconds;
  const e = Math.max(toZoned(end).epochMilliseconds, s + 1);
  return s < dayEnd.epochMilliseconds && e > dayStart.epochMilliseconds;
}

/** Hook replaced in recurrence work: concrete occurrences of an event overlapping `date`. */
export type EventExpander = (ev: CalendarEvent, from: DateStr, to: DateStr, zone: string) => { start: ZonedStr; end: ZonedStr }[];
const noRepeat: EventExpander = (ev) => [{ start: ev.start, end: ev.end }];
let expandEvent: EventExpander = noRepeat;
export function setEventExpander(f: EventExpander) { expandEvent = f; }

function itemsOn(state: State, date: DateStr, zone: string): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const x of state.external) if (overlapsDay(x.start, x.end, date, zone)) items.push({ kind: 'external', event: x });
  for (const ev of state.events)
    for (const o of expandEvent(ev, date, date, zone))
      if (overlapsDay(o.start, o.end, date, zone)) items.push({ kind: 'event', event: ev, start: o.start, end: o.end });
  for (const b of state.blocks) {
    const t = state.todos.find((x) => x.id === b.todoId);
    if (t && overlapsDay(b.start, b.end, date, zone)) items.push({ kind: 'block', block: b, todo: t });
  }
  return items.sort((a, b) =>
    toZoned(itemStart(a)).epochMilliseconds - toZoned(itemStart(b)).epochMilliseconds || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
}

export function buildToday(state: State, ctx: Ctx): TodayView {
  const today = todayIn(ctx.now, ctx.zone);
  const items = itemsOn(state, today, ctx.zone);
  const inToday = state.todos.filter((t) => isToday(t, state, ctx)).sort(byOrder);
  return {
    allDay: items.filter(isAllDay),
    timeline: items.filter((i) => !isAllDay(i)),
    todos: inToday.filter((t) => !isEvening(t, state, ctx)),
    evening: inToday.filter((t) => isEvening(t, state, ctx)),
  };
}

/** Hook for repeating todos' next occurrence date (set by recurrence). */
export type RepeatProjector = (t: Todo, zone: string) => DateStr | null;
let projectRepeat: RepeatProjector = () => null;
export function setRepeatProjector(f: RepeatProjector) { projectRepeat = f; }

export function buildUpcoming(state: State, ctx: Ctx, days: number): UpcomingDay[] {
  const start = Temporal.PlainDate.from(todayIn(ctx.now, ctx.zone));
  const out: UpcomingDay[] = [];
  const open = state.todos.filter((t) => t.status === 'open');
  for (let i = 1; i <= days; i++) {
    const date = start.add({ days: i }).toString();
    const whenOn = (t: Todo) => { const w = effectiveWhen(t, state); return w.kind === 'date' && w.date === date; };
    const d: UpcomingDay = {
      date,
      timeline: itemsOn(state, date, ctx.zone),
      todos: open.filter(whenOn).sort(byOrder),
      deadlines: open.filter((t) => t.deadline && deadlineDate(t.deadline, ctx.zone) === date && !whenOn(t)).sort(byOrder),
      repeats: open.filter((t) => t.repeat && projectRepeat(t, ctx.zone) === date).sort(byOrder),
    };
    if (d.timeline.length || d.todos.length || d.deadlines.length || d.repeats.length) out.push(d);
  }
  return out;
}
