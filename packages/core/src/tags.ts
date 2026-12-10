import type { Id, State, Tag, Todo } from './model';

/** The tag and all its live descendants (visited-set BFS, so a parent cycle terminates). Trashed tags are skipped. */
export function tagAndDescendants(state: State, tagId: Id): Set<Id> {
  const live = state.tags.filter((t) => !t.trashedAt);
  const out = new Set<Id>([tagId]);
  const queue: Id[] = [tagId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const t of live) {
      if (t.parentId === cur && !out.has(t.id)) { out.add(t.id); queue.push(t.id); }
    }
  }
  return out;
}

/** The to-do's own tags plus its project's and area's tags (direct area, or the project's area). */
export function effectiveTagIds(todo: Todo, state: State): Set<Id> {
  const ids = new Set<Id>(todo.tagIds);
  const addArea = (areaId?: Id) => {
    const a = areaId && state.areas.find((x) => x.id === areaId);
    if (a) a.tagIds.forEach((id) => ids.add(id));
  };
  if (todo.location.kind === 'project') {
    const { projectId } = todo.location;
    const p = state.projects.find((x) => x.id === projectId);
    if (p) { p.tagIds.forEach((id) => ids.add(id)); addArea(p.areaId); }
  } else if (todo.location.kind === 'area') addArea(todo.location.areaId);
  return ids;
}

/** True when the to-do has the tag or any descendant of it, directly or through its project/area. */
export function todoHasTag(todo: Todo, tagId: Id, state: State): boolean {
  const wanted = tagAndDescendants(state, tagId);
  for (const id of effectiveTagIds(todo, state)) if (wanted.has(id)) return true;
  return false;
}

/** Whether `parentId` may become the parent of `tagId`: not itself and not one of its descendants. */
export function canParent(state: State, tagId: Id, parentId: Id): boolean {
  return !tagAndDescendants(state, tagId).has(parentId);
}

/** The live tag bound to a lowercase single-character shortcut `[a-z0-9]`. */
export function tagForShortcut(state: State, key: string): Tag | undefined {
  if (!/^[a-z0-9]$/.test(key)) return undefined;
  return state.tags.find((t) => !t.trashedAt && t.shortcut === key);
}

/** The live tags named like the area (trimmed, case ignored), with their descendants: tagging a to-do 업무 files it under the 업무 area. */
export function areaTagIds(state: State, areaId: Id): Set<Id> {
  const area = state.areas.find((a) => a.id === areaId);
  const name = area?.title.trim().toLowerCase();
  const out = new Set<Id>();
  if (!name) return out;
  for (const t of state.tags) if (!t.trashedAt && t.title.trim().toLowerCase() === name) tagAndDescendants(state, t.id).forEach((id) => out.add(id));
  return out;
}

/** Whether the to-do is listed loose in the area: it lives there, or it carries the area's tag and is not already in one of the area's projects. */
export function inArea(todo: Todo, areaId: Id, state: State, tagIds = areaTagIds(state, areaId)): boolean {
  if (todo.location.kind === 'area') return todo.location.areaId === areaId || todo.tagIds.some((id) => tagIds.has(id));
  if (todo.location.kind === 'project') {
    const { projectId } = todo.location;
    if (state.projects.find((p) => p.id === projectId)?.areaId === areaId) return false;
  }
  return todo.tagIds.some((id) => tagIds.has(id));
}
