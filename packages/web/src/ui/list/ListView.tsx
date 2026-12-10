import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useStoreInstance } from '../../store/useStore';
import { TODO_MIME, getDragTodo, setDragTodo } from '../dragState';
import { dropRow, rowTarget, useRowGestures } from '../gestures';
import { isWorkTodo, type Todo } from '@todo/core';
import { TodoRow, type RowOptions } from './TodoRow';
import { useUi, useUiRef } from '../uiState';
import { TodoCard } from './TodoCard';
import { addBlock, localZone } from '../../store/actions';
import { outlookStatus } from '../../sync/outlook';
import { blockBusyNote } from '../today/Timeline';
import { atMinutes, fmtMin } from '../today/zoned';

/**
 * Rows slide to their new place when one above opens or closes. Motion measures every such row on each change, so a
 * screen with more rows than this lets them snap into place instead (a long logbook, a busy week).
 */
export const SLIDE_MAX_ROWS = 60;
const SlideRows = createContext(true);

export interface Section { key: string; title?: ReactNode; /** Accessible name of the list when the title is not plain text. */ label?: string; className?: string; todos: Todo[]; rowOptions?: (t: Todo) => RowOptions; footer?: ReactNode }

export function TodoList({ todos, rowOptions, label = '할 일' }: { todos: Todo[]; rowOptions?: (t: Todo) => RowOptions; label?: string }) {
  const store = useStoreInstance(); const ui = useUi();
  const [line, setLine] = useState<ReturnType<typeof rowTarget>>(null);
  // Tab reaches the list once: on the selected row, or on the first row when none here is selected.
  const tabStop = todos.some((t) => t.id === ui.selected) ? ui.selected : todos[0]?.id;
  return (
    <ul className="list" role="listbox" aria-label={label} aria-multiselectable={ui.selecting || ui.multi.size > 0 || undefined}
      onDragOver={(e) => {
        const id = getDragTodo();
        if (!id || !e.dataTransfer.types.includes(TODO_MIME)) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        setLine(rowTarget(e.clientY, id));
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setLine(null); }}
      onDrop={(e) => {
        const id = getDragTodo(); const t = rowTarget(e.clientY, id ?? '');
        setLine(null);
        if (!id || !t) return;
        e.preventDefault(); setDragTodo(null);
        dropRow(store, id, t.id, t.before);
      }}>
      <AnimatePresence initial={false}>
        {todos.map((t) => <ListRow key={t.id} todo={t} options={rowOptions?.(t)} tabStop={t.id === tabStop}
          focus={ui.selected === t.id} selected={ui.selected === t.id || ui.multi.has(t.id)} open={ui.openCard === t.id}
          editing={ui.editingTitle === t.id} lingering={ui.lingering.has(t.id)} selecting={ui.selecting} />)}
      </AnimatePresence>
      {line && <li aria-hidden data-testid="reorder-line" className="reorder-line" style={{ top: line.y - 1, left: line.left, width: line.width }} />}
    </ul>
  );
}

interface RowProps {
  todo: Todo; options?: RowOptions; tabStop: boolean;
  /** This row is the selection's focus row (`ui.selected`). */ focus: boolean;
  selected: boolean; open: boolean; editing: boolean; lingering: boolean; selecting: boolean;
}
const sameOptions = (a?: RowOptions, b?: RowOptions) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a) as (keyof RowOptions)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};
/** A row re-renders only when what it shows changes, not on every change of the UI state. */
const ListRow = memo(function ListRow({ todo: t, options, tabStop, focus, selected, open, editing, lingering, selecting }: RowProps) {
  const uiRef = useUiRef(); const store = useStoreInstance();
  const li = useRef<HTMLLIElement>(null);
  // Selection moved here by the keyboard: bring focus along, unless focus is in a field or elsewhere on purpose.
  useEffect(() => {
    if (!focus || open) return;
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body || a.getAttribute('role') === 'option') li.current?.focus({ preventScroll: false });
  }, [focus, open]);
  const reduce = useReducedMotion();
  const slide = useContext(SlideRows) && !reduce;
  const g = useRowGestures(t, store, {
    swipeRight: () => { const ui = uiRef.current; ui.setOpenCard(null); ui.setSelecting(true); ui.select(t.id); },
    // The sheet acts on this row: mark it so it is plain which to-do is being scheduled.
    swipeLeft: () => { const ui = uiRef.current; ui.select(t.id); ui.setWhenSheet([t.id]); },
    // Long-press drag onto Today's timeline: the same as dropping it there with a mouse.
    timeBlock: (date, min) => {
      const zone = localZone();
      addBlock(store, t.id, atMinutes(date, min, zone), zone);
      uiRef.current.showToast(`${fmtMin(min)}에 시간을 잡았습니다${blockBusyNote(outlookStatus(), date, min, min + 60, zone, isWorkTodo(store.replica.state, t))}`);
    },
  });
  return (
    <motion.li ref={li} data-todo-id={t.id} role="option" aria-selected={selected} tabIndex={tabStop ? 0 : -1}
      // Named by its title alone; context, dates and badges are its description, read after a pause.
      aria-label={t.title || '새 할 일'} aria-describedby={`row-desc-${t.id} row-meta-${t.id}`}
      // Tabbing onto a row selects it; a click or tap selects through the row's own handler.
      onFocus={(e) => { const ui = uiRef.current; if (e.target === e.currentTarget && e.currentTarget.matches(':focus-visible') && !ui.selecting && !ui.multi.size && ui.selected !== t.id) ui.select(t.id); }} layout={slide ? 'position' : false}
      className={g.dx > 20 ? 'swipe-right' : g.dx < -20 ? 'swipe-left' : g.drag ? 'lifted' : undefined}
      initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] } }}
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }} style={{ overflow: open ? 'visible' : 'hidden', touchAction: g.drag ? 'none' : 'pan-y pinch-zoom' }}
      {...(open ? {} : g.handlers)}>
      {open ? <TodoCard todo={t} /> : <TodoRow todo={t} {...options} selected={selected} editing={editing} lingering={lingering} selecting={selecting}
        style={g.dx ? { transform: `translateX(${g.dx}px)` } : undefined} />}
      {g.drag?.line && <span aria-hidden data-testid="reorder-line" className="reorder-line" style={{ top: g.drag.line.y - 1, left: g.drag.line.left, width: g.drag.line.width }} />}
    </motion.li>
  );
}, (a, b) => a.todo === b.todo && a.tabStop === b.tabStop && a.focus === b.focus && a.selected === b.selected && a.open === b.open
  && a.editing === b.editing && a.lingering === b.lingering && a.selecting === b.selecting && sameOptions(a.options, b.options));

export function SectionedList({ sections, empty }: { sections: Section[]; empty?: ReactNode }) {
  const total = sections.reduce((n, s) => n + s.todos.length, 0);
  // A section that shows even when empty (a project's heading) means the list is not empty.
  if (!total && empty && !sections.some((s) => s.footer)) return <>{empty}</>;
  return (
    <SlideRows.Provider value={total <= SLIDE_MAX_ROWS}>
      {sections.map((s) => (s.todos.length || s.footer) ? (
        <section key={s.key} data-section={s.key} aria-label={s.label ?? (typeof s.title === 'string' ? s.title : undefined)}>
          {s.title && <h2 className={`section-title ${s.className ?? ''}`}>{s.title}</h2>}
          <TodoList todos={s.todos} rowOptions={s.rowOptions} label={s.label ?? (typeof s.title === 'string' ? s.title : undefined)} />
          {s.footer}
        </section>
      ) : null)}
    </SlideRows.Provider>
  );
}
