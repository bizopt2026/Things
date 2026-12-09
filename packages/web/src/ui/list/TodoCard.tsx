import { useEffect, useRef, useState } from 'react';
import { desktopInvoke } from '../../sync/desktopOutlook';
import { motion } from 'motion/react';
import type { Todo } from '@todo/core';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { deleteTodo, setDeadline, setWhen, updateTodo } from '../../store/actions';
import { useUi, type CardPanel } from '../uiState';
import { deadlineLabel, todayStr, useCtx } from '../time';
import { Notes } from './Notes';
import { Checklist } from './Checklist';
import { TagPicker } from './TagPicker';
import { WhenPicker, whenText } from '../pickers/WhenPicker';
import { DeadlinePicker } from '../pickers/DeadlinePicker';
import { RepeatPicker, repeatText } from '../pickers/RepeatPicker';
import { CalendarIcon, CheckIcon, ChecklistIcon, ClockIcon, FlagIcon, LinkIcon, MoonIcon, RepeatIcon, StarIcon, TagIcon, BoxIcon, NoteIcon } from '../icons';
import { useCalendar } from '../today/EventEditor';
import { saveTypedTitle } from './saveTitle';
import { loadSolbox, solboxLink } from '../../sync/solbox';
import './card.css';

type Panel = CardPanel;

export function TodoCard({ todo }: { todo: Todo }) {
  const store = useStoreInstance();
  const replicaState = useReplica().state; const { tags } = replicaState;
  const ui = useUi();
  const ctx = useCtx(); const today = todayStr(ctx); const cal = useCalendar();
  const [panel, setPanel] = useState<Panel>(ui.cardPanel);
  const [title, setTitle] = useState(todo.title);
  const [checklistKick, setChecklistKick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const checked = todo.status !== 'open' ? !ui.lingering.has(todo.id) : ui.lingering.has(todo.id);

  // Blur and close can both save one edit: read its date words once, then show the title as saved.
  const savedRaw = useRef(todo.title);
  const saveTitle = () => {
    if (title.trim() === savedRaw.current) return;
    savedRaw.current = title.trim();
    const cur = store.replica.state.todos.find((x) => x.id === todo.id) ?? todo;
    const saved = saveTypedTitle(store, ui.showToast, cur, title, ctx);
    if (saved !== title.trim()) { savedRaw.current = saved; setTitle(saved); }
  };
  const notesFlush = useRef<(() => void) | null>(null);
  const close = () => {
    notesFlush.current?.();
    const cur = store.replica.state.todos.find((x) => x.id === todo.id) ?? todo;
    // An untouched new to-do (no title, notes or checklist) disappears instead of lingering as a blank row.
    if (!title.trim() && !cur.notes.trim() && !cur.checklist.length && !cur.title) deleteTodo(store, todo.id); else saveTitle();
    ui.setOpenCard(null);
  };
  useEffect(() => { if (!todo.title) titleRef.current?.focus(); ref.current?.scrollIntoView?.({ block: 'nearest' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(t) && !t.closest('.popover')) close();
    };
    document.addEventListener('pointerdown', on);
    return () => document.removeEventListener('pointerdown', on);
  });

  const when = whenText(todo.when, today, ctx);
  const dl = todo.deadline ? deadlineLabel(todo.deadline, ctx) : null;
  const tagNames = todo.tagIds.map((id) => tags.find((t) => t.id === id)).filter(Boolean);
  const togglePanel = (p: Panel) => setPanel((x) => (x === p ? null : p));
  const solbox = solboxLink(todo, replicaState, loadSolbox(), ctx.zone);

  return (
    <motion.div ref={ref} className="card" role="group" aria-label="할 일 편집" initial={{ opacity: 0.6, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.16 }}
      onKeyDown={(e) => { if (e.key === 'Escape' && !panel) { e.stopPropagation(); close(); } }}>
      <div className="card-head">
        <button role="checkbox" aria-checked={checked} aria-label={`${todo.title || '새 할 일'} 완료로 표시`} className="check" onClick={() => ui.toggleComplete(todo.id)}><CheckIcon /></button>
        <input ref={titleRef} className="card-title" value={title} placeholder="새 할 일" aria-label="할 일 제목"
          onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); close(); } }} />
      </div>
      <div className="card-body">
        <Notes flushRef={notesFlush} value={todo.notes} onChange={(notes) => updateTodo(store, todo.id, { notes }, '메모 변경')} />
        {todo.links.map((l) => l.url.startsWith('outlook-mail:')
          // The Windows shell intercepts in-page navigation to outlook-mail: links, so no target=_blank; elsewhere it can't open.
          ? (desktopInvoke()
            ? <a key={l.url} className="card-link" href={l.url}><LinkIcon />{l.title || l.url}</a>
            : <span key={l.url} className="card-link" title="Windows 앱에서만 열립니다"><LinkIcon />{l.title || l.url}</span>)
          : <a key={l.url} className="card-link" href={l.url} target="_blank" rel="noopener noreferrer"><LinkIcon />{l.title || l.url}</a>)}
        {(todo.checklist.length > 0 || checklistKick > 0) &&
          <Checklist items={todo.checklist} focusNew={checklistKick} onChange={(checklist) => updateTodo(store, todo.id, { checklist }, '체크리스트 변경')} />}
        {solbox && <a className="card-solbox" href={solbox} target="_blank" rel="noopener noreferrer"><NoteIcon />솔박스에 기록</a>}
      </div>
      <div className="card-foot">
        <div className="chips">
          {when && <button className="chip" onClick={() => togglePanel('when')}>
            {todo.when.kind === 'someday' ? <BoxIcon style={{ color: 'var(--someday)' }} /> : when === '오늘 저녁' ? <MoonIcon style={{ color: 'var(--evening)' }} /> : when === '오늘' ? <StarIcon style={{ color: 'var(--star)' }} /> : <CalendarIcon />}{when}</button>}
          {dl && <button className={`chip deadline ${dl.state}`} onClick={() => togglePanel('deadline')}><FlagIcon />마감 {dl.text}</button>}
          {todo.repeat && <button className="chip" onClick={() => togglePanel('repeat')}><RepeatIcon />{repeatText(todo.repeat)}</button>}
          {tagNames.map((t) => <button key={t!.id} className="chip" onClick={() => togglePanel('tags')}><TagIcon />{t!.title}</button>)}
        </div>
        <div className="tools" role="toolbar" aria-label="속성">
          <button aria-label="태그" title="태그" onClick={() => togglePanel('tags')}><TagIcon /><span className="tool-label" aria-hidden>태그</span></button>
          <button aria-label="체크리스트" title="체크리스트" onClick={() => setChecklistKick((n) => n + 1)}><ChecklistIcon /><span className="tool-label" aria-hidden>체크</span></button>
          <button aria-label="언제" title="언제 (S)" onClick={() => togglePanel('when')}><CalendarIcon /><span className="tool-label" aria-hidden>언제</span></button>
          <button aria-label="마감" title="마감 (D)" onClick={() => togglePanel('deadline')}><FlagIcon /><span className="tool-label" aria-hidden>마감</span></button>
          <button aria-label="반복" title="반복" onClick={() => togglePanel('repeat')}><RepeatIcon /><span className="tool-label" aria-hidden>반복</span></button>
          <button aria-label="시간 잡기" title="시간 잡기 (B)" onClick={() => cal.openTimeSheet(todo.id)}><ClockIcon /><span className="tool-label" aria-hidden>시간</span></button>
        </div>
      </div>
      <div className="card-pop">
        {panel === 'when' && <WhenPicker value={todo.when} onChange={(w) => setWhen(store, todo.id, w)} onClose={() => setPanel(null)} onTimeBlock={() => cal.openTimeSheet(todo.id)} />}
        {panel === 'deadline' && <DeadlinePicker value={todo.deadline} onChange={(d) => setDeadline(store, todo.id, d)} onClose={() => setPanel(null)} />}
        {panel === 'tags' && <TagPicker value={todo.tagIds} onChange={(tagIds) => updateTodo(store, todo.id, { tagIds }, '태그 변경')} onClose={() => setPanel(null)} />}
        {panel === 'repeat' && <RepeatPicker value={todo.repeat} anchor={todo.when.kind === 'date' ? todo.when.date : today}
          onChange={(repeat) => updateTodo(store, todo.id, { repeat, ...(repeat && todo.when.kind !== 'date' ? { when: { kind: 'date', date: today, evening: false } } : {}) }, '반복 변경')}
          onClose={() => setPanel(null)} />}
      </div>
    </motion.div>
  );
}
