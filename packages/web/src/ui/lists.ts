import { dueProjects, effectiveWhen, isAnytime, isInbox, isSomeday, isToday, type Ctx, type State, type Todo } from '@todo/core';

export const byOrder = (a: { order: string }, b: { order: string }) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
export const openTodosOf = (s: State, projectId: string) => s.todos.filter((t) => !t.trashedAt && t.location.kind === 'project' && t.location.projectId === projectId);

export function projectProgress(s: State, projectId: string): number {
  const all = openTodosOf(s, projectId).filter((t) => t.status !== 'canceled');
  return all.length ? Math.round((all.filter((t) => t.status === 'done').length / all.length) * 100) : 0;
}
export function counts(s: State, ctx: Ctx) {
  let inbox = 0, today = 0;
  for (const t of s.todos) { if (isInbox(t, s, ctx)) inbox++; if (isToday(t, s, ctx)) today++; }
  // Projects due today or overdue are listed on 오늘, so they count there too.
  return { inbox, today: today + dueProjects(s, ctx).length };
}
export const inboxTodos = (s: State, ctx: Ctx) => s.todos.filter((t) => isInbox(t, s, ctx)).sort(byOrder);
export const somedayTodos = (s: State, ctx: Ctx) => s.todos.filter((t) => isSomeday(t, s, ctx)).sort(byOrder);
export const anytimeTodos = (s: State, ctx: Ctx) => s.todos.filter((t) => isAnytime(t, s, ctx)).sort(byOrder);
/** Short "where it lives" label shown on rows outside their own list. */
export function contextLabel(t: Todo, s: State): string | undefined {
  if (t.location.kind === 'project') { const { projectId } = t.location; return s.projects.find((p) => p.id === projectId)?.title; }
  if (t.location.kind === 'area') { const { areaId } = t.location; return s.areas.find((a) => a.id === areaId)?.title; }
  return undefined;
}
export const isStarredToday = (t: Todo, s: State, today: string) => { const w = effectiveWhen(t, s); return w.kind === 'date' && w.date <= today; };
