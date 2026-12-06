import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import type { Todo } from '@todo/core';
import { TodoRow, type RowOptions } from './TodoRow';
import { useUi } from '../uiState';
import { TodoCard } from './TodoCard';

export interface Section { key: string; title?: ReactNode; className?: string; todos: Todo[]; rowOptions?: (t: Todo) => RowOptions; footer?: ReactNode }

export function TodoList({ todos, rowOptions }: { todos: Todo[]; rowOptions?: (t: Todo) => RowOptions }) {
  const ui = useUi();
  const reduce = useReducedMotion();
  return (
    <ul className="list">
      <AnimatePresence initial={false}>
        {todos.map((t) => (
          <motion.li key={t.id} data-todo-id={t.id} layout={reduce ? false : 'position'}
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] } }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }} style={{ overflow: ui.openCard === t.id ? 'visible' : 'hidden' }}>
            {ui.openCard === t.id ? <TodoCard todo={t} /> : <TodoRow todo={t} {...rowOptions?.(t)} />}
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

export function SectionedList({ sections, empty }: { sections: Section[]; empty?: ReactNode }) {
  const total = sections.reduce((n, s) => n + s.todos.length, 0);
  if (!total && empty) return <>{empty}</>;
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
