import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useStoreInstance } from '../../store/useStore';
import { TODO_MIME, getDragTodo, setDragTodo } from '../dragState';
import { dropRow, rowTarget, useRowGestures } from '../gestures';
import type { Todo } from '@todo/core';
import { TodoRow, type RowOptions } from './TodoRow';
import { useUi } from '../uiState';
import { TodoCard } from './TodoCard';

export interface Section { key: string; title?: ReactNode; className?: string; todos: Todo[]; rowOptions?: (t: Todo) => RowOptions; footer?: ReactNode }

export function TodoList({ todos, rowOptions }: { todos: Todo[]; rowOptions?: (t: Todo) => RowOptions }) {
  const store = useStoreInstance();
  const [line, setLine] = useState<ReturnType<typeof rowTarget>>(null);
  return (
    <ul className="list"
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
        {todos.map((t) => <ListRow key={t.id} todo={t} options={rowOptions?.(t)} />)}
      </AnimatePresence>
      {line && <li aria-hidden data-testid="reorder-line" className="reorder-line" style={{ top: line.y - 1, left: line.left, width: line.width }} />}
    </ul>
  );
}

function ListRow({ todo: t, options }: { todo: Todo; options?: RowOptions }) {
  const ui = useUi(); const store = useStoreInstance();
  const reduce = useReducedMotion();
  const g = useRowGestures(t, store, {
    swipeRight: () => { ui.setOpenCard(null); ui.setSelecting(true); ui.select(t.id); },
    swipeLeft: () => ui.setWhenSheet([t.id]),
  });
  const open = ui.openCard === t.id;
  return (
    <motion.li data-todo-id={t.id} layout={reduce ? false : 'position'}
      className={g.dx > 20 ? 'swipe-right' : g.dx < -20 ? 'swipe-left' : g.drag ? 'lifted' : undefined}
      initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] } }}
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }} style={{ overflow: open ? 'visible' : 'hidden', touchAction: g.drag ? 'none' : 'pan-y pinch-zoom' }}
      {...(open ? {} : g.handlers)}>
      {open ? <TodoCard todo={t} /> : <TodoRow todo={t} {...options} style={g.dx ? { transform: `translateX(${g.dx}px)` } : undefined} />}
      {g.drag?.line && <span aria-hidden data-testid="reorder-line" className="reorder-line" style={{ top: g.drag.line.y - 1, left: g.drag.line.left, width: g.drag.line.width }} />}
    </motion.li>
  );
}

export function SectionedList({ sections, empty }: { sections: Section[]; empty?: ReactNode }) {
  const total = sections.reduce((n, s) => n + s.todos.length, 0);
  // A section that shows even when empty (a project's heading) means the list is not empty.
  if (!total && empty && !sections.some((s) => s.footer)) return <>{empty}</>;
  return (
    <>
      {sections.map((s) => (s.todos.length || s.footer) ? (
        <section key={s.key} data-section={s.key} aria-label={typeof s.title === 'string' ? s.title : undefined}>
          {s.title && <h2 className={`section-title ${s.className ?? ''}`}>{s.title}</h2>}
          <TodoList todos={s.todos} rowOptions={s.rowOptions} />
          {s.footer}
        </section>
      ) : null)}
    </>
  );
}
