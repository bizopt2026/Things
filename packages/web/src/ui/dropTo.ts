import type { Ctx, Project, State, Todo } from '@todo/core';
import { moveTodo, setWhen } from '../store/actions';
import type { Store } from '../store/store';
import { byOrder } from './lists';
import { withRo } from './korean';
import { todayStr } from './time';
import type { useUi } from './uiState';

/** Where a dragged row goes: a place (수신함, project, area) or 오늘. */
export type DropTarget = { kind: 'move'; location: Todo['location']; label: string } | { kind: 'today' };

/** The to-dos a drop of `id` acts on: the whole selection when the row is part of it, else that row alone. */
export function dropIds(ui: ReturnType<typeof useUi>, id: string): string[] {
  const selection = ui.selected ? [ui.selected, ...ui.multi] : [...ui.multi];
  return selection.includes(id) ? [...new Set(selection)] : [id];
}

/** Move the dragged row (and its selection) to `target`, say so in a toast, and remember the project for the touch tray. */
export function dropTodos(store: Store, ui: ReturnType<typeof useUi>, ctx: Ctx, id: string, target: DropTarget) {
  const ids = dropIds(ui, id);
  if (target.kind === 'today') ids.forEach((t) => setWhen(store, t, { kind: 'date', date: todayStr(ctx), evening: false }));
  else ids.forEach((t) => moveTodo(store, t, target.location));
  if (target.kind === 'move' && target.location.kind === 'project') rememberProject(target.location.projectId);
  if (ui.selecting) { ui.setSelecting(false); ui.select(null); }
  const what = ids.length > 1 ? `${ids.length}개를 ` : '';
  ui.showToast(target.kind === 'today' ? `${what}오늘로 옮겼습니다` : `${what}${withRo(target.label)} 옮겼습니다`);
}

// Projects moved into most recently, newest first. Per device: it only orders the touch tray.
const RECENT_KEY = 'todo.recentProjects';
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]; } catch { return []; } };
export function rememberProject(id: string) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 10))); } catch { /* private mode */ }
}

/** Up to `n` open projects for the touch tray: the ones moved into lately, then the rest in sidebar order. */
export function trayProjects(s: State, n = 3, skip?: string): Project[] {
  const open = s.projects.filter((p) => p.status === 'open' && p.id !== skip);
  const recent = readRecent().map((id) => open.find((p) => p.id === id)).filter((p): p is Project => !!p);
  return [...recent, ...open.filter((p) => !recent.includes(p)).sort(byOrder)].slice(0, n);
}
