import { generateKeyBetween } from 'fractional-indexing';
import {
  applyBlockToTodo, defaultDeadlineReminder, newBlock, nextTodoOccurrence, toZoned,
  type Area, type CalendarEvent, type OutlookBusy, type Deadline, type Heading, type Location, type Project, type Tag, type Todo, type When, type ZonedStr,
} from '@todo/core';
import { Temporal } from '@js-temporal/polyfill';
import type { OpDraft, Store } from './store';

const uid = () => crypto.randomUUID();
/** The device's time zone. Building a DateTimeFormat costs far more than a render, so it is read at most once a minute. */
let zoneCache: { zone: string; at: number } | undefined;
export const localZone = () => {
  const now = Date.now();
  if (!zoneCache || now - zoneCache.at > 60_000) zoneCache = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, at: now };
  return zoneCache.zone;
};
const nowZoned = (zone = localZone()) => Temporal.Now.zonedDateTimeISO(zone).toString({ smallestUnit: 'second' });
const todo = (s: Store, id: string) => s.replica.state.todos.find((t) => t.id === id);

/** Order key between neighbours (ids); with no neighbours, after the last row overall. */
export function orderBetween(s: Store, rows: { id: string; order: string }[], place?: { before?: string; after?: string }): string {
  const sorted = [...rows].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  const key = (id?: string) => (id ? sorted.find((r) => r.id === id)?.order ?? null : null);
  let lo = key(place?.after), hi = key(place?.before);
  if (place?.after && !place.before) { const i = sorted.findIndex((r) => r.id === place.after); hi = sorted[i + 1]?.order ?? null; }
  if (place?.before && !place.after) { const i = sorted.findIndex((r) => r.id === place.before); lo = i > 0 ? sorted[i - 1]!.order : null; }
  if (!place) lo = sorted[sorted.length - 1]?.order ?? null;
  return generateKeyBetween(lo, hi);
}

const put = (collection: OpDraft['collection'], id: string, fields: Record<string, unknown>): OpDraft => ({ kind: 'put', collection, id, fields });

export function createTodo(s: Store, init: Partial<Todo> & { title: string }, place?: { before?: string; after?: string; top?: boolean }): string {
  const id = init.id ?? uid();
  const rows = s.replica.state.todos;
  const order = place?.top ? generateKeyBetween(null, [...rows].sort((a, b) => (a.order < b.order ? -1 : 1))[0]?.order ?? null) : orderBetween(s, rows, place);
  const t: Todo = { id, notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [],
    status: 'open', links: [], ...init, order };
  s.commit([put('todos', id, { ...t })], '할 일 추가');
  return id;
}

/** A new to-do with a time block, in one undo step (quick entry: "회의 자료 준비 오후 3시"; `end` when a range was typed). */
export function createTodoWithBlock(s: Store, init: Partial<Todo> & { title: string }, start: ZonedStr, place?: { top?: boolean }, end?: ZonedStr): string {
  const id = uid();
  const rows = s.replica.state.todos;
  const order = place?.top ? generateKeyBetween(null, [...rows].sort((a, b) => (a.order < b.order ? -1 : 1))[0]?.order ?? null) : orderBetween(s, rows);
  const t: Todo = { notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [],
    status: 'open', links: [], ...init, id, order };
  const bid = uid();
  const b = { id: bid, ...newBlock(id, start, end) };
  const withWhen = applyBlockToTodo(t, b, localZone());
  s.commit([put('todos', id, { ...withWhen }), put('blocks', bid, { ...b })], '할 일 추가');
  return id;
}

export function updateTodo(s: Store, id: string, patch: Partial<Todo>, label = '할 일 변경') {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) fields[k] = v === undefined ? null : v;
  s.commit([put('todos', id, fields)], label);
}

/** Fields read from a typed title (and its time block), in one undo step: a new row typed as "보고서 내일 14시~17시". */
export function fillTodo(s: Store, id: string, patch: Partial<Todo>, block?: { start: ZonedStr; end: ZonedStr }, zone = localZone(), label = '할 일 추가') {
  const t = todo(s, id);
  if (!t) return;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) fields[k] = v === undefined ? null : v;
  const ops: OpDraft[] = [];
  if (block) {
    const bid = uid();
    const b = { id: bid, ...newBlock(id, block.start, block.end) };
    const moved = applyBlockToTodo({ ...t, ...patch }, b, zone);
    if (moved.when !== (patch.when ?? t.when)) fields.when = moved.when;
    ops.push(put('blocks', bid, { ...b }));
  }
  s.commit([put('todos', id, fields), ...ops], label);
}

export function completeTodo(s: Store, id: string, zone = localZone()) {
  const t = todo(s, id);
  if (!t) return;
  const ops: OpDraft[] = [put('todos', id, { status: 'done', completedAt: nowZoned(zone), ...(t.repeat ? { repeat: null } : {}) })];
  if (t.repeat) {
    const today = Temporal.Now.plainDateISO(zone).toString();
    const last = t.when.kind === 'date' ? t.when.date : today;
    const next = nextTodoOccurrence(t.repeat, last, today, zone);
    const nid = uid();
    ops.push(put('todos', nid, { ...t, id: nid, status: 'open', completedAt: null, checklist: t.checklist.map((c) => ({ ...c, done: false })),
      when: { kind: 'date', date: next.when, evening: t.when.kind === 'date' ? t.when.evening : false },
      deadline: next.deadline ?? null, reminders: next.deadline ? [defaultDeadlineReminder(next.deadline)].filter(Boolean) : [] }));
  }
  s.commit(ops, '완료');
}
export const reopenTodo = (s: Store, id: string) => s.commit([put('todos', id, { status: 'open', completedAt: null })], '다시 열기');
export const cancelTodo = (s: Store, id: string, zone = localZone()) => s.commit([put('todos', id, { status: 'canceled', completedAt: nowZoned(zone) })], '취소');
/** Permanent delete (blank new rows, emptying Trash). Not undoable: tombstones win over later puts. */
export const deleteTodo = (s: Store, id: string) => s.commit([{ kind: 'del', collection: 'todos', id }], '삭제');
/** Move to Trash: a field put, so it syncs and Ctrl+Z restores it. */
export const trashTodo = (s: Store, ids: string[], zone = localZone()) =>
  s.commit(ids.map((id) => put('todos', id, { trashedAt: nowZoned(zone) })), '휴지통으로 이동');
export const restoreTodo = (s: Store, id: string) => s.commit([put('todos', id, { trashedAt: null })], '휴지통에서 되살리기');
export function emptyTrash(s: Store) {
  const ids = s.replica.state.todos.filter((t) => t.trashedAt).map((t) => t.id);
  const st = s.replica.state;
  const blocks = st.blocks.filter((b) => b.trashedAt || ids.includes(b.todoId)).map((b) => b.id);
  const events = st.events.filter((e) => e.trashedAt).map((e) => e.id);
  const del = (collection: 'todos' | 'blocks' | 'events') => (id: string): OpDraft => ({ kind: 'del', collection, id });
  s.commit([...ids.map(del('todos')), ...blocks.map(del('blocks')), ...events.map(del('events'))], '휴지통 비우기');
}

export const setWhen = (s: Store, id: string, when: When) => updateTodo(s, id, { when }, '날짜 변경');

export function setDeadline(s: Store, id: string, d?: Deadline) {
  const t = todo(s, id);
  if (!t) return;
  const prevAuto = t.deadline ? defaultDeadlineReminder(t.deadline) : null;
  const reminders = t.reminders.filter((r) => r !== prevAuto);
  const auto = d ? defaultDeadlineReminder(d) : null;
  if (auto && !reminders.includes(auto)) reminders.push(auto);
  updateTodo(s, id, { deadline: d, reminders }, '마감 변경');
}

export function moveTodo(s: Store, id: string, location: Location, place?: { before?: string; after?: string }) {
  const order = orderBetween(s, s.replica.state.todos.filter((t) => t.id !== id), place);
  // 언제든지 with no project/area only means "not in 수신함": a real place (or 수신함 itself) replaces it.
  const cur = s.replica.state.todos.find((t) => t.id === id);
  updateTodo(s, id, { location, order, ...(cur?.when.kind === 'anytime' ? { when: { kind: 'none' as const } } : {}) }, '이동');
}
export function reorderTodo(s: Store, id: string, place: { before?: string; after?: string }) {
  updateTodo(s, id, { order: orderBetween(s, s.replica.state.todos.filter((t) => t.id !== id), place) }, '순서 변경');
}

export function createProject(s: Store, init: Partial<Project> & { title: string }): string {
  const id = uid();
  const p: Project = { id, notes: '', when: { kind: 'none' }, tagIds: [], status: 'open', ...init, order: orderBetween(s, s.replica.state.projects) };
  s.commit([put('projects', id, { ...p })], '프로젝트 추가');
  return id;
}
/** Only for a project that holds nothing (an untitled one left right after 새 프로젝트). */
export const deleteProject = (s: Store, id: string) => s.commit([{ kind: 'del', collection: 'projects', id }], '프로젝트 삭제');

/** New to-dos never given a title, notes or checklist (left open when the app closed): removed on start. */
export function purgeBlankTodos(s: Store, keep?: string | null) {
  const blank = s.replica.state.todos.filter((t) => t.id !== keep && t.status === 'open' && !t.trashedAt && !t.title.trim() && !t.notes.trim() && !t.checklist.length && !t.links.length);
  if (blank.length) s.commit(blank.map((t) => ({ kind: 'del' as const, collection: 'todos' as const, id: t.id })), '빈 할 일 정리');
}

export const updateProject = (s: Store, id: string, patch: Partial<Project>) => {
  const f: Record<string, unknown> = {}; for (const [k, v] of Object.entries(patch)) f[k] = v ?? null;
  s.commit([put('projects', id, f)], '프로젝트 변경');
};
const fieldsOf = (patch: Record<string, unknown>) => { const f: Record<string, unknown> = {}; for (const [k, v] of Object.entries(patch)) f[k] = v ?? null; return f; };
export const updateArea = (s: Store, id: string, patch: Partial<Area>) => s.commit([put('areas', id, fieldsOf(patch))], '영역 변경');
export const updateHeading = (s: Store, id: string, patch: Partial<Heading>) => s.commit([put('headings', id, fieldsOf(patch))], '머리글 변경');
export const updateTag = (s: Store, id: string, patch: Partial<Tag>) => s.commit([put('tags', id, fieldsOf(patch))], '태그 변경');
/** Removes the tag from every given to-do if all of them carry it, otherwise adds it to all. One undo step. Returns whether it was added, or null when there was nothing to change. */
export function toggleTag(s: Store, todoIds: string[], tagId: string): boolean | null {
  const todos = todoIds.map((id) => todo(s, id)).filter((t): t is Todo => !!t && !t.trashedAt);
  const all = todos.length > 0 && todos.every((t) => t.tagIds.includes(tagId));
  const drafts = todos.filter((t) => all || !t.tagIds.includes(tagId))
    .map((t) => put('todos', t.id, { tagIds: all ? t.tagIds.filter((x) => x !== tagId) : [...t.tagIds, tagId] }));
  if (!drafts.length) return null;
  s.commit(drafts, all ? '태그 떼기' : '태그 붙이기');
  return !all;
}
/** Only for an area that holds nothing (an untitled one left right after 영역). */
export const deleteArea = (s: Store, id: string) => s.commit([{ kind: 'del', collection: 'areas', id }], '영역 삭제');
/** Only for a heading never named and holding nothing. */
export const deleteHeading = (s: Store, id: string) => s.commit([{ kind: 'del', collection: 'headings', id }], '머리글 삭제');

/** Archives a heading: its open to-dos are completed (no next repeat) and it leaves the project. One undo step. */
export function archiveHeading(s: Store, id: string, zone = localZone()) {
  const at = nowZoned(zone);
  const open = s.replica.state.todos.filter((t) => t.location.kind === 'project' && t.location.headingId === id && t.status === 'open' && !t.trashedAt);
  s.commit([...open.map((t) => put('todos', t.id, { status: 'done', completedAt: at, ...(t.repeat ? { repeat: null } : {}) })), put('headings', id, { archived: true })], '머리글 보관');
}
export const unarchiveHeading = (s: Store, id: string) => s.commit([put('headings', id, { archived: false })], '머리글 되돌리기');

/** Deletes a project and moves its open to-dos to the Trash, as one undoable step. */
export function trashProject(s: Store, id: string, zone = localZone()) {
  const at = nowZoned(zone);
  const todos = s.replica.state.todos.filter((t) => t.location.kind === 'project' && t.location.projectId === id && !t.trashedAt && t.status === 'open');
  s.commit([put('projects', id, { trashedAt: at }), ...todos.map((t) => put('todos', t.id, { trashedAt: at }))], '프로젝트 삭제');
}
/** Deletes an area; its projects stand alone and its to-dos go to the Inbox. Undoable. */
export function trashArea(s: Store, id: string, zone = localZone()) {
  const st = s.replica.state;
  s.commit([
    put('areas', id, { trashedAt: nowZoned(zone) }),
    ...st.projects.filter((p) => p.areaId === id).map((p) => put('projects', p.id, { areaId: null })),
    ...st.todos.filter((t) => t.location.kind === 'area' && t.location.areaId === id).map((t) => put('todos', t.id, { location: { kind: 'inbox' } })),
  ], '영역 삭제');
}
/** Deletes a heading; its to-dos stay in the project, above the other headings. Undoable. */
export function trashHeading(s: Store, id: string, zone = localZone()) {
  const st = s.replica.state; const h = st.headings.find((x) => x.id === id);
  if (!h) return;
  s.commit([
    put('headings', id, { trashedAt: nowZoned(zone) }),
    ...st.todos.filter((t) => t.location.kind === 'project' && t.location.headingId === id).map((t) => put('todos', t.id, { location: { kind: 'project', projectId: h.projectId } })),
  ], '머리글 삭제');
}
/** Deletes a tag and takes it off everything that had it. Undoable. */
export function trashTag(s: Store, id: string, zone = localZone()) {
  const st = s.replica.state;
  const without = (ids: string[]) => ids.filter((x) => x !== id);
  s.commit([
    put('tags', id, { trashedAt: nowZoned(zone) }),
    ...st.tags.filter((t) => t.parentId === id).map((t) => put('tags', t.id, { parentId: null })),
    ...st.todos.filter((t) => t.tagIds.includes(id)).map((t) => put('todos', t.id, { tagIds: without(t.tagIds) })),
    ...st.projects.filter((p) => p.tagIds.includes(id)).map((p) => put('projects', p.id, { tagIds: without(p.tagIds) })),
    ...st.areas.filter((a) => a.tagIds.includes(id)).map((a) => put('areas', a.id, { tagIds: without(a.tagIds) })),
  ], '태그 삭제');
}

export function createArea(s: Store, title: string): string {
  const id = uid();
  const a: Area = { id, title, tagIds: [], order: orderBetween(s, s.replica.state.areas) };
  s.commit([put('areas', id, { ...a })], '영역 추가');
  return id;
}
export function createHeading(s: Store, projectId: string, title: string, place?: { before?: string; after?: string }): string {
  const id = uid();
  const h: Heading = { id, projectId, title, archived: false, order: orderBetween(s, s.replica.state.headings.filter((x) => x.projectId === projectId), place) };
  s.commit([put('headings', id, { ...h })], '머리글 추가');
  return id;
}
export function createTag(s: Store, title: string, parentId?: string): string {
  const id = uid();
  const t: Tag = { id, title, ...(parentId ? { parentId } : {}) };
  s.commit([put('tags', id, { ...t })], '태그 추가');
  return id;
}
export function createEvent(s: Store, init: Omit<CalendarEvent, 'id'>): string {
  const id = uid();
  s.commit([put('events', id, { ...init, id })], '일정 추가');
  return id;
}
export const updateEvent = (s: Store, id: string, patch: Partial<CalendarEvent>) => {
  const f: Record<string, unknown> = {}; for (const [k, v] of Object.entries(patch)) f[k] = v ?? null;
  s.commit([put('events', id, f)], '일정 변경');
};
/** Whether a 카카오 event blocks Outlook as 바쁨; 'auto' clears the field. */
export const setExternalBusy = (s: Store, id: string, v: OutlookBusy) =>
  s.commit([put('external', id, { outlookBusy: v === 'auto' ? null : v })], 'Outlook 바쁨 표시');
/** Soft delete (trashedAt), so Ctrl+Z brings it back; emptying Trash removes it for good. */
export const deleteEvent = (s: Store, id: string, zone = localZone()) => s.commit([put('events', id, { trashedAt: nowZoned(zone) })], '일정 삭제');

export function addBlock(s: Store, todoId: string, start: ZonedStr, zone = localZone()): string {
  const t = todo(s, todoId);
  const id = uid();
  const b = { id, ...newBlock(todoId, start) };
  const ops: OpDraft[] = [put('blocks', id, { ...b })];
  if (t) { const moved = applyBlockToTodo(t, b, zone); if (moved.when !== t.when) ops.push(put('todos', todoId, { when: moved.when })); }
  s.commit(ops, '시간 잡기');
  return id;
}
export const updateBlock = (s: Store, id: string, start: ZonedStr, end: ZonedStr) =>
  s.commit([put('blocks', id, { start, end })], '시간 변경');
export const deleteBlock = (s: Store, id: string, zone = localZone()) => s.commit([put('blocks', id, { trashedAt: nowZoned(zone) })], '시간 삭제');
export const blockMinutes = (start: ZonedStr, end: ZonedStr) => (toZoned(end).epochMilliseconds - toZoned(start).epochMilliseconds) / 60_000;
