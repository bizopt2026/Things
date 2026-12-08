import { Temporal } from '@js-temporal/polyfill';
import type { Ctx, State, Todo, When } from './model';
import { deadlineDate, todayIn, type DateStr } from './time';

const cmpDate = (a: DateStr, b: DateStr) => Temporal.PlainDate.compare(Temporal.PlainDate.from(a), Temporal.PlainDate.from(b));

/** A todo inherits its project's schedule: someday wins, and a later project date wins. */
export function effectiveWhen(todo: Todo, state: State): When {
  if (todo.location.kind !== 'project') return todo.when;
  const { projectId } = todo.location;
  const p = state.projects.find((x) => x.id === projectId);
  if (!p) return todo.when;
  if (p.when.kind === 'someday') return { kind: 'someday' };
  if (p.when.kind === 'date') {
    if (todo.when.kind !== 'date' || cmpDate(p.when.date, todo.when.date) > 0) return { ...p.when, evening: false };
  }
  return todo.when;
}

export const isTrashed = (t: Todo) => !!t.trashedAt;
const open = (t: Todo) => t.status === 'open' && !isTrashed(t);

function startedBy(w: When, today: DateStr): boolean {
  return w.kind === 'none' || w.kind === 'anytime' || (w.kind === 'date' && cmpDate(w.date, today) <= 0);
}

export function isInbox(t: Todo, s: State, _ctx: Ctx): boolean {
  return open(t) && t.location.kind === 'inbox' && effectiveWhen(t, s).kind === 'none';
}

export function isToday(t: Todo, s: State, ctx: Ctx): boolean {
  if (!open(t)) return false;
  const w = effectiveWhen(t, s);
  if (w.kind === 'someday') return false;
  const today = todayIn(ctx.now, ctx.zone);
  if (w.kind === 'date' && cmpDate(w.date, today) <= 0) return true;
  return !!t.deadline && cmpDate(deadlineDate(t.deadline, ctx.zone), today) <= 0;
}

export function isEvening(t: Todo, s: State, ctx: Ctx): boolean {
  const w = effectiveWhen(t, s);
  return isToday(t, s, ctx) && w.kind === 'date' && w.evening && w.date === todayIn(ctx.now, ctx.zone);
}

export function isAnytime(t: Todo, s: State, ctx: Ctx): boolean {
  if (!open(t)) return false;
  const w = effectiveWhen(t, s);
  if (t.location.kind === 'inbox') return w.kind === 'anytime';
  return startedBy(w, todayIn(ctx.now, ctx.zone));
}

export function isSomeday(t: Todo, s: State, _ctx: Ctx): boolean {
  return open(t) && effectiveWhen(t, s).kind === 'someday';
}

export function logbook(s: State): Todo[] {
  const ms = (t: Todo) => (t.completedAt ? Temporal.ZonedDateTime.from(t.completedAt).epochMilliseconds : 0);
  return s.todos.filter((t) => t.status !== 'open' && !isTrashed(t)).sort((a, b) => ms(b) - ms(a));
}

/** Trashed to-dos, most recently trashed first. */
export function trash(s: State): Todo[] {
  const ms = (t: Todo) => (t.trashedAt ? Temporal.ZonedDateTime.from(t.trashedAt).epochMilliseconds : 0);
  return s.todos.filter(isTrashed).sort((a, b) => ms(b) - ms(a));
}

/** The state without deleted areas, projects, headings and tags (they stay stored so a delete can be undone). */
export function liveState(s: State): State {
  const keep = <T extends { trashedAt?: string }>(xs: T[]) => (xs.some((x) => x.trashedAt) ? xs.filter((x) => !x.trashedAt) : xs);
  const areas = keep(s.areas), projects = keep(s.projects), headings = keep(s.headings), tags = keep(s.tags);
  return areas === s.areas && projects === s.projects && headings === s.headings && tags === s.tags ? s : { ...s, areas, projects, headings, tags };
}
