import { Temporal } from '@js-temporal/polyfill';
import type { CalendarEvent, Ctx, ExternalEvent, Project, State, TimeBlock, Todo } from './model';
import { effectiveWhen, isEvening, isToday } from './lists';
import { expandEventOccurrences, nextTodoOccurrence } from './recurrence';
import { deadlineDate, todayIn, toZoned, type DateStr, type ZonedStr } from './time';

export type TimelineItem =
  | { kind: 'event'; event: CalendarEvent; start: ZonedStr; end: ZonedStr }
  | { kind: 'external'; event: ExternalEvent }
  | { kind: 'block'; block: TimeBlock; todo: Todo };
export interface TodayView { allDay: TimelineItem[]; timeline: TimelineItem[]; todos: Todo[]; evening: Todo[]; /** Open projects due today or overdue, soonest first. */ projects: Project[] }
export interface UpcomingDay { date: DateStr; timeline: TimelineItem[]; todos: Todo[]; deadlines: Todo[]; repeats: Todo[]; /** Open projects due this day. */ projects: Project[] }

const KIND_RANK = { external: 0, event: 1, block: 2 } as const;
export const itemStart = (i: TimelineItem): ZonedStr => (i.kind === 'event' ? i.start : i.kind === 'external' ? i.event.start : i.block.start);
const itemEnd = (i: TimelineItem): ZonedStr => (i.kind === 'event' ? i.end : i.kind === 'external' ? i.event.end : i.block.end);
const isAllDay = (i: TimelineItem) => i.kind !== 'block' && i.event.allDay;
const byOrder = <T extends { order: string }>(a: T, b: T) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);

/** True when [start, end) overlaps the local day `date` in `zone`. */
export function overlapsDay(start: ZonedStr, end: ZonedStr, date: DateStr, zone: string): boolean {
  const dayStart = Temporal.PlainDate.from(date).toZonedDateTime(zone);
  const dayEnd = dayStart.add({ days: 1 });
  const s = toZoned(start).epochMilliseconds;
  const e = Math.max(toZoned(end).epochMilliseconds, s + 1);
  return s < dayEnd.epochMilliseconds && e > dayStart.epochMilliseconds;
}


/** Runs `f`, or gives `fallback` when one malformed record (e.g. an imported time without its zone) would throw. */
function tolerant<T>(f: () => T, fallback: T): T { try { return f(); } catch { return fallback; } }

/** Timed and all-day items on one date: Outlook events, personal event occurrences and time blocks. Malformed records are skipped, never fatal. */
export function itemsOn(state: State, date: DateStr, zone: string): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const x of state.external) if (tolerant(() => overlapsDay(x.start, x.end, date, zone), false)) items.push({ kind: 'external', event: x });
  for (const ev of state.events)
    if (!ev.trashedAt) for (const o of tolerant(() => expandEventOccurrences(ev, date, date, zone), []))
      if (tolerant(() => overlapsDay(o.start, o.end, date, zone), false)) items.push({ kind: 'event', event: ev, start: o.start, end: o.end });
  for (const b of state.blocks) {
    const t = state.todos.find((x) => x.id === b.todoId);
    if (t && !t.trashedAt && !b.trashedAt && tolerant(() => overlapsDay(b.start, b.end, date, zone), false)) items.push({ kind: 'block', block: b, todo: t });
  }
  return items.sort((a, b) =>
    toZoned(itemStart(a)).epochMilliseconds - toZoned(itemStart(b)).epochMilliseconds || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
}

/** Open projects whose deadline is today or already past, soonest first. They belong to Today and its count. */
export function dueProjects(state: State, ctx: Ctx): Project[] {
  const today = todayIn(ctx.now, ctx.zone);
  const due = (p: Project) => deadlineDate(p.deadline!, ctx.zone);
  return state.projects.filter((p) => p.status === 'open' && !p.trashedAt && p.deadline && due(p) <= today)
    .sort((a, b) => (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : byOrder(a, b)));
}

export function buildToday(state: State, ctx: Ctx): TodayView {
  const today = todayIn(ctx.now, ctx.zone);
  const items = itemsOn(state, today, ctx.zone);
  const inToday = state.todos.filter((t) => isToday(t, state, ctx)).sort(byOrder);
  return {
    projects: dueProjects(state, ctx),
    allDay: items.filter(isAllDay),
    timeline: items.filter((i) => !isAllDay(i)),
    todos: inToday.filter((t) => !isEvening(t, state, ctx)),
    evening: inToday.filter((t) => isEvening(t, state, ctx)),
  };
}

/** Date of a scheduled repeating todo's next occurrence (after-completion repeats are unknown until done). */
export function nextRepeatDate(t: Todo, zone: string): DateStr | null {
  if (!t.repeat || t.repeat.mode !== 'schedule' || t.when.kind !== 'date') return null;
  return nextTodoOccurrence(t.repeat, t.when.date, t.when.date, zone).when;
}

export function buildUpcoming(state: State, ctx: Ctx, days: number): UpcomingDay[] {
  const start = Temporal.PlainDate.from(todayIn(ctx.now, ctx.zone));
  const out: UpcomingDay[] = [];
  const open = state.todos.filter((t) => t.status === 'open' && !t.trashedAt);
  const dueProjects = state.projects.filter((p) => p.status === 'open' && !p.trashedAt && p.deadline);
  for (let i = 1; i <= days; i++) {
    const date = start.add({ days: i }).toString();
    const whenOn = (t: Todo) => { const w = effectiveWhen(t, state); return w.kind === 'date' && w.date === date; };
    const d: UpcomingDay = {
      date,
      timeline: itemsOn(state, date, ctx.zone),
      todos: open.filter(whenOn).sort(byOrder),
      deadlines: open.filter((t) => t.deadline && deadlineDate(t.deadline, ctx.zone) === date && !whenOn(t)).sort(byOrder),
      repeats: open.filter((t) => t.repeat && nextRepeatDate(t, ctx.zone) === date).sort(byOrder),
      projects: dueProjects.filter((p) => deadlineDate(p.deadline!, ctx.zone) === date).sort(byOrder),
    };
    if (d.timeline.length || d.todos.length || d.deadlines.length || d.repeats.length || d.projects.length) out.push(d);
  }
  return out;
}

/** Which service an imported external event came from, by id prefix (`k:` Kakao, otherwise Outlook). */
export const externalSourceLabel = (id: string): 'Outlook' | '카카오' => (id.startsWith('k:') ? '카카오' : 'Outlook');
