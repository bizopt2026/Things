import { useSyncExternalStore } from 'react';

/** The to-do currently being dragged (HTML5 drag from a row), so drop targets can show themselves. */
let current: string | null = null;
const subs = new Set<() => void>();
export const setDragTodo = (id: string | null) => { if (current !== id) { current = id; subs.forEach((f) => f()); } };
export const getDragTodo = () => current;
export const useDragTodo = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current);
export const TODO_MIME = 'text/x-todo-id';
