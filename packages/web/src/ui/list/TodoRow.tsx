import { forwardRef, useEffect, useRef, useState } from 'react';
import type { Todo } from '@todo/core';
import { useStoreInstance, useReplica } from '../../store/useStore';
import { deleteTodo, fillTodo, reopenTodo, updateTodo } from '../../store/actions';
import { readTypedTitle } from '../quick/typedTitle';
import { useUi } from '../uiState';
import { TODO_MIME, setDragTodo } from '../dragState';
import { deadlineLabel, hhmm, todayStr, useCtx } from '../time';
import { toZoned } from '@todo/core';
import { CheckIcon, ChecklistIcon, ClockIcon, FlagIcon, MoonIcon, NoteIcon, RepeatIcon, StarIcon, LinkIcon } from '../icons';
import './row.css';

/** HTML drag-and-drop only with a mouse or pen: on touch, long-press gestures reorder instead. */
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

/** Shift-click: select the run between the focus row and this one; Ctrl/⌘-click: toggle this one. */
export function extendSelection(ui: ReturnType<typeof useUi>, id: string, range: boolean) {
  const ids = [...document.querySelectorAll<HTMLElement>('main li[data-todo-id]')].map((el) => el.dataset.todoId!);
  const set = new Set(ui.multi);
  if (ui.selected) set.add(ui.selected);
  if (range && ui.selected) {
    const i = ids.indexOf(ui.selected), j = ids.indexOf(id);
    for (const x of ids.slice(Math.min(i, j), Math.max(i, j) + 1)) set.add(x);
  } else if (set.has(id)) set.delete(id); else set.add(id);
  if (!set.size) { ui.select(null); return; }
  const focus = set.has(id) ? id : [...set].pop()!;
  set.delete(focus);
  ui.select(focus); ui.setMulti(set);
}

export interface RowOptions { showStar?: boolean; /** Replaces the deadline's date text (e.g. under that very day). */ deadlineText?: string; context?: string; trailing?: React.ReactNode; style?: React.CSSProperties }

export const TodoRow = forwardRef<HTMLDivElement, { todo: Todo } & RowOptions>(function TodoRow({ todo, showStar, context, trailing, style, deadlineText }, ref) {
  const store = useStoreInstance();
  const { tags, blocks } = useReplica().state;
  const ui = useUi();
  const ctx = useCtx();
  const lingering = ui.lingering.has(todo.id);
  const closed = todo.status !== 'open';
  const checked = closed ? !lingering : lingering;
  const editing = ui.editingTitle === todo.id;
  const today = todayStr(ctx);
  const tagNames = todo.tagIds.map((id) => tags.find((t) => t.id === id)?.title).filter(Boolean) as string[];
  const checklistDone = todo.checklist.filter((c) => c.done).length;

  const lastPointer = useRef<string>('mouse');
  const onCheck = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (closed) { reopenTodo(store, todo.id); ui.showToast('다시 열었습니다'); return; }
    ui.toggleComplete(todo.id);
  };

  return (
    <div ref={ref} className={`row${ui.selected === todo.id || ui.multi.has(todo.id) ? ' selected' : ''}${checked ? ' done' : ''}`} data-id={todo.id}
      draggable={!editing && !closed && finePointer()}
      onDragStart={(e) => { e.dataTransfer.setData(TODO_MIME, todo.id); e.dataTransfer.setData('text/plain', todo.title); e.dataTransfer.effectAllowed = 'move'; setDragTodo(todo.id); }}
      onDragEnd={() => setDragTodo(null)}
      style={style}
      onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
      onClick={(e) => {
        if (ui.selecting) return extendSelection(ui, todo.id, false);
        if (e.shiftKey || e.metaKey || e.ctrlKey) return extendSelection(ui, todo.id, e.shiftKey);
        ui.select(todo.id);
        if (lastPointer.current === 'touch') ui.setOpenCard(todo.id); // tap opens the card, as on iPhone
      }} onDoubleClick={() => { ui.select(todo.id); ui.setOpenCard(todo.id); }}>
      {ui.selecting && <span className="sel-dot" aria-hidden><CheckIcon /></span>}
      {!ui.selecting && <button role="checkbox" tabIndex={-1} aria-checked={checked} aria-label={`${todo.title || '새 할 일'} 완료로 표시`}
        className={`check${todo.status === 'canceled' ? ' canceled' : ''}`} onClick={onCheck} onDoubleClick={(e) => e.stopPropagation()}>
        <CheckIcon />
      </button>}
      <div className="row-main">
        {showStar && todo.when.kind === 'date' && todo.when.date <= today && !closed &&
          (todo.when.evening ? <MoonIcon className="row-moon" aria-label="오늘 저녁" /> : <StarIcon className="row-star" aria-label="오늘" />)}
        {editing ? <TitleInput todo={todo} /> : (
          <span className={`row-title${todo.title ? '' : ' placeholder'}`}>{todo.title || '새 할 일'}</span>
        )}
        {context && <span className="row-context" id={`row-desc-${todo.id}`}>{context}</span>}
      </div>
      <div className="row-meta" id={`row-meta-${todo.id}`}>
        {tagNames.slice(0, 2).map((t) => <span key={t} className="tag-pill">{t}</span>)}
        {tagNames.length > 2 && <span className="tag-pill">+{tagNames.length - 2}</span>}
        {todo.notes && <NoteIcon aria-label="메모" />}
        {todo.links.length > 0 && <LinkIcon aria-label="링크" />}
        {todo.checklist.length > 0 && <span className="deadline"><ChecklistIcon aria-hidden />{checklistDone}/{todo.checklist.length}</span>}
        {todo.repeat && <RepeatIcon aria-label="반복" />}
        {trailing}
        {!closed && (() => {
          // Today's next time block for this to-do: when it is scheduled to be worked on.
          const b = blocks.filter((x) => x.todoId === todo.id && !x.trashedAt).map((x) => toZoned(x.start).withTimeZone(ctx.zone))
            .filter((z) => z.toPlainDate().toString() === today).sort((x, y) => x.epochMilliseconds - y.epochMilliseconds)[0];
          return b && <span className="deadline block-time" aria-label={`시간 블록 ${hhmm(b)}`}><ClockIcon aria-hidden />{hhmm(b)}</span>;
        })()}
        {todo.deadline && !closed && (() => {
          const d = deadlineLabel(todo.deadline, ctx); if (deadlineText) d.text = deadlineText;
          return <span className={`deadline ${d.state}`} aria-label={`마감 ${d.text}`}><FlagIcon aria-hidden />{d.text}</span>;
        })()}
      </div>
    </div>
  );
});

function TitleInput({ todo }: { todo: Todo }) {
  const store = useStoreInstance();
  const ui = useUi();
  const ctx = useCtx();
  const [value, setValue] = useState(todo.title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const finish = () => {
    const title = value.trim();
    // A new row reads dates and times as quick entry does ("보고서 내일 14시~17시"); renaming an existing to-do never does.
    const typed = !todo.title && title ? readTypedTitle(title, ctx) : null;
    if (!title && !todo.title) deleteTodo(store, todo.id);
    else if (typed) {
      fillTodo(store, todo.id, typed.patch, typed.block, ctx.zone);
      ui.showToast(typed.block ? `${hhmm(toZoned(typed.block.start).withTimeZone(ctx.zone))}–${hhmm(toZoned(typed.block.end).withTimeZone(ctx.zone))}에 시간을 잡았습니다` : '날짜를 읽어 넣었습니다');
    } else if (title !== todo.title) updateTodo(store, todo.id, { title }, '제목 변경');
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
