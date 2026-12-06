import type { Todo } from '@todo/core';
import { TodoRow } from './TodoRow';
/** Placeholder until the inline card editor (Task 4). */
export function TodoCard({ todo }: { todo: Todo }) { return <TodoRow todo={todo} />; }
