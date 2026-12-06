import { forwardRef, useEffect, useRef, useState } from 'react';
import type { Todo } from '@todo/core';
import { useStoreInstance, useReplica } from '../../store/useStore';
import { deleteTodo, reopenTodo, updateTodo } from '../../store/actions';
import { useUi } from '../uiState';
import { TODO_MIME, setDragTodo } from '../dragState';
import { deadlineLabel, todayStr, useCtx } from '../time';
import { CheckIcon, ChecklistIcon, FlagIcon, MoonIcon, NoteIcon, RepeatIcon, StarIcon, LinkIcon } from '../icons';
import './row.css';

/** Shift-click: select the run between the focus row and this one; Ctrl/⌘-click: toggle this one. */
export function extendSelection(ui: ReturnType<typeof useUi>, id: string, range: boolean) {
  const ids = [...document.querySelectorAll<HTMLElement>('main li[data-todo-id]')].map((el) => el.dataset.todoId!);
  const set = new Set(ui.multi);
  if (ui.selected) set.add(ui.selected);
  if (range && ui.selected) {
    const i = ids.indexOf(ui.selected), j = ids.indexOf(id);
    for (const x of ids.slice(Math.min(i, j), Math.max(i, j) + 1)) set.add(x);
  } else if (set.has(id)) set.delete(id); else set.add(id);
  set.delete(id);
  if (!range && !set.size && ui.selected === id) { ui.select(null); return; }
  const keep = new Set(set);
  ui.select(id); ui.setMulti(keep);
}

export interface RowOptions { showStar?: boolean; context?: string; trailing?: React.ReactNode }

export const TodoRow = forwardRef<HTMLDivElement, { todo: Todo } & RowOptions>(function TodoRow({ todo, showStar, context, trailing }, ref) {
  const store = useStoreInstance();
  const { tags } = useReplica().state;
  const ui = useUi();
  const ctx = useCtx();
  const lingering = ui.lingering.has(todo.id);
  const closed = todo.status !== 'open';
  const checked = closed ? !lingering : lingering;
  const editing = ui.editingTitle === todo.id;
  const today = todayStr(ctx);
  const tagNames = todo.tagIds.map((id) => tags.find((t) => t.id === id)?.title).filter(Boolean) as string[];
  const checklistDone = todo.checklist.filter((c) => c.done).length;

  const onCheck = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (closed) { reopenTodo(store, todo.id); ui.showToast('다시 열었습니다'); return; }
    ui.toggleComplete(todo.id);
  };

  return (
    <div ref={ref} className={`row${ui.selected === todo.id || ui.multi.has(todo.id) ? ' selected' : ''}${checked ? ' done' : ''}`} data-id={todo.id}
      draggable={!editing && !closed}
      onDragStart={(e) => { e.dataTransfer.setData(TODO_MIME, todo.id); e.dataTransfer.setData('text/plain', todo.title); e.dataTransfer.effectAllowed = 'move'; setDragTodo(todo.id); }}
      onDragEnd={() => setDragTodo(null)}
      onClick={(e) => (e.shiftKey || e.metaKey || e.ctrlKey ? extendSelection(ui, todo.id, e.shiftKey) : ui.select(todo.id))} onDoubleClick={() => { ui.select(todo.id); ui.setOpenCard(todo.id); }}>
      <button role="checkbox" aria-checked={checked} aria-label={`${todo.title || '새 할 일'} 완료`}
        className={`check${todo.status === 'canceled' ? ' canceled' : ''}`} onClick={onCheck} onDoubleClick={(e) => e.stopPropagation()}>
        <CheckIcon />
      </button>
      <div className="row-main">
        {showStar && todo.when.kind === 'date' && todo.when.date <= today && !closed &&
          (todo.when.evening ? <MoonIcon className="row-moon" aria-label="오늘 저녁" /> : <StarIcon className="row-star" aria-label="오늘" />)}
        {editing ? <TitleInput todo={todo} /> : (
          <span className={`row-title${todo.title ? '' : ' placeholder'}`}>{todo.title || '새 할 일'}</span>
        )}
        {context && <span className="row-context">{context}</span>}
      </div>
      <div className="row-meta">
        {tagNames.slice(0, 2).map((t) => <span key={t} className="tag-pill">{t}</span>)}
        {tagNames.length > 2 && <span className="tag-pill">+{tagNames.length - 2}</span>}
        {todo.notes && <NoteIcon aria-label="메모" />}
        {todo.links.length > 0 && <LinkIcon aria-label="링크" />}
        {todo.checklist.length > 0 && <span className="deadline"><ChecklistIcon aria-hidden />{checklistDone}/{todo.checklist.length}</span>}
        {todo.repeat && <RepeatIcon aria-label="반복" />}
        {trailing}
        {todo.deadline && !closed && (() => {
          const d = deadlineLabel(todo.deadline, ctx);
          return <span className={`deadline ${d.state}`} aria-label={`마감 ${d.text}`}><FlagIcon aria-hidden />{d.text}</span>;
        })()}
      </div>
    </div>
  );
});

function TitleInput({ todo }: { todo: Todo }) {
  const store = useStoreInstance();
  const ui = useUi();
  const [value, setValue] = useState(todo.title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const finish = () => {
    const title = value.trim();
    if (!title && !todo.title) deleteTodo(store, todo.id);
    else if (title !== todo.title) updateTodo(store, todo.id, { title }, '제목 변경');
    ui.setEditingTitle(null);
  };
  return (
    <input ref={ref} className="row-input" value={value} placeholder="새 할 일" aria-label="할 일 제목"
      onChange={(e) => setValue(e.target.value)} onBlur={finish} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish();
        if (e.key === 'Escape') finish();
      }} />
  );
}
