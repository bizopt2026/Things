import { useRef, useState } from 'react';
import { createHeading, createTodo } from '../../store/actions';
import { useStoreInstance } from '../../store/useStore';
import { useRoute } from '../Router';
import { newTodoInit } from '../pages';
import { filterTagIds } from '../TagFilterBar';
import { todayStr, useCtx } from '../time';
import { useUi } from '../uiState';
import { useQuick } from './QuickEntry';
import { PlusIcon } from '../icons';
import { HOUR_PX } from '../today/Timeline';
import { useCalendar } from '../today/EventEditor';
import { atMinutes } from '../today/zoned';

const HOLD_MS = 250, SLOP = 10;
type Drop =
  | { kind: 'row'; before?: string; after?: string; y: number; left: number; width: number }
  | { kind: 'heading'; after?: string; y: number; left: number; width: number }
  | { kind: 'inbox' } | { kind: 'timeline'; min: number } | { kind: 'none' };

/** Where a drag at (x, y) would drop: an Inbox target, a heading gap (left edge in a Project), or between rows. */
function dropAt(x: number, y: number, inProject: boolean): Drop {
  const under = document.elementsFromPoint(x, y);
  if (under.some((el) => el.closest('[data-drop="inbox"]'))) return { kind: 'inbox' };
  const seg = under.map((el) => el.closest<HTMLElement>('.tl-seg')).find(Boolean);
  if (seg) {
    const first = Number(seg.querySelector<HTMLElement>('[data-hour]')?.dataset.hour ?? 0);
    return { kind: 'timeline', min: first * 60 + Math.round(((y - seg.getBoundingClientRect().top) / HOUR_PX) * 4) * 15 };
  }
  const main = document.querySelector('main'); if (!main) return { kind: 'none' };
  const box = main.getBoundingClientRect();
  if (y < box.top || y > box.bottom) return { kind: 'none' };
  const rows = [...main.querySelectorAll<HTMLElement>('li[data-todo-id]')];
  if (inProject && x < box.left + 36) {
    const sections = [...main.querySelectorAll<HTMLElement>('section[data-section]')];
    const sec = [...sections].reverse().find((s) => s.getBoundingClientRect().top <= y) ?? sections[0];
    const r = sec?.getBoundingClientRect();
    const key = sec?.dataset.section;
    return { kind: 'heading', after: key && key !== 'loose' ? key : undefined, y: r ? r.bottom : y, left: box.left + 12, width: box.width - 24 };
  }
  if (!rows.length) return { kind: 'row', y: box.top + 80, left: box.left + 12, width: box.width - 24 };
  const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
  if (next) {
    const b = next.getBoundingClientRect(); const i = rows.indexOf(next);
    return { kind: 'row', before: next.dataset.todoId, after: rows[i - 1]?.dataset.todoId, y: b.top, left: b.left, width: b.width };
  }
  const last = rows[rows.length - 1]!; const b = last.getBoundingClientRect();
  return { kind: 'row', after: last.dataset.todoId, y: b.bottom, left: b.left, width: b.width };
}

/** Floating + (narrow screens): tap → new to-do at the top; hold and drag → drop it where it should go. */
export function MagicPlus() {
  const store = useStoreInstance(); const ui = useUi(); const route = useRoute(); const ctx = useCtx(); const quick = useQuick(); const cal = useCalendar();
  const [drag, setDrag] = useState<{ x: number; y: number; drop: Drop } | null>(null);
  const justDragged = useRef(false);
  const st = useRef<{ x: number; y: number; timer?: ReturnType<typeof setTimeout>; dragging: boolean } | null>(null);
  const [a, projectId] = route.parts;
  const inProject = a === 'project' && !!projectId;
  const isHome = !a;

  const newHere = (place: { before?: string; after?: string; top?: boolean }) => {
    const init = newTodoInit(route, todayStr(ctx));
    const near = place.before ?? place.after;
    const neighbour = near ? store.replica.state.todos.find((t) => t.id === near) : undefined;
    if (neighbour && (a === 'project' || a === 'area')) init.location = neighbour.location;
    if (neighbour && a === 'anytime' && neighbour.location.kind !== 'inbox') { init.location = neighbour.location; init.when = { kind: 'none' }; }
    const id = createTodo(store, { title: '', ...init, tagIds: filterTagIds(ui, route.path) }, place);
    ui.select(id); ui.setOpenCard(id);
  };
  // A tap always means the same thing: quick entry, which files into the list on screen (drag places a row exactly).
  const tap = () => quick.openQuick();
  const drop = (d: Drop) => {
    if (d.kind === 'inbox') quick.openQuick();
    else if (d.kind === 'timeline') cal.openEvent(undefined, atMinutes(todayStr(ctx), d.min, ctx.zone));
    else if (d.kind === 'heading' && projectId) createHeading(store, projectId, '', d.after ? { after: d.after } : undefined); // named in place: the new heading's field takes focus
    else if (d.kind === 'row' && !isHome) newHere(d.before || d.after ? { before: d.before, after: d.after } : { top: true });
    else if (d.kind === 'row') quick.openQuick();
  };
  const startDrag = (x: number, y: number) => { if (st.current) st.current.dragging = true; navigator.vibrate?.(8); setDrag({ x, y, drop: dropAt(x, y, inProject) }); };

  return (
    <>
      <button className={`magic-plus ${drag ? 'dragging' : ''}`} aria-label="새 할 일 추가" style={drag ? { visibility: 'hidden' } : undefined}
        onPointerDown={(e) => {
          // Touch: no follow-up mouse events — they would land on whatever this tap opens (and steal its focus).
          if (e.pointerType !== 'mouse') e.preventDefault();
          justDragged.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
          const { clientX: x, clientY: y } = e;
          st.current = { x, y, dragging: false, timer: setTimeout(() => startDrag(x, y), HOLD_MS) };
        }}
        onPointerMove={(e) => {
          const s = st.current; if (!s) return;
          if (!s.dragging && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP) { clearTimeout(s.timer); startDrag(e.clientX, e.clientY); }
          if (s.dragging) setDrag({ x: e.clientX, y: e.clientY, drop: dropAt(e.clientX, e.clientY, inProject) });
        }}
        onPointerUp={(e) => {
          const s = st.current; st.current = null; if (!s) return;
          clearTimeout(s.timer);
          // A plain tap is handled by the click that follows, so whatever it opens appears after the gesture is over.
          if (s.dragging) { justDragged.current = true; const d = dropAt(e.clientX, e.clientY, inProject); setDrag(null); drop(d); }
        }}
        onPointerCancel={() => { if (st.current) clearTimeout(st.current.timer); st.current = null; setDrag(null); }}
        onClick={() => { if (justDragged.current) justDragged.current = false; else tap(); }}>
        <PlusIcon />
      </button>
      {drag && <div className="magic-ghost" style={{ left: drag.x - 26, top: drag.y - 26 }}><PlusIcon /></div>}
      {drag && (drag.drop.kind === 'row' || drag.drop.kind === 'heading') &&
        <div data-testid="insert-line" className={`insert-line ${drag.drop.kind}`} style={{ top: drag.drop.y - 1, left: drag.drop.left, width: drag.drop.width }} />}
    </>
  );
}
