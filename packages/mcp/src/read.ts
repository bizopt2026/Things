import { Temporal } from '@js-temporal/polyfill';
import {
  deadlineDate, deadlineState, dueProjects, effectiveTagIds, effectiveWhen, epochMs, inArea, isEvening, isToday, logbook, todayIn, todoHasTag,
  type Area, type Ctx, type Id, type Project, type State, type Tag, type Todo,
} from '@todo/core';
import { fmtDate, fmtDeadline, fmtWhen, InputError } from './dates';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const DEFAULT_SOON_DAYS = 7;

export const shortId = (id: string) => id.slice(0, 8);
const byOrder = (a: Todo, b: Todo) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
const isOpen = (t: Todo) => t.status === 'open' && !t.trashedAt;
const norm = (s: string) => s.trim().toLowerCase();

// ---------- names ----------

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return d[b.length]!;
}

/** Up to 5 names that look like `wanted`: containing it, contained in it, or a typo or two away. */
export function similar(wanted: string, names: string[]): string[] {
  const w = norm(wanted);
  return [...new Set(names)]
    .map((n) => ({ n, k: norm(n) }))
    .filter(({ k }) => k && (k.includes(w) || w.includes(k) || distance(k, w) <= Math.max(1, Math.floor(w.length / 3))))
    .sort((a, b) => distance(a.k, w) - distance(b.k, w))
    .slice(0, 5).map(({ n }) => n);
}

function resolve<T extends { id: Id; title: string; trashedAt?: string }>(rows: T[], wanted: string, what: string, listTool = 'list_tags'): T {
  const live = rows.filter((r) => !r.trashedAt);
  const hit = live.filter((r) => norm(r.title) === norm(wanted) || r.id === wanted.trim());
  if (hit.length === 1) return hit[0]!;
  if (hit.length > 1) throw new InputError(`이름이 "${wanted}"인 ${what}이(가) ${hit.length}개 있습니다. id로 지정해 주세요: ${hit.map((r) => `${r.title} [${r.id}]`).join(', ')}`);
  const near = similar(wanted, live.map((r) => r.title));
  throw new InputError(`"${wanted}" ${what}이(가) 없습니다.${near.length ? ` 비슷한 이름: ${near.join(', ')}` : ''} (${listTool}로 전체 목록을 볼 수 있습니다)`);
}

export const findTag = (s: State, name: string): Tag => resolve(s.tags, name, '태그');
export const findArea = (s: State, name: string): Area => resolve(s.areas, name, '영역');
export const findProject = (s: State, name: string): Project => resolve(s.projects.filter((p) => p.status === 'open'), name, '프로젝트');

/** A to-do by full id or an id prefix (4+ characters, as shown in brackets). */
export function findTodo(s: State, id: string): Todo {
  const want = id.trim().replace(/^\[|\]$/g, '');
  const exact = s.todos.find((t) => t.id === want);
  if (exact) return exact;
  if (want.length < 4) throw new InputError('할 일 id는 목록에 [ ]로 보이는 8자리 이상을 넣어 주세요.');
  const hits = s.todos.filter((t) => t.id.startsWith(want));
  if (hits.length === 1) return hits[0]!;
  if (!hits.length) throw new InputError(`id가 "${want}"인 할 일이 없습니다.`);
  throw new InputError(`"${want}"로 시작하는 할 일이 여러 개입니다. 더 길게 넣어 주세요: ${hits.slice(0, 5).map((t) => `${t.title} [${t.id}]`).join(', ')}`);
}

// ---------- formatting ----------

function placeOf(t: Todo, s: State): string | null {
  if (t.location.kind === 'project') {
    const { projectId, headingId } = t.location;
    const p = s.projects.find((x) => x.id === projectId);
    const h = headingId ? s.headings.find((x) => x.id === headingId) : undefined;
    const a = p?.areaId ? s.areas.find((x) => x.id === p.areaId) : undefined;
    return [a?.title, p?.title, h?.title].filter(Boolean).join(' › ') || null;
  }
  if (t.location.kind === 'area') { const { areaId } = t.location; return s.areas.find((x) => x.id === areaId)?.title ?? null; }
  return '수신함';
}

const tagNames = (ids: Iterable<Id>, s: State) => [...ids].map((id) => s.tags.find((x) => x.id === id && !x.trashedAt)?.title).filter((x): x is string => !!x);

const STATUS = { open: '', done: '완료', canceled: '취소' } as const;

/** One line: "• 제목 — 오늘 · 마감 12/12(금) 15:00 (지남) · 업무 › 보고 · #태그 [a1b2c3d4]". */
export function todoLine(t: Todo, s: State, ctx: Ctx): string {
  const bits: string[] = [];
  if (t.status !== 'open') bits.push(`${STATUS[t.status]}${t.completedAt ? ` ${fmtDate(Temporal.ZonedDateTime.from(t.completedAt).withTimeZone(ctx.zone).toPlainDate().toString(), ctx)}` : ''}`);
  else {
    const w = fmtWhen(effectiveWhen(t, s), ctx);
    if (w) bits.push(`시작 ${w}`);
  }
  if (t.deadline) {
    const st = t.status === 'open' ? deadlineState(t.deadline, ctx.now, ctx.zone) : 'normal';
    bits.push(`마감 ${fmtDeadline(t.deadline, ctx)}${st === 'overdue' ? ' (지남)' : ''}`);
  }
  const place = placeOf(t, s);
  if (place) bits.push(place);
  const tags = tagNames(t.tagIds, s);
  if (tags.length) bits.push(tags.map((x) => `#${x}`).join(' '));
  if (t.repeat) bits.push('반복');
  return `• ${t.title || '(제목 없음)'}${bits.length ? ` — ${bits.join(' · ')}` : ''} [${shortId(t.id)}]`;
}

/** Lines for at most `limit` to-dos, then "외 N건". */
export function lines(todos: Todo[], s: State, ctx: Ctx, limit: number): string {
  const shown = todos.slice(0, limit).map((t) => todoLine(t, s, ctx));
  if (todos.length > limit) shown.push(`… 외 ${todos.length - limit}건 (limit을 늘리면 더 볼 수 있습니다)`);
  return shown.join('\n');
}

export function todoDetail(t: Todo, s: State, ctx: Ctx): string {
  const out = [`${t.title || '(제목 없음)'} [${t.id}]`];
  const state = t.trashedAt ? '휴지통' : t.status === 'open' ? '할 일' : STATUS[t.status];
  out.push(`상태: ${state}${t.completedAt && t.status !== 'open' ? ` (${fmtDate(Temporal.ZonedDateTime.from(t.completedAt).withTimeZone(ctx.zone).toPlainDate().toString(), ctx)})` : ''}`);
  const w = fmtWhen(effectiveWhen(t, s), ctx);
  if (w) out.push(`시작: ${w}`);
  if (t.deadline) {
    const st = deadlineState(t.deadline, ctx.now, ctx.zone);
    out.push(`마감: ${fmtDeadline(t.deadline, ctx)}${t.status === 'open' && st === 'overdue' ? ' (지남)' : ''}`);
  }
  out.push(`위치: ${placeOf(t, s) ?? '-'}`);
  const own = tagNames(t.tagIds, s);
  const inherited = tagNames([...effectiveTagIds(t, s)].filter((id) => !t.tagIds.includes(id)), s);
  if (own.length || inherited.length) out.push(`태그: ${[...own.map((x) => `#${x}`), ...inherited.map((x) => `#${x}(상속)`)].join(' ')}`);
  if (t.repeat) out.push(`반복: ${t.repeat.mode === 'schedule' ? `${{ daily: '매일', weekly: '매주', monthly: '매월', yearly: '매년' }[t.repeat.freq]}${t.repeat.interval > 1 ? ` (${t.repeat.interval}회마다)` : ''}` : `완료 후 ${t.repeat.amount}${{ day: '일', week: '주', month: '개월' }[t.repeat.unit]} 뒤`}`);
  if (t.checklist.length) {
    out.push(`체크리스트 (${t.checklist.filter((c) => c.done).length}/${t.checklist.length}):`);
    for (const c of [...t.checklist].sort((a, b) => (a.order < b.order ? -1 : 1))) out.push(`  ${c.done ? '☑' : '☐'} ${c.title}`);
  }
  if (t.links.length) out.push(`링크: ${t.links.map((l) => l.title ? `${l.title} (${l.url})` : l.url).join(', ')}`);
  if (t.notes.trim()) out.push('메모:', t.notes.trim());
  return out.join('\n');
}

// ---------- lists ----------

export type View = 'today' | 'due_soon' | 'overdue' | 'done';
export const VIEW_LABEL: Record<View, string> = { today: '오늘', due_soon: '마감 임박', overdue: '지난 마감', done: '완료 기록' };

export interface ListOpts { view: View; tag?: string; project?: string; area?: string; days?: number; limit?: number }

const deadlineMs = (t: Todo, zone: string) => (t.deadline!.kind === 'at' ? epochMs(t.deadline!.at) : Temporal.PlainDate.from(t.deadline!.date).toZonedDateTime(zone).add({ days: 1 }).epochMilliseconds - 1);
const byDeadline = (zone: string) => (a: Todo, b: Todo) => deadlineMs(a, zone) - deadlineMs(b, zone) || byOrder(a, b);

const isOverdue = (t: Todo, ctx: Ctx) => isOpen(t) && !!t.deadline && deadlineState(t.deadline, ctx.now, ctx.zone) === 'overdue';

/** Open to-dos whose deadline falls from now through `days` days ahead (already-overdue ones excluded). */
function dueWithin(s: State, ctx: Ctx, days: number): Todo[] {
  const last = Temporal.PlainDate.from(todayIn(ctx.now, ctx.zone)).add({ days }).toString();
  return s.todos.filter((t) => isOpen(t) && t.deadline && !isOverdue(t, ctx) && deadlineDate(t.deadline, ctx.zone) <= last).sort(byDeadline(ctx.zone));
}

export function filterBy(s: State, opts: { tag?: string; project?: string; area?: string }): (t: Todo) => boolean {
  const tests: ((t: Todo) => boolean)[] = [];
  if (opts.tag) { const tag = findTag(s, opts.tag); tests.push((t) => todoHasTag(t, tag.id, s)); }
  if (opts.project) { const p = findProject(s, opts.project); tests.push((t) => t.location.kind === 'project' && t.location.projectId === p.id); }
  if (opts.area) {
    const a = findArea(s, opts.area);
    tests.push((t) => {
      if (t.location.kind === 'area' && t.location.areaId === a.id) return true;
      if (t.location.kind === 'project') { const { projectId } = t.location; if (s.projects.find((p) => p.id === projectId)?.areaId === a.id) return true; }
      return inArea(t, a.id, s);
    });
  }
  return (t) => tests.every((f) => f(t));
}

export function selectTodos(s: State, ctx: Ctx, opts: ListOpts): Todo[] {
  const keep = filterBy(s, opts);
  switch (opts.view) {
    case 'today': {
      const all = s.todos.filter((t) => isToday(t, s, ctx) && keep(t)).sort(byOrder);
      return [...all.filter((t) => !isEvening(t, s, ctx)), ...all.filter((t) => isEvening(t, s, ctx))];
    }
    case 'due_soon': return dueWithin(s, ctx, opts.days ?? DEFAULT_SOON_DAYS).filter(keep);
    case 'overdue': return s.todos.filter((t) => isOverdue(t, ctx) && keep(t)).sort(byDeadline(ctx.zone));
    case 'done': return logbook(s).filter(keep);
  }
}

export function listTodos(s: State, ctx: Ctx, opts: ListOpts): string {
  const limit = clampLimit(opts.limit);
  const todos = selectTodos(s, ctx, opts);
  const filters = [opts.tag && `#${opts.tag}`, opts.project && `프로젝트 ${opts.project}`, opts.area && `영역 ${opts.area}`].filter(Boolean).join(', ');
  const scope = opts.view === 'due_soon' ? ` (${opts.days ?? DEFAULT_SOON_DAYS}일 이내)` : '';
  const head = `${VIEW_LABEL[opts.view]}${scope}${filters ? ` · ${filters}` : ''}: ${todos.length}건`;
  return todos.length ? `${head}\n${lines(todos, s, ctx, limit)}` : `${head}\n(없음)`;
}

export const clampLimit = (n?: number) => Math.max(1, Math.min(MAX_LIMIT, Math.floor(n ?? DEFAULT_LIMIT)));

// ---------- search ----------

export function searchTodos(s: State, ctx: Ctx, query: string, opts: { includeDone?: boolean; limit?: number } = {}): string {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) throw new InputError('검색어를 넣어 주세요.');
  const hay = (t: Todo) => [t.title, t.notes, ...t.checklist.map((c) => c.title)].join('\n').toLowerCase();
  const hits = s.todos
    .filter((t) => !t.trashedAt && (opts.includeDone || t.status === 'open') && terms.every((w) => hay(t).includes(w)))
    .sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || byOrder(a, b));
  const head = `"${query.trim()}" 검색${opts.includeDone ? '(완료 포함)' : ''}: ${hits.length}건`;
  return hits.length ? `${head}\n${lines(hits, s, ctx, clampLimit(opts.limit))}` : `${head}\n(없음)`;
}

// ---------- tags, areas, projects ----------

export function listNames(s: State): string {
  const tags = s.tags.filter((t) => !t.trashedAt);
  const tagLine = (t: Tag, depth: number): string[] =>
    [`${'  '.repeat(depth)}#${t.title}`, ...tags.filter((c) => c.parentId === t.id).sort((a, b) => a.title.localeCompare(b.title)).flatMap((c) => tagLine(c, depth + 1))];
  const roots = tags.filter((t) => !t.parentId || !tags.some((p) => p.id === t.parentId)).sort((a, b) => a.title.localeCompare(b.title));
  const areas = s.areas.filter((a) => !a.trashedAt).sort((a, b) => (a.order < b.order ? -1 : 1));
  const projects = s.projects.filter((p) => !p.trashedAt && p.status === 'open').sort((a, b) => (a.order < b.order ? -1 : 1));
  return [
    `태그 (${tags.length}):`, ...(roots.length ? roots.flatMap((t) => tagLine(t, 1)) : ['  (없음)']),
    `영역 (${areas.length}):`, ...(areas.length ? areas.map((a) => `  ${a.title}`) : ['  (없음)']),
    `진행 중인 프로젝트 (${projects.length}):`,
    ...(projects.length ? projects.map((p) => `  ${p.title}${p.areaId ? ` (${s.areas.find((a) => a.id === p.areaId)?.title ?? ''})` : ''}`) : ['  (없음)']),
  ].join('\n');
}

// ---------- today summary ----------

/** Today's to-dos, overdue deadlines, and deadlines through Sunday of this week, each section capped at `limit`. */
export function todaySummary(s: State, ctx: Ctx, limit?: number): string {
  const n = clampLimit(limit);
  const today = todayIn(ctx.now, ctx.zone);
  const sunday = Temporal.PlainDate.from(today).add({ days: 7 - Temporal.PlainDate.from(today).dayOfWeek }).toString();
  const overdue = s.todos.filter((t) => isOverdue(t, ctx)).sort(byDeadline(ctx.zone));
  const overdueIds = new Set(overdue.map((t) => t.id));
  const all = s.todos.filter((t) => isToday(t, s, ctx) && !overdueIds.has(t.id)).sort(byOrder);
  const todayTodos = [...all.filter((t) => !isEvening(t, s, ctx)), ...all.filter((t) => isEvening(t, s, ctx))];
  const todayIds = new Set(todayTodos.map((t) => t.id));
  const week = s.todos.filter((t) => isOpen(t) && t.deadline && !overdueIds.has(t.id) && !todayIds.has(t.id)
    && deadlineDate(t.deadline, ctx.zone) > today && deadlineDate(t.deadline, ctx.zone) <= sunday).sort(byDeadline(ctx.zone));
  const projects = dueProjects(s, ctx);
  const section = (title: string, todos: Todo[]) => [`■ ${title} ${todos.length}건`, todos.length ? lines(todos, s, ctx, n) : '(없음)'];
  return [
    `${fmtDate(today, ctx)} 요약`,
    ...section('오늘 할 일', todayTodos),
    ...section('지난 마감', overdue),
    ...section(`이번 주 마감 (~${fmtDate(sunday, ctx)})`, week),
    ...(projects.length ? [`■ 마감이 된 프로젝트 ${projects.length}건`, ...projects.slice(0, n).map((p) => `• ${p.title} — 마감 ${fmtDeadline(p.deadline!, ctx)}`)] : []),
  ].join('\n');
}
