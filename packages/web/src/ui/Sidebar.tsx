import { useMemo, useState } from 'react';
import type { Todo } from '@todo/core';
import { useReplica, useStoreInstance } from '../store/useStore';
import { createArea, createProject, moveTodo, setWhen } from '../store/actions';
import { TODO_MIME, getDragTodo, setDragTodo } from './dragState';
import { useUi } from './uiState';
import { withRo } from './korean';
import { Link, navigate } from './Router';
import { NAV, SIDEBAR_NAV } from './nav';
import { counts, byOrder, projectProgress } from './lists';
import { todayStr, useCtx } from './time';
import { GearIcon, PieIcon, PlusIcon, AreaIcon, TrashIcon } from './icons';
import { SYNC_TEXT, useSyncStatus } from './syncStatus';
import { hasShellUpdate, useShellUpdate } from '../sync/appUpdate';

/** Where a row dropped on a sidebar item goes: a place (수신함, project, area) or 오늘. */
type DropTarget = { kind: 'move'; location: Todo['location']; label: string } | { kind: 'today' };

/** Drag-and-drop of list rows onto sidebar items. The dragged row moves with the rest of the selection when it is part of it. */
function useSideDrop() {
  const store = useStoreInstance(); const ui = useUi(); const ctx = useCtx();
  const [over, setOver] = useState<string | null>(null);
  return (key: string, target: DropTarget) => ({
    'data-drop-over': over === key || undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!getDragTodo() || !e.dataTransfer.types.includes(TODO_MIME)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      if (over !== key) setOver(key);
    },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === key ? null : o)); },
    onDrop: (e: React.DragEvent) => {
      const id = getDragTodo(); setOver(null);
      if (!id) return;
      e.preventDefault(); setDragTodo(null);
      const selection = ui.selected ? [ui.selected, ...ui.multi] : [...ui.multi];
      const ids = selection.includes(id) ? [...new Set(selection)] : [id];
      if (target.kind === 'today') ids.forEach((t) => setWhen(store, t, { kind: 'date', date: todayStr(ctx), evening: false }));
      else ids.forEach((t) => moveTodo(store, t, target.location));
      const what = ids.length > 1 ? `${ids.length}개를 ` : '';
      ui.showToast(target.kind === 'today' ? `${what}오늘로 옮겼습니다` : `${what}${withRo(target.label)} 옮겼습니다`);
    },
  });
}

export function NavGroups({ large = false }: { large?: boolean }) {
  const s = useReplica().state;
  const ctx = useCtx();
  const c = useMemo(() => counts(s, ctx), [s, ctx]);
  const drop = useSideDrop();
  const projects = s.projects.filter((p) => p.status === 'open').sort(byOrder);
  const areas = [...s.areas].sort(byOrder);
  const projectLink = (p: (typeof projects)[number]) => (
    <Link key={p.id} to={`/project/${p.id}`} className="side-item"
      {...drop(p.id, { kind: 'move', location: { kind: 'project', projectId: p.id }, label: p.title || '새 프로젝트' })}>
      <PieIcon value={projectProgress(s, p.id)} /><span>{p.title || '새 프로젝트'}</span>
    </Link>
  );
  return (
    <>
      <nav className="side-group" aria-label="리스트">
        {NAV.slice(0, 2).map((n) => (
          <Link key={n.key} to={n.path} className="side-item" data-drop={n.key === 'inbox' ? 'inbox' : undefined}
            {...drop(n.key, n.key === 'inbox' ? { kind: 'move', location: { kind: 'inbox' }, label: '수신함' } : { kind: 'today' })}>{n.icon}<span>{n.label}</span>
            {(n.key === 'inbox' ? c.inbox : c.today) > 0 && <span className="count">{n.key === 'inbox' ? c.inbox : c.today}</span>}</Link>
        ))}
      </nav>
      <nav className="side-group" aria-label="일정">
        {SIDEBAR_NAV.slice(2).map((n) => <Link key={n.key} to={n.path} className="side-item">{n.icon}<span>{n.label}</span></Link>)}
        <Link to="/trash" className="side-item"><TrashIcon /><span>휴지통</span></Link>
      </nav>
      {projects.filter((p) => !p.areaId).length > 0 && (
        <nav className="side-group" aria-label="프로젝트">{projects.filter((p) => !p.areaId).map(projectLink)}</nav>
      )}
      {areas.map((a) => (
        <nav key={a.id} className="side-group area" aria-label={a.title || '새 영역'}>
          <Link to={`/area/${a.id}`} className="side-item side-area"
            {...drop(a.id, { kind: 'move', location: { kind: 'area', areaId: a.id }, label: a.title || '새 영역' })}><AreaIcon /><span>{a.title || '새 영역'}</span></Link>
          {projects.filter((p) => p.areaId === a.id).map(projectLink)}
        </nav>
      ))}
      {large && null}
    </>
  );
}

export function NewListButtons() {
  const store = useStoreInstance();
  return (
    <>
      <button onClick={() => { const id = createProject(store, { title: '' }); navigate(`/project/${id}`); }} aria-label="새 프로젝트" title="새 프로젝트"><PlusIcon />프로젝트</button>
      <button onClick={() => navigate(`/area/${createArea(store, '')}`)} aria-label="새 영역" title="새 영역"><PlusIcon />영역</button>
    </>
  );
}

export function Sidebar() {
  const status = useSyncStatus();
  const update = useShellUpdate();
  return (
    <aside className="sidebar">
      <NavGroups />
      {/* Synced is silent; anything else is said in words, above the footer. */}
      {status !== 'idle' && status !== 'syncing' && (
        <Link to="/settings" className={`side-sync ${status}`} title={`동기화: ${SYNC_TEXT[status]}`}>
          <span className={`sync-dot ${status}`} aria-hidden />{status === 'offline' ? '오프라인' : status === 'error' ? '동기화 실패' : '이 기기에만 저장됨'}
        </Link>
      )}
      <div className="side-footer">
        <NewListButtons />
        {/* Keyboard users find the sheet with "?"; everyone else needs to see that it exists. */}
        <button type="button" className="side-keys" onClick={() => window.dispatchEvent(new Event('todo:shortcuts'))} title="단축키 (?)" aria-label="단축키"><kbd>?</kbd></button>
        <Link to="/settings" className="side-item side-settings" aria-label="설정">
          {hasShellUpdate(update) && <span className="update-dot" role="img" aria-label="새 버전이 있습니다" title="새 버전이 있습니다" />}
          {(status === 'idle' || status === 'syncing') && <span className={`sync-dot ${status}`} aria-label={`동기화: ${SYNC_TEXT[status]}`} title={`동기화: ${SYNC_TEXT[status]}`} />}<GearIcon />
        </Link>
      </div>
    </aside>
  );
}
