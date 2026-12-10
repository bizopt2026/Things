import { Temporal } from '@js-temporal/polyfill';
import { NAV } from './nav';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { areaTagIds, buildToday, deadlineState, inArea, effectiveWhen, localDate, logbook, trash, type Todo, type When } from '@todo/core';
import { useReplica, useStoreInstance } from '../store/useStore';
import { archiveHeading, unarchiveHeading, createHeading, createTodo, deleteArea, deleteHeading, deleteProject, emptyTrash, restoreTodo, trashArea, trashHeading, trashProject, updateArea, updateHeading, updateProject } from '../store/actions';
import { ConfirmSheet, NameInput, PageMenu } from './manage';
import type { Heading } from '@todo/core';
import { SectionedList } from './list/ListView';
import { anytimeTodos, byOrder, contextLabel, inboxTodos, projectProgress, somedayTodos } from './lists';
import { deadlineLabel, longDate, todayStr, useCtx } from './time';
import { DeadlinePicker } from './pickers/DeadlinePicker';
import { ProjectLinks } from './ProjectLinks';
import { useCalendar } from './today/EventEditor';
import { atMinutes } from './today/zoned';
import { useUi } from './uiState';
import { filterTagIds, useTagFilter } from './TagFilterBar';
import { Link, navigate, type Route } from './Router';
import { FlagIcon, PlusIcon, TrashIcon, BoxIcon, AreaIcon, ChevronLeft, InboxIcon, LayersIcon, LogbookIcon, MoonIcon, PieIcon, StarIcon } from './icons';

export function PageHead({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <>
      <Link to="/" className="back" aria-label="목록으로"><ChevronLeft />목록</Link>
      <header className="page-head">{icon}<h1>{title}</h1>{children}</header>
    </>
  );
}
/** Empty list: what belongs here and, where you can add, how (keys on a PC, + on a phone). */
const Empty = ({ icon, text, add = true }: { icon: ReactNode; text: string; add?: boolean }) => (
  <div className="empty">{icon}<span>{text}</span>
    {add && <span className="empty-hint"><span className="on-fine"><kbd>Space</kbd>로 이 리스트에, <kbd>Alt+N</kbd>으로 어디서나 추가</span><span className="on-touch">아래 + 버튼으로 추가</span></span>}
  </div>
);

export function InboxPage() {
  const s = useReplica().state; const ctx = useCtx();
  const all = useMemo(() => inboxTodos(s, ctx), [s, ctx]);
  const { bar, keep } = useTagFilter(all); const todos = all.filter(keep);
  return (
    <div className="page">
      <PageHead icon={<InboxIcon />} title={NAV[0]!.label} />
      {bar}
      <SectionedList sections={[{ key: 'inbox', todos }]} empty={<Empty icon={<InboxIcon />} text="떠오르는 일을 모두 여기에 담으세요" />} />
    </div>
  );
}

export function TodayPage({ timeline }: { timeline?: ReactNode }) {
  const s = useReplica().state; const ctx = useCtx();
  const v = useMemo(() => buildToday(s, ctx), [s, ctx]);
  const opts = (t: Todo) => ({ context: contextLabel(t, s) });
  const cal = useCalendar(); const today = todayStr(ctx);
  const empty = !v.todos.length && !v.evening.length && !v.timeline.length && !v.allDay.length && !v.projects.length;
  // Past their deadline: pulled to the top so they are seen first.
  const late = (t: Todo) => !!t.deadline && deadlineState(t.deadline, ctx.now, ctx.zone) === 'overdue';
  const { bar, keep } = useTagFilter([...v.todos, ...v.evening]);
  const overdue = [...v.todos, ...v.evening].filter(late).filter(keep);
  // New event at the next whole hour.
  const nextHour = () => atMinutes(today, Math.min(23, ctx.now.toZonedDateTimeISO(ctx.zone).hour + 1) * 60, ctx.zone);
  return (
    <div className="page">
      <PageHead icon={<StarIcon style={{ color: 'var(--star)' }} />} title={NAV[1]!.label}>
        <span className="page-date">{longDate(today)}</span>
        <button className="icon-btn head-action" aria-label="새 일정" title="새 일정" onClick={() => cal.openEvent(undefined, nextHour())}><PlusIcon /></button>
      </PageHead>
      {bar}
      {timeline}
      {/* Projects due today or overdue sit above the to-dos; their flag says which. */}
      <ProjectLinks projects={v.projects} label="마감인 프로젝트" />
      {empty ? <Empty icon={<StarIcon />} text="오늘 할 일이 없습니다. 차분한 하루예요." /> : (
        <SectionedList sections={[
          { key: 'overdue', title: '기한 지남', className: 'overdue', todos: overdue, rowOptions: opts },
          // Under 기한 지남, the rest needs its own heading or it reads as overdue too.
          { key: 'today', label: '오늘 할 일', ...(overdue.length ? { title: '오늘 할 일' } : {}), todos: v.todos.filter((t) => !late(t) && keep(t)), rowOptions: opts },
          { key: 'evening', label: '오늘 저녁 할 일', title: <><MoonIcon style={{ color: 'var(--evening)' }} />오늘 저녁</>, className: 'evening', todos: v.evening.filter((t) => !late(t) && keep(t)), rowOptions: opts },
        ]} />
      )}
    </div>
  );
}

export function AnytimePage() {
  const s = useReplica().state; const ctx = useCtx(); const today = todayStr(ctx);
  const all = useMemo(() => anytimeTodos(s, ctx), [s, ctx]);
  const { bar, keep } = useTagFilter(all); const todos = all.filter(keep);
  const groups = new Map<string, { title: string; todos: Todo[] }>();
  for (const t of todos) {
    const key = t.location.kind === 'project' ? `p:${t.location.projectId}` : t.location.kind === 'area' ? `a:${t.location.areaId}` : 'none';
    const g = groups.get(key) ?? { title: contextLabel(t, s) ?? '기타', todos: [] };
    g.todos.push(t); groups.set(key, g);
  }
  const star = (t: Todo) => { const w = effectiveWhen(t, s); return { showStar: w.kind === 'date' && w.date <= today }; };
  return (
    <div className="page">
      <PageHead icon={<LayersIcon />} title={NAV[3]!.label} />
      {bar}
      <SectionedList sections={[...groups].map(([key, g]) => ({ key, title: g.title, todos: g.todos, rowOptions: star }))}
        empty={<Empty icon={<LayersIcon />} text="지금 시작할 수 있는 일이 여기에 모입니다" />} />
    </div>
  );
}

export function SomedayPage() {
  const s = useReplica().state; const ctx = useCtx();
  const all = useMemo(() => somedayTodos(s, ctx), [s, ctx]);
  const { bar, keep } = useTagFilter(all); const todos = all.filter(keep);
  return (
    <div className="page">
      <PageHead icon={<BoxIcon />} title={NAV[4]!.label} />
      {bar}
      <SectionedList sections={[{ key: 'someday', todos, rowOptions: (t) => ({ context: contextLabel(t, s) }) }]}
        empty={<Empty icon={<BoxIcon />} text="언젠가 하고 싶은 일을 부담 없이 보관하세요" />} />
    </div>
  );
}

export function TrashPage() {
  const s = useReplica().state; const store = useStoreInstance(); const ui = useUi();
  const todos = useMemo(() => trash(s), [s]);
  const [asking, setAsking] = useState(false);
  return (
    <div className="page">
      <PageHead icon={<TrashIcon />} title="휴지통">
        {todos.length > 0 && <button className="ghost-btn head-action" onClick={() => setAsking(true)}>휴지통 비우기</button>}
      </PageHead>
      {asking && <ConfirmSheet label="휴지통 비우기" action="영구히 지우기" onClose={() => setAsking(false)}
        onConfirm={() => { emptyTrash(store); ui.showToast('휴지통을 비웠습니다'); }}>
        휴지통의 {todos.length}개를 영구히 지웁니다. 되돌릴 수 없습니다.
      </ConfirmSheet>}
      <SectionedList sections={[{ key: 'trash', todos, rowOptions: (t) => ({ context: contextLabel(t, s),
        trailing: <button className="row-action" onClick={(e) => { e.stopPropagation(); restoreTodo(store, t.id); ui.showToast('되살렸습니다'); }}>되살리기</button> }) }]}
        empty={<Empty icon={<TrashIcon />} text="휴지통이 비어 있습니다" add={false} />} />
    </div>
  );
}

/** How many finished to-dos the logbook shows at first, and adds per 더 보기. */
export const LOGBOOK_PAGE = 200;

export function LogbookPage() {
  const s = useReplica().state;
  const ctx = useCtx();
  const all = useMemo(() => logbook(s), [s]);
  // A long logbook shows its newest LOGBOOK_PAGE to-dos first (ending on a whole day), and more on request.
  const [limit, setLimit] = useState(LOGBOOK_PAGE);
  const todos = useMemo(() => {
    if (all.length <= limit) return all;
    const day = (t: Todo) => (t.completedAt ? localDate(t.completedAt, ctx.zone) : '');
    let n = limit;
    const last = day(all[n - 1]!);
    while (n < all.length && day(all[n]!) === last) n++;
    return all.slice(0, n);
  }, [all, limit, ctx.zone]);
  const rest = all.length - todos.length;
  // One section per completion day, newest first: 오늘, 어제, then the date.
  const days = useMemo(() => {
    const today = Temporal.PlainDate.from(todayStr(ctx));
    const groups = new Map<string, Todo[]>();
    for (const t of todos) {
      const d = t.completedAt ? localDate(t.completedAt, ctx.zone) : '';
      const g = groups.get(d);
      if (g) g.push(t); else groups.set(d, [t]);
    }
    const name = (d: string) => !d ? '날짜 없음' : d === today.toString() ? '오늘' : d === today.subtract({ days: 1 }).toString() ? '어제' : longDate(d);
    return [...groups].map(([d, list]) => ({ key: d || 'none', title: <>{name(d)}<span className="section-count">{list.length}</span></>, todos: list,
      rowOptions: (t: Todo) => ({ context: contextLabel(t, s) }) }));
  }, [todos, ctx, s]);
  return (
    <div className="page logbook">
      <PageHead icon={<LogbookIcon />} title={NAV[5]!.label} />
      <SectionedList sections={days}
        empty={<Empty icon={<LogbookIcon />} text="완료한 일이 여기에 기록됩니다" add={false} />} />
      {rest > 0 && (
        <button type="button" className="logbook-more" onClick={() => setLimit(todos.length + LOGBOOK_PAGE)}>
          이전 기록 더 보기<span>{rest}개 남음</span>
        </button>
      )}
    </div>
  );
}

/** A heading in a project: its name is edited in place; its menu archives (completing what is left) or deletes it (undoable). */
function HeadingTitle({ h }: { h: Heading }) {
  const store = useStoreInstance(); const ui = useUi(); const s = useReplica().state;
  const [asking, setAsking] = useState(false);
  const left = s.todos.filter((t) => t.location.kind === 'project' && t.location.headingId === h.id && t.status === 'open' && !t.trashedAt).length;
  const archive = () => { archiveHeading(store, h.id); ui.showToast('머리글을 보관했습니다'); };
  return (
    <>
      <NameInput label="머리글 이름" placeholder="새 머리글" value={h.title} autoFocus={!h.title}
        onSave={(v) => { if (v) updateHeading(store, h.id, { title: v }); else if (!h.title) deleteHeading(store, h.id); }} />
      {h.title && <PageMenu label="머리글 메뉴" items={[
        { label: '보관', run: () => (left ? setAsking(true) : archive()) },
        { label: '삭제', danger: true, run: () => { trashHeading(store, h.id); ui.showToast('머리글을 지웠습니다'); } },
      ]} />}
      {asking && <ConfirmSheet label="머리글 보관" action="보관" onClose={() => setAsking(false)} onConfirm={archive}>남은 할 일 {left}개를 완료로 처리하고 보관할까요?</ConfirmSheet>}
    </>
  );
}

export function ProjectPage({ id }: { id: string }) {
  const store = useStoreInstance(); const ui = useUi();
  const s = useReplica().state; const ctx = useCtx(); const [picking, setPicking] = useState(false); const [showArchived, setShowArchived] = useState(false);
  const p = s.projects.find((x) => x.id === id);
  const allMine = s.todos.filter((t) => t.location.kind === 'project' && t.location.projectId === id && t.status === 'open' && !t.trashedAt).sort(byOrder);
  const { bar, keep } = useTagFilter(allMine);
  // Leaving a project that was never named and holds nothing discards it.
  useEffect(() => () => {
    setTimeout(() => {
      if (location.pathname === `/project/${id}`) return; // still here (a remount, not a departure)
      const st = store.replica.state; const cur = st.projects.find((x) => x.id === id);
      const used = st.todos.some((t) => t.location.kind === 'project' && t.location.projectId === id) || st.headings.some((h) => h.projectId === id);
      if (cur && !cur.trashedAt && !cur.title.trim() && !cur.notes.trim() && !used) deleteProject(store, id);
    });
  }, [id, store]);
  if (!p) return <div className="page"><PageHead title="프로젝트를 찾을 수 없습니다" /></div>;
  const mine = allMine.filter(keep);
  const headings = s.headings.filter((h) => h.projectId === id && !h.archived).sort(byOrder);
  const archived = s.headings.filter((h) => h.projectId === id && h.archived).sort(byOrder);
  // A to-do whose heading is archived or gone (e.g. reopened after archiving) is listed with the loose ones.
  const shownHeadings = new Set(headings.map((h) => h.id));
  const inHeading = (hid?: string) => mine.filter((t) => t.location.kind === 'project' &&
    (hid ? t.location.headingId === hid : !t.location.headingId || !shownHeadings.has(t.location.headingId)));
  const dl = p.deadline ? deadlineLabel(p.deadline, ctx) : null;
  return (
    <div className="page">
      <PageHead icon={<span style={{ color: 'var(--accent-ink)' }}><PieIcon value={projectProgress(s, id)} /></span>}
        title={<NameInput label="프로젝트 이름" placeholder="새 프로젝트" value={p.title} autoFocus={!p.title} onSave={(v) => { if (v) updateProject(store, id, { title: v }); }} />}>
        <PageMenu label="프로젝트 메뉴" items={[
          { label: p.deadline ? '마감 바꾸기' : '마감 정하기', run: () => setPicking(true) },
          { label: '프로젝트 삭제', danger: true, run: () => { trashProject(store, id); navigate('/'); ui.showToast('프로젝트를 지웠습니다'); } },
        ]} />
      </PageHead>
      {(dl || picking) && (
        <div className="page-meta">
          {dl && <button className={`chip deadline project-deadline ${dl.state}`} onClick={() => setPicking(true)}><FlagIcon />마감 {dl.text}</button>}
          {picking && <DeadlinePicker value={p.deadline} onChange={(d) => updateProject(store, id, { deadline: d })} onClose={() => setPicking(false)} />}
        </div>
      )}
      {bar}
      {p.notes && <p className="page-notes">{p.notes}</p>}
      <SectionedList sections={[
        { key: 'loose', todos: inHeading(undefined) },
        ...headings.map((h) => ({ key: h.id, title: <HeadingTitle h={h} />, className: 'heading-title', todos: inHeading(h.id), footer: <span /> })),
      ]} empty={<Empty icon={<PieIcon value={0} />} text="이 프로젝트의 할 일이 여기에 모입니다" />} />
      <div className="page-foot">
        <button className="ghost-btn with-icon" aria-label="머리글 추가" onClick={() => createHeading(store, id, '')}><PlusIcon />머리글</button>
        <button className="ghost-btn" onClick={() => { updateProject(store, id, { status: 'done' }); navigate('/logbook'); }}>프로젝트 완료</button>
        {archived.length > 0 && (
          <div className="archived-headings">
            <button className="ghost-btn" aria-expanded={showArchived} onClick={() => setShowArchived((o) => !o)}>보관된 머리글 {archived.length}개</button>
            {showArchived && <ul>{archived.map((h) => (
              <li key={h.id}><span>{h.title}</span><button className="ghost-btn" onClick={() => unarchiveHeading(store, h.id)}>되돌리기</button></li>
            ))}</ul>}
          </div>
        )}
      </div>
    </div>
  );
}

export function AreaPage({ id }: { id: string }) {
  const s = useReplica().state; const ctx = useCtx(); const store = useStoreInstance(); const ui = useUi();
  const a = s.areas.find((x) => x.id === id);
  // A to-do tagged with the area's name (e.g. 업무) is listed here too.
  const tagIds = areaTagIds(s, id);
  const allTodos = s.todos.filter((t) => t.status === 'open' && !t.trashedAt && inArea(t, id, s, tagIds) &&
    effectiveWhen(t, s).kind !== 'someday').sort(byOrder);
  const { bar, keep } = useTagFilter(allTodos);
  // Leaving an area that was never named and holds nothing discards it.
  useEffect(() => () => {
    setTimeout(() => {
      if (location.pathname === `/area/${id}`) return;
      const st = store.replica.state; const cur = st.areas.find((x) => x.id === id);
      const used = st.projects.some((p) => p.areaId === id) || st.todos.some((t) => t.location.kind === 'area' && t.location.areaId === id);
      if (cur && !cur.title.trim() && !cur.trashedAt && !used) deleteArea(store, id);
    });
  }, [id, store]);
  if (!a) return <div className="page"><PageHead title="영역을 찾을 수 없습니다" /></div>;
  const projects = s.projects.filter((p) => p.areaId === id && p.status === 'open').sort(byOrder);
  const todos = allTodos.filter(keep);
  const today = todayStr(ctx);
  return (
    <div className="page">
      <PageHead icon={<AreaIcon />} title={<NameInput label="영역 이름" placeholder="새 영역" value={a.title} autoFocus={!a.title} onSave={(v) => { if (v) updateArea(store, id, { title: v }); }} />}>
        <PageMenu label="영역 메뉴" items={[
          { label: '영역 삭제', danger: true, run: () => { trashArea(store, id); navigate('/'); ui.showToast('영역을 지웠습니다. 프로젝트와 할 일은 남아 있습니다'); } },
        ]} />
      </PageHead>
      {bar}
      <ProjectLinks projects={projects} label="프로젝트" />
      <SectionedList sections={[{ key: 'todos', todos, rowOptions: (t) => ({ showStar: t.when.kind === 'date' && t.when.date <= today,
        context: t.location.kind === 'area' && t.location.areaId === id ? undefined : contextLabel(t, s) }) }]} />
    </div>
  );
}

/** Where a todo created on this route lives. */
export function newTodoInit(route: Route, today: string): Partial<Todo> {
  const [a, b] = route.parts;
  const date = (evening = false): When => ({ kind: 'date', date: today, evening });
  if (a === 'today') return { when: date() };
  if (a === 'someday') return { when: { kind: 'someday' } };
  if (a === 'anytime') return { when: { kind: 'anytime' } };
  if (a === 'project' && b) return { location: { kind: 'project', projectId: b } };
  if (a === 'area' && b) return { location: { kind: 'area', areaId: b } };
  return {};
}
export function useCreateHere(route: Route) {
  const store = useStoreInstance(); const ui = useUi(); const ctx = useCtx();
  return () => {
    const init = newTodoInit(route, todayStr(ctx));
    // 언제든지 groups by project/area: a new row below the selected one joins that row's group.
    if (route.parts[0] === 'anytime') {
      const near = ui.selected ? store.replica.state.todos.find((t) => t.id === ui.selected) : undefined;
      if (near && near.location.kind !== 'inbox') { init.location = near.location; init.when = { kind: 'none' }; }
    }
    const id = createTodo(store, { title: '', ...init, tagIds: filterTagIds(ui, route.path) }, ui.selected ? { after: ui.selected } : { top: true });
    ui.select(id); ui.setEditingTitle(id);
    return id;
  };
}
