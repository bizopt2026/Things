import { useEffect } from 'react';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { useUi } from '../uiState';
import { useCtx } from '../time';
import { projectProgress } from '../lists';
import { dropIds, dropTodos, trayProjects, type DropTarget } from '../dropTo';
import { TRAY_DROP, useTray } from '../trayState';
import { InboxIcon, MoreIcon, PieIcon, StarIcon } from '../icons';

interface Slot { key: string; label: string; icon: React.ReactNode; target?: DropTarget }

/**
 * Touch: while a row is long-press dragged, a tray of places rises from the bottom (수신함, 오늘, recent projects, 더보기).
 * Letting go over one moves the row there; 더보기 opens the move finder. The tray only shows during a drag.
 */
export function DropTray() {
  const drag = useTray();
  const s = useReplica().state; const store = useStoreInstance(); const ui = useUi(); const ctx = useCtx();
  const todo = drag ? s.todos.find((t) => t.id === drag.id) : undefined;
  const here = todo?.location.kind === 'project' ? todo.location.projectId : undefined;
  const slots: Slot[] = [
    { key: 'inbox', label: '수신함', icon: <InboxIcon />, target: { kind: 'move', location: { kind: 'inbox' }, label: '수신함' } },
    { key: 'today', label: '오늘', icon: <StarIcon style={{ color: 'var(--star)' }} />, target: { kind: 'today' } },
    ...trayProjects(s, 3, here).map((p): Slot => ({ key: `project:${p.id}`, label: p.title || '새 프로젝트', icon: <PieIcon value={projectProgress(s, p.id)} />,
      target: { kind: 'move', location: { kind: 'project', projectId: p.id }, label: p.title || '새 프로젝트' } })),
    { key: 'more', label: '더보기', icon: <MoreIcon /> },
  ];

  useEffect(() => {
    const on = (e: Event) => {
      const { id, key } = (e as CustomEvent<{ id: string; key: string }>).detail;
      if (key === 'more') { window.dispatchEvent(new CustomEvent('todo:move', { detail: dropIds(ui, id) })); return; }
      const slot = slots.find((x) => x.key === key);
      if (slot?.target) dropTodos(store, ui, ctx, id, slot.target);
    };
    window.addEventListener(TRAY_DROP, on);
    return () => window.removeEventListener(TRAY_DROP, on);
  });

  if (!drag) return null;
  return (
    <div className="drop-tray" role="group" aria-label="여기에 놓아 옮기기">
      {slots.map((x) => (
        <div key={x.key} data-tray={x.key} className="drop-slot" data-over={drag.over === x.key || undefined}>{x.icon}<span>{x.label}</span></div>
      ))}
    </div>
  );
}
