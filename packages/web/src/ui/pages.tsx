import { NAV } from './nav';
import { useMemo, type ReactNode } from 'react';
import { buildToday, effectiveWhen, logbook, trash, type Todo, type When } from '@todo/core';
import { useReplica, useStoreInstance } from '../store/useStore';
import { createHeading, createTodo, emptyTrash, restoreTodo, updateProject } from '../store/actions';
import { SectionedList } from './list/ListView';
import { anytimeTodos, byOrder, contextLabel, inboxTodos, projectProgress, somedayTodos } from './lists';
import { todayStr, useCtx } from './time';
import { useUi } from './uiState';
import { Link, navigate, type Route } from './Router';
import { TrashIcon, BoxIcon, ChevronLeft, InboxIcon, LayersIcon, LogbookIcon, MoonIcon, PieIcon, StarIcon } from './icons';

export function PageHead({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <>
      <Link to="/" className="back" aria-label="목록으로"><ChevronLeft />목록</Link>
      <header className="page-head">{icon}<h1>{title}</h1>{children}</header>
    </>
  );
}
const Empty = ({ icon, text }: { icon: ReactNode; text: string }) => <div className="empty">{icon}<span>{text}</span></div>;

export function InboxPage() {
  const s = useReplica().state; const ctx = useCtx();
  const todos = useMemo(() => inboxTodos(s, ctx), [s, ctx]);
  return (
    <div className="page">
      <PageHead icon={<InboxIcon style={{ color: '#4a90e2' }} />} title={NAV[0]!.label} />
      <SectionedList sections={[{ key: 'inbox', todos }]} empty={<Empty icon={<InboxIcon />} text="떠오르는 일을 모두 여기에 담으세요" />} />
    </div>
  );
}

export function TodayPage({ timeline }: { timeline?: ReactNode }) {
  const s = useReplica().state; const ctx = useCtx();
  const v = useMemo(() => buildToday(s, ctx), [s, ctx]);
  const opts = (t: Todo) => ({ context: contextLabel(t, s) });
  const empty = !v.todos.length && !v.evening.length && !v.timeline.length && !v.allDay.length;
  return (
    <div className="page">
      <PageHead icon={<StarIcon style={{ color: 'var(--star)' }} />} title={NAV[1]!.label} />
      {timeline}
      {empty ? <Empty icon={<StarIcon />} text="오늘 할 일이 없습니다. 차분한 하루예요." /> : (
        <SectionedList sections={[
          { key: 'today', todos: v.todos, rowOptions: opts },
          { key: 'evening', title: <><MoonIcon style={{ color: 'var(--evening)' }} />오늘 저녁</>, className: 'evening', todos: v.evening, rowOptions: opts },
        ]} />
      )}
    </div>
  );
}

export function AnytimePage() {
  const s = useReplica().state; const ctx = useCtx(); const today = todayStr(ctx);
  const todos = useMemo(() => anytimeTodos(s, ctx), [s, ctx]);
  const groups = new Map<string, { title: string; todos: Todo[] }>();
  for (const t of todos) {
    const key = t.location.kind === 'project' ? `p:${t.location.projectId}` : t.location.kind === 'area' ? `a:${t.location.areaId}` : 'none';
    const g = groups.get(key) ?? { title: contextLabel(t, s) ?? '기타', todos: [] };
    g.todos.push(t); groups.set(key, g);
  }
  const star = (t: Todo) => { const w = effectiveWhen(t, s); return { showStar: w.kind === 'date' && w.date <= today }; };
  return (
    <div className="page">
      <PageHead icon={<LayersIcon style={{ color: '#3aa99f' }} />} title={NAV[3]!.label} />
      <SectionedList sections={[...groups].map(([key, g]) => ({ key, title: g.title, todos: g.todos, rowOptions: star }))}
        empty={<Empty icon={<LayersIcon />} text="지금 시작할 수 있는 일이 여기에 모입니다" />} />
    </div>
  );
}

export function SomedayPage() {
  const s = useReplica().state; const ctx = useCtx();
  const todos = useMemo(() => somedayTodos(s, ctx), [s, ctx]);
  return (
    <div className="page">
      <PageHead icon={<BoxIcon style={{ color: 'var(--someday)' }} />} title={NAV[4]!.label} />
      <SectionedList sections={[{ key: 'someday', todos, rowOptions: (t) => ({ context: contextLabel(t, s) }) }]}
        empty={<Empty icon={<BoxIcon />} text="언젠가 하고 싶은 일을 부담 없이 보관하세요" />} />
    </div>
  );
}

export function TrashPage() {
  const s = useReplica().state; const store = useStoreInstance(); const ui = useUi();
  const todos = useMemo(() => trash(s), [s]);
  return (
    <div className="page">
      <PageHead icon={<TrashIcon style={{ color: 'var(--text-2)' }} />} title="휴지통">
        {todos.length > 0 && <button className="ghost-btn head-action" onClick={() => {
          if (window.confirm(`휴지통의 ${todos.length}개를 영구히 지울까요? 되돌릴 수 없습니다.`)) { emptyTrash(store); ui.showToast('휴지통을 비웠습니다'); }
        }}>휴지통 비우기</button>}
      </PageHead>
      <SectionedList sections={[{ key: 'trash', todos, rowOptions: (t) => ({ context: contextLabel(t, s),
        trailing: <button className="row-action" onClick={(e) => { e.stopPropagation(); restoreTodo(store, t.id); ui.showToast('되살렸습니다'); }}>되살리기</button> }) }]}
        empty={<Empty icon={<TrashIcon />} text="휴지통이 비어 있습니다" />} />
    </div>
  );
}

export function LogbookPage() {
  const s = useReplica().state;
  const todos = useMemo(() => logbook(s), [s]);
  return (
    <div className="page">
      <PageHead icon={<LogbookIcon style={{ color: '#34a853' }} />} title={NAV[5]!.label} />
      <SectionedList sections={[{ key: 'log', todos, rowOptions: (t) => ({ context: contextLabel(t, s) }) }]}
        empty={<Empty icon={<LogbookIcon />} text="완료한 일이 여기에 기록됩니다" />} />
    </div>
  );
}

export function ProjectPage({ id }: { id: string }) {
  const store = useStoreInstance();
  const s = useReplica().state;
  const p = s.projects.find((x) => x.id === id);
  if (!p) return <div className="page"><PageHead title="프로젝트를 찾을 수 없습니다" /></div>;
  const mine = s.todos.filter((t) => t.location.kind === 'project' && t.location.projectId === id && t.status === 'open' && !t.trashedAt).sort(byOrder);
  const headings = s.headings.filter((h) => h.projectId === id && !h.archived).sort(byOrder);
  const inHeading = (hid?: string) => mine.filter((t) => t.location.kind === 'project' && t.location.headingId === hid);
  return (
    <div className="page">
      <PageHead icon={<span style={{ color: 'var(--accent)' }}><PieIcon value={projectProgress(s, id)} /></span>}
        title={<input className="row-input" aria-label="프로젝트 이름" defaultValue={p.title} style={{ fontSize: 'inherit', fontWeight: 'inherit' }}
          onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== p.title) updateProject(store, id, { title: v }); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} />} />
      {p.notes && <p className="page-notes">{p.notes}</p>}
      <SectionedList sections={[
        { key: 'loose', todos: inHeading(undefined) },
        ...headings.map((h) => ({ key: h.id, title: h.title, todos: inHeading(h.id) , footer: <span /> })),
      ]} empty={<Empty icon={<PieIcon value={0} />} text="Space를 누르거나 + 버튼으로 할 일을 추가하세요" />} />
      <div style={{ marginTop: 24, display: 'flex', gap: 8 }}>
        <button className="ghost-btn" onClick={() => { const t = window.prompt('머리글 이름'); if (t?.trim()) createHeading(store, id, t.trim()); }}>+ 머리글</button>
        <button className="ghost-btn" onClick={() => { updateProject(store, id, { status: 'done' }); navigate('/logbook'); }}>프로젝트 완료</button>
      </div>
    </div>
  );
}

export function AreaPage({ id }: { id: string }) {
  const s = useReplica().state; const ctx = useCtx();
  const a = s.areas.find((x) => x.id === id);
  if (!a) return <div className="page"><PageHead title="영역을 찾을 수 없습니다" /></div>;
  const projects = s.projects.filter((p) => p.areaId === id && p.status === 'open').sort(byOrder);
  const todos = s.todos.filter((t) => t.location.kind === 'area' && t.location.areaId === id && t.status === 'open' && !t.trashedAt &&
    effectiveWhen(t, s).kind !== 'someday').sort(byOrder);
  const today = todayStr(ctx);
  return (
    <div className="page">
      <PageHead icon={<BoxIcon />} title={a.title} />
      {projects.length > 0 && <nav className="side-group" aria-label="프로젝트">{projects.map((p) => (
        <Link key={p.id} to={`/project/${p.id}`} className="side-item"><PieIcon value={projectProgress(s, p.id)} /><span>{p.title}</span></Link>))}</nav>}
      <SectionedList sections={[{ key: 'todos', todos, rowOptions: (t) => ({ showStar: t.when.kind === 'date' && t.when.date <= today }) }]} />
    </div>
  );
}

/** Where a todo created on this route lives. */
export function newTodoInit(route: Route, today: string): Partial<Todo> {
  const [a, b] = route.parts;
  const date = (evening = false): When => ({ kind: 'date', date: today, evening });
  if (a === 'today') return { when: date() };
  if (a === 'someday') return { when: { kind: 'someday' } };
  if (a === 'project' && b) return { location: { kind: 'project', projectId: b } };
  if (a === 'area' && b) return { location: { kind: 'area', areaId: b } };
  return {};
}
export function useCreateHere(route: Route) {
  const store = useStoreInstance(); const ui = useUi(); const ctx = useCtx();
  return () => {
    const id = createTodo(store, { title: '', ...newTodoInit(route, todayStr(ctx)) }, ui.selected ? { after: ui.selected } : { top: true });
    ui.select(id); ui.setEditingTitle(id);
    return id;
  };
}
