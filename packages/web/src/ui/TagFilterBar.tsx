import { useEffect, useMemo, type ReactNode } from 'react';
import { effectiveTagIds, todoHasTag, type Todo } from '@todo/core';
import { useReplica } from '../store/useStore';
import { useRoute } from './Router';
import { useUi, type UiState } from './uiState';

/** Tags a to-do made on this list gets, so the active filter keeps it in view. */
export const filterTagIds = (ui: Pick<UiState, 'tagFilters'>, path: string): string[] => { const id = ui.tagFilters[path]; return id ? [id] : []; };

/** Tag chips for a list: the tags its to-dos carry (own, project, area) and their parents, by name. */
export function useTagFilter(todos: Todo[]): { bar: ReactNode; keep: (t: Todo) => boolean } {
  const s = useReplica().state; const { path } = useRoute(); const ui = useUi();
  const tags = useMemo(() => {
    const live = new Map(s.tags.filter((t) => !t.trashedAt).map((t) => [t.id, t]));
    const used = new Set<string>();
    for (const todo of todos) for (const id of effectiveTagIds(todo, s)) {
      // Walk up to the root; the seen-check ends a parent cycle.
      for (let cur = live.get(id); cur && !used.has(cur.id); cur = cur.parentId ? live.get(cur.parentId) : undefined) used.add(cur.id);
    }
    return [...used].map((id) => live.get(id)!).sort((a, b) => a.title.localeCompare(b.title, 'ko'));
  }, [todos, s]);
  const chosen = ui.tagFilters[path];
  const active = chosen && tags.some((t) => t.id === chosen) ? chosen : undefined;
  // A filter whose tag left the list no longer applies: forget it, so new to-dos don't get that tag.
  useEffect(() => { if (chosen && !active) ui.setTagFilter(path, null); }, [chosen, active, path, ui]);
  const keep = (t: Todo) => !active || todoHasTag(t, active, s);
  if (!tags.length) return { bar: null, keep };
  const bar = (
    <div className="tag-filter" role="group" aria-label="태그 필터">
      <button className="chip" aria-pressed={!active} onClick={() => ui.setTagFilter(path, null)}>전체</button>
      {tags.map((t) => <button key={t.id} className="chip" aria-pressed={active === t.id} onClick={() => ui.setTagFilter(path, t.id)}>{t.title}</button>)}
    </div>
  );
  return { bar, keep };
}
