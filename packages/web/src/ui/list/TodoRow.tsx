import { forwardRef, useEffect, useRef, useState } from 'react';
import type { Todo } from '@todo/core';
import { useStoreInstance, useReplica } from '../../store/useStore';
import { deleteTodo, reopenTodo } from '../../store/actions';
import { saveTypedTitle } from './saveTitle';
import { useUi, useUiRef, type UiState } from '../uiState';
import { TODO_MIME, setDragTodo } from '../dragState';
import { deadlineLabel, hhmm, todayStr, useCtx } from '../time';
import { epochMs, localDate, type TimeBlock } from '@todo/core';
import { toZoned } from '@todo/core';

/** Live time blocks by to-do, built once per blocks array (every row looks up its own). */
const blockIndex = new WeakMap<TimeBlock[], Map<string, TimeBlock[]>>();
function blocksOf(blocks: TimeBlock[], todoId: string): TimeBlock[] {
  let m = blockIndex.get(blocks);
  if (!m) {
    m = new Map();
    for (const b of blocks) if (!b.trashedAt) { const l = m.get(b.todoId); if (l) l.push(b); else m.set(b.todoId, [b]); }
    blockIndex.set(blocks, m);
  }
  return m.get(todoId) ?? [];
}
import { CheckIcon, ChecklistIcon, ClockIcon, FlagIcon, MoonIcon, NoteIcon, RepeatIcon, StarIcon, LinkIcon } from '../icons';
import './row.css';

/** HTML drag-and-drop only with a mouse or pen: on touch, long-press gestures reorder instead. Read once per second at most (every row asks). */
let pointerCache: { fine: boolean; at: number } | undefined;
const finePointer = () => {
  const now = Date.now();
  if (!pointerCache || now - pointerCache.at > 1000) pointerCache = { fine: typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches, at: now };
  return pointerCache.fine;
};

/** Shift-click: select the run between the focus row and this one; Ctrl/⌘-click: toggle this one. */
export function extendSelection(ui: UiState, id: string, range: boolean) {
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

/** What a row shows of the UI state, given by its list so that a row re-renders only when its own part changes. */
export interface RowState { selected: boolean; editing: boolean; lingering: boolean; selecting: boolean }

export const TodoRow = forwardRef<HTMLDivElement, { todo: Todo } & RowOptions & RowState>(function TodoRow({ todo, showStar, context, trailing, style, deadlineText, selected, editing, lingering, selecting }, ref) {
  const store = useStoreInstance();
  const { tags, blocks } = useReplica().state;
  const uiRef = useUiRef();
  const ctx = useCtx();
  const closed = todo.status !== 'open';
  const checked = closed ? !lingering : lingering;
  const today = todayStr(ctx);
  const tagNames = todo.tagIds.map((id) => tags.find((t) => t.id === id)?.title).filter(Boolean) as string[];
  const checklistDone = todo.checklist.filter((c) => c.done).length;

  const lastPointer = useRef<string>('mouse');
  const onCheck = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    const ui = uiRef.current;
    if (closed) { reopenTodo(store, todo.id); ui.showToast('다시 열었습니다'); return; }
    ui.toggleComplete(todo.id);
  };

  return (
    <div ref={ref} className={`row${selected ? ' selected' : ''}${checked ? ' done' : ''}`} data-id={todo.id}
      draggable={!editing && !closed && finePointer()}
      onDragStart={(e) => { e.dataTransfer.setData(TODO_MIME, todo.id); e.dataTransfer.setData('text/plain', todo.title); e.dataTransfer.effectAllowed = 'move'; setDragTodo(todo.id); }}
      onDragEnd={() => setDragTodo(null)}
      style={style}
      onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
      onClick={(e) => {
        const ui = uiRef.current;
        if (ui.selecting) return extendSelection(ui, todo.id, false);
        if (e.shiftKey || e.metaKey || e.ctrlKey) return extendSelection(ui, todo.id, e.shiftKey);
        ui.select(todo.id);
        if (lastPointer.current === 'touch') ui.setOpenCard(todo.id); // tap opens the card, as on iPhone
      }} onDoubleClick={() => { const ui = uiRef.current; ui.select(todo.id); ui.setOpenCard(todo.id); }}>
      {selecting && <span className="sel-dot" aria-hidden><CheckIcon /></span>}
      {!selecting && <button role="checkbox" tabIndex={-1} aria-checked={checked} aria-label={`${todo.title || '새 할 일'} 완료로 표시`}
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
          const first = blocksOf(blocks, todo.id).filter((x) => localDate(x.start, ctx.zone) === today).sort((x, y) => epochMs(x.start) - epochMs(y.start))[0];
          const b = first && toZoned(first.start).withTimeZone(ctx.zone);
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
    // Dates and times typed into the title are read as quick entry reads them ("보고서 내일 14시~17시").
    if (!value.trim() && !todo.title) deleteTodo(store, todo.id);
    else saveTypedTitle(store, ui.showToast, todo, value, ctx);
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
