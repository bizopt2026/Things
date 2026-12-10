import { useEffect, useRef, useState } from 'react';
import type { Todo } from '@todo/core';
import { moveTodo, reorderTodo } from '../store/actions';
import type { Store } from '../store/store';
import { setDragTodo } from './dragState';
import { TRAY_DROP, endTray, overTray, startTray, trayTarget } from './trayState';

export const SWIPE_PX = 60, EDGE_PX = 20, HOLD_MS = 350, SLOP_PX = 10;

/** Drop `id` before/after `target`, adopting the target's place when it sits under another Project heading. */
export function dropRow(store: Store, id: string, target: string, before: boolean) {
  if (id === target) return;
  const todos = store.replica.state.todos;
  const me = todos.find((t) => t.id === id), there = todos.find((t) => t.id === target);
  if (!me || !there) return;
  const place = before ? { before: target } : { after: target };
  const sameHome = JSON.stringify(me.location) === JSON.stringify(there.location);
  if (!sameHome && there.location.kind === 'project' && me.location.kind === 'project' && me.location.projectId === there.location.projectId) moveTodo(store, id, there.location, place);
  else reorderTodo(store, id, place);
}

/** Where a row dragged to clientY would land among the visible rows (skipping itself). */
export function rowTarget(clientY: number, dragging: string): { id: string; before: boolean; y: number; left: number; width: number } | null {
  const rows = [...document.querySelectorAll<HTMLElement>('main li[data-todo-id]')].filter((r) => r.dataset.todoId !== dragging);
  if (!rows.length) return null;
  for (const r of rows) {
    const b = r.getBoundingClientRect();
    if (clientY < b.top + b.height / 2) return { id: r.dataset.todoId!, before: true, y: b.top, left: b.left, width: b.width };
  }
  const b = rows[rows.length - 1]!.getBoundingClientRect();
  return { id: rows[rows.length - 1]!.dataset.todoId!, before: false, y: b.bottom, left: b.left, width: b.width };
}

/** The timeline slot under a finger (date and minute, snapped to 15), when a dragged row is held over Today's timeline. */
export function timelineTarget(clientX: number, clientY: number): { date: string; min: number } | null {
  const seg = document.elementsFromPoint(clientX, clientY).find((el) => el instanceof HTMLElement && el.matches('.tl-seg[data-date]')) as HTMLElement | undefined;
  const first = seg?.querySelector<HTMLElement>('[data-hour]');
  if (!seg || !first) return null;
  const top = seg.getBoundingClientRect().top;
  const min = Number(first.dataset.hour) * 60 + Math.round((((clientY - top) / 40) * 60) / 15) * 15;
  return { date: seg.dataset.date!, min: Math.max(0, Math.min(1425, min)) };
}

type Phase = 'idle' | 'pending' | 'swipe' | 'drag' | 'scroll';
export interface RowGestureHandlers {
  onPointerDown(e: React.PointerEvent): void; onPointerMove(e: React.PointerEvent): void;
  onPointerUp(e: React.PointerEvent): void; onPointerCancel(e: React.PointerEvent): void;
}

/**
 * Touch gestures on a row: horizontal swipe (right ≥60px → multi-select, left ≥60px → When sheet),
 * long-press (350ms) then drag → reorder, or move it by letting go over the drop tray that rises from the bottom.
 * Vertical movement first means scroll; edge starts are ignored.
 */
export function useRowGestures(todo: Todo, store: Store, on: { swipeRight(): void; swipeLeft(): void; timeBlock?(date: string, min: number): void }) {
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState<{ y: number; line: ReturnType<typeof rowTarget> } | null>(null);
  const st = useRef<{ phase: Phase; x: number; y: number; timer?: ReturnType<typeof setTimeout>; id: number } | null>(null);

  // While dragging, stop the page from scrolling under the finger.
  useEffect(() => {
    if (!drag) return;
    const stop = (e: TouchEvent) => e.preventDefault();
    document.addEventListener('touchmove', stop, { passive: false });
    return () => document.removeEventListener('touchmove', stop);
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { const s = st.current; if (s?.timer) clearTimeout(s.timer); if (s?.phase === 'drag') { setDragTodo(null); endTray(); } st.current = null; setDx(0); setDrag(null); };
  const handlers: RowGestureHandlers = {
    onPointerDown(e) {
      if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('button, input')) return;
      if (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX) return;
      const target = e.currentTarget as HTMLElement; const pid = e.pointerId; const y = e.clientY;
      st.current = { phase: 'pending', x: e.clientX, y, id: pid, timer: setTimeout(() => {
        if (st.current?.phase !== 'pending') return;
        st.current.phase = 'drag';
        try { target.setPointerCapture(pid); } catch { /* pointer gone */ }
        navigator.vibrate?.(10);
        if (on.timeBlock) setDragTodo(todo.id); // Today's timeline opens its hours as a drop target
        startTray(todo.id);
        setDrag({ y, line: rowTarget(y, todo.id) });
      }, HOLD_MS) };
    },
    onPointerMove(e) {
      const s = st.current; if (!s || e.pointerId !== s.id) return;
      const mx = e.clientX - s.x, my = e.clientY - s.y;
      if (s.phase === 'pending') {
        if (Math.abs(my) > SLOP_PX && Math.abs(my) >= Math.abs(mx)) { clearTimeout(s.timer); s.phase = 'scroll'; return; }
        if (Math.abs(mx) > SLOP_PX && Math.abs(mx) > Math.abs(my)) { clearTimeout(s.timer); s.phase = 'swipe'; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
      }
      if (s.phase === 'swipe') setDx(Math.max(-120, Math.min(120, mx)));
      if (s.phase === 'drag') {
        const tray = trayTarget(e.clientX, e.clientY); overTray(tray);
        setDrag({ y: e.clientY, line: tray || (on.timeBlock && timelineTarget(e.clientX, e.clientY)) ? null : rowTarget(e.clientY, todo.id) });
      }
    },
    onPointerUp(e) {
      const s = st.current; if (!s || e.pointerId !== s.id) return;
      const mx = e.clientX - s.x;
      if (s.phase === 'swipe') { if (mx >= SWIPE_PX) on.swipeRight(); else if (mx <= -SWIPE_PX) on.swipeLeft(); }
      const tray = s.phase === 'drag' ? trayTarget(e.clientX, e.clientY) : null;
      const slot = s.phase === 'drag' && !tray && on.timeBlock ? timelineTarget(e.clientX, e.clientY) : null;
      if (tray) window.dispatchEvent(new CustomEvent(TRAY_DROP, { detail: { id: todo.id, key: tray } }));
      else if (slot) on.timeBlock!(slot.date, slot.min);
      else if (s.phase === 'drag' && drag?.line) dropRow(store, todo.id, drag.line.id, drag.line.before);
      if (s.phase === 'swipe' || s.phase === 'drag') e.preventDefault();
      const suppress = s.phase === 'swipe' || s.phase === 'drag';
      reset();
      if (suppress) { const kill = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); }; window.addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', kill, { capture: true }), 50); }
    },
    onPointerCancel() { reset(); },
  };
  return { handlers, dx, drag };
}
