import { generateKeyBetween } from 'fractional-indexing';
import { defaultDeadlineReminder, nextTodoOccurrence, type Ctx, type Deadline, type Location, type Op, type State, type Todo, type When } from '@todo/core';
import { InputError } from './dates';
import { findArea, findProject, findTag, findTodo } from './read';

/**
 * The app's own write rules (packages/web/src/store/actions.ts: createTodo, completeTodo, setDeadline), as op drafts.
 * They go to the server through POST /api/sync, the same path every device uses; nothing writes the database directly.
 * Keep these in step with actions.ts; test/write.test.ts checks the same outcomes.
 */
export type Draft = Op extends infer O ? (O extends Op ? Omit<O, 'hlc'> : never) : never;

/** Same limits as POST /api/quick (packages/server/src/quick.ts). */
export const TITLE_MAX = 500;
export const NOTES_MAX = 100_000;

const put = (id: string, fields: Record<string, unknown>): Draft => ({ kind: 'put', collection: 'todos', id, fields });
const nowZoned = (ctx: Ctx) => ctx.now.toZonedDateTimeISO(ctx.zone).toString({ smallestUnit: 'second' });

function editable(t: Todo) {
  if (t.trashedAt) throw new InputError(`"${t.title}"은(는) 휴지통에 있습니다. 앱에서 되살린 뒤에 바꿔 주세요.`);
  if (t.status !== 'open') throw new InputError(`"${t.title}"은(는) 이미 ${t.status === 'done' ? '완료' : '취소'}된 할 일입니다.`);
}

export interface AddInput { title: string; notes?: string; deadline?: Deadline; when?: When; tags?: string[]; project?: string; area?: string }

/** A new to-do at the top of the list, like quick entry; in 수신함 unless a project or area is named. Tags must already exist. */
export function addTodo(s: State, ctx: Ctx, input: AddInput, newId: () => string): { id: string; drafts: Draft[]; todo: Todo } {
  const title = input.title.replace(/\s+/g, ' ').trim();
  if (!title) throw new InputError('제목을 넣어 주세요.');
  if (title.length > TITLE_MAX) throw new InputError(`제목은 ${TITLE_MAX}자까지입니다.`);
  const notes = input.notes ?? '';
  if (notes.length > NOTES_MAX) throw new InputError(`메모는 ${NOTES_MAX.toLocaleString('ko-KR')}자까지입니다.`);
  if (input.project && input.area) throw new InputError('프로젝트와 영역 중 하나만 넣어 주세요.');
  const tagIds = [...new Set((input.tags ?? []).map((n) => n.trim().replace(/^#/, '')).filter(Boolean).map((n) => findTag(s, n).id))];
  const location: Location = input.project ? { kind: 'project', projectId: findProject(s, input.project).id }
    : input.area ? { kind: 'area', areaId: findArea(s, input.area).id } : { kind: 'inbox' };
  const first = s.todos.map((t) => t.order).filter((o) => typeof o === 'string' && o).sort()[0] ?? null;
  let order: string;
  try { order = generateKeyBetween(null, first); } catch { order = generateKeyBetween(null, null); }
  const auto = input.deadline ? defaultDeadlineReminder(input.deadline) : null;
  const id = newId();
  const todo: Todo = {
    id, title, notes, location, when: input.when ?? { kind: 'none' }, tagIds, checklist: [], reminders: auto ? [auto] : [],
    status: 'open', links: [], order, ...(input.deadline ? { deadline: input.deadline } : {}),
  };
  return { id, todo, drafts: [put(id, { ...todo })] };
}

/** Marks done; a repeating to-do gets its next occurrence, exactly as the app's 완료 does. */
export function completeTodo(s: State, ctx: Ctx, id: string, newId: () => string): { todo: Todo; next?: Todo; drafts: Draft[] } {
  const t = findTodo(s, id);
  editable(t);
  const drafts: Draft[] = [put(t.id, { status: 'done', completedAt: nowZoned(ctx), ...(t.repeat ? { repeat: null } : {}) })];
  let next: Todo | undefined;
  if (t.repeat) {
    const today = ctx.now.toZonedDateTimeISO(ctx.zone).toPlainDate().toString();
    const last = t.when.kind === 'date' ? t.when.date : today;
    const n = nextTodoOccurrence(t.repeat, last, today, ctx.zone);
    const nid = newId();
    const fields = { ...t, id: nid, status: 'open', completedAt: null, checklist: t.checklist.map((c) => ({ ...c, done: false })),
      when: { kind: 'date', date: n.when, evening: t.when.kind === 'date' ? t.when.evening : false },
      deadline: n.deadline ?? null, reminders: n.deadline ? [defaultDeadlineReminder(n.deadline)].filter(Boolean) : [] };
    drafts.push(put(nid, fields));
    const { completedAt: _c, deadline, ...rest } = fields;
    next = { ...(rest as unknown as Todo), ...(deadline ? { deadline } : {}) };
  }
  return { todo: t, next, drafts };
}

/** Sets or clears the deadline; the automatic reminder (before a timed deadline) moves with it, as in the app. */
export function setDeadline(s: State, id: string, d: Deadline | undefined): { todo: Todo; drafts: Draft[] } {
  const t = findTodo(s, id);
  editable(t);
  const prevAuto = t.deadline ? defaultDeadlineReminder(t.deadline) : null;
  const reminders = t.reminders.filter((r) => r !== prevAuto);
  const auto = d ? defaultDeadlineReminder(d) : null;
  if (auto && !reminders.includes(auto)) reminders.push(auto);
  return { todo: t, drafts: [put(t.id, { deadline: d ?? null, reminders })] };
}
