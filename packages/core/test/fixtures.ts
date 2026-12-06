import { Temporal } from '@js-temporal/polyfill';
import type { Ctx, State, Todo, Project } from '../src/model';

export const ctx: Ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: 'Asia/Seoul' };
let n = 0;
export function todo(p: Partial<Todo> = {}): Todo {
  n++;
  return { id: `t${n}`, title: `todo ${n}`, notes: '', location: { kind: 'area', areaId: 'a1' },
    when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [], status: 'open',
    order: `a${n}`, links: [], ...p };
}
export function project(p: Partial<Project> = {}): Project {
  n++;
  return { id: `p${n}`, title: `project ${n}`, notes: '', when: { kind: 'none' }, tagIds: [],
    status: 'open', order: `a${n}`, ...p };
}
export function state(p: Partial<State> = {}): State {
  return { areas: [], projects: [], headings: [], todos: [], tags: [], events: [], blocks: [], external: [], ...p };
}
export const day = (date: string, evening = false) => ({ kind: 'date', date, evening }) as const;
