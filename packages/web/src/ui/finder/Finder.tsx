import { useMemo, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { isSomeday, isToday, type Ctx, type State, type Todo } from '@todo/core';
import { NAV } from '../nav';
import { BoxIcon, CheckIcon, InboxIcon, PieIcon, TagIcon } from '../icons';
import './finder.css';
import { useBackdropClose } from '../backdrop';

export interface FinderItem { key: string; label: string; hint?: string; icon?: ReactNode; run(): void }

/** A search box over a list of destinations: ↑↓ to move, Enter to go, Esc to close. */
export function Finder({ label, placeholder, initial = '', items, onClose }: { label: string; placeholder: string; initial?: string; items: (q: string) => FinderItem[]; onClose(): void }) {
  const [q, setQ] = useState(initial);
  const [at, setAt] = useState(0);
  const found = useMemo(() => items(q.trim().toLowerCase()).slice(0, 12), [items, q]);
  const backdrop = useBackdropClose(onClose);
  const go = (i: FinderItem | undefined) => { if (!i) return; onClose(); i.run(); };
  const listId = 'finder-list';
  return (
    <div className="qe-backdrop" {...backdrop}>
      <motion.div className="finder" role="dialog" aria-label={label} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.14 }}>
        <input autoFocus className="finder-input" role="combobox" aria-expanded aria-controls={listId} aria-label={label} placeholder={placeholder}
          aria-activedescendant={found[at] ? `finder-${found[at]!.key}` : undefined}
          value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((x) => Math.min(x + 1, found.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((x) => Math.max(x - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); go(found[at]); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
          }} />
        <ul id={listId} role="listbox" className="finder-list" aria-label="결과">
          {found.map((i, n) => (
            <li key={i.key} id={`finder-${i.key}`} role="option" aria-selected={n === at} className={n === at ? 'on' : ''}
              onMouseEnter={() => setAt(n)} onMouseDown={(e) => { e.preventDefault(); go(i); }}>
              <span className="finder-icon">{i.icon}</span><span className="finder-label">{i.label}</span>{i.hint && <span className="finder-hint">{i.hint}</span>}
            </li>
          ))}
          {!found.length && <li className="finder-empty">{q.trim() ? '찾는 항목이 없습니다' : '이름을 입력하세요'}</li>}
        </ul>
      </motion.div>
    </div>
  );
}

const match = (q: string, s: string) => !q || s.toLowerCase().includes(q);
const rank = (q: string, s: string) => (s.toLowerCase().startsWith(q) ? 0 : 1);

/** The list a to-do is shown in, for jumping to it. */
export function homePath(t: Todo, s: State, ctx: Ctx): string {
  if (t.trashedAt) return '/trash';
  if (t.status !== 'open') return '/logbook';
  if (isToday(t, s, ctx)) return '/today';
  if (isSomeday(t, s, ctx)) return '/someday';
  if (t.location.kind === 'project') return `/project/${t.location.projectId}`;
  if (t.location.kind === 'area') return `/area/${t.location.areaId}`;
  return t.when.kind === 'date' ? '/upcoming' : '/inbox';
}

export function travelItems(s: State, ctx: Ctx, go: (path: string, select?: string) => void) {
  return (q: string): FinderItem[] => {
    const lists: FinderItem[] = [
      ...NAV.map((n) => ({ key: n.key, label: n.label, icon: n.icon, run: () => go(n.path) })),
      ...s.areas.map((a) => ({ key: a.id, label: a.title, icon: <BoxIcon />, hint: 'Area', run: () => go(`/area/${a.id}`) })),
      ...s.projects.filter((p) => p.status === 'open').map((p) => ({ key: p.id, label: p.title, icon: <PieIcon value={0} />, hint: 'Project', run: () => go(`/project/${p.id}`) })),
      ...s.tags.map((t) => ({ key: t.id, label: t.title, icon: <TagIcon />, hint: '태그', run: () => go(`/tag/${t.id}`) })),
    ].filter((i) => match(q, i.label)).sort((a, b) => rank(q, a.label) - rank(q, b.label));
    const todos: FinderItem[] = !q ? [] : s.todos.filter((t) => t.title && match(q, t.title)).slice(0, 8)
      .map((t) => ({ key: t.id, label: t.title, icon: <CheckIcon />, hint: t.trashedAt ? '휴지통' : t.status === 'open' ? '할 일' : '완료', run: () => go(homePath(t, s, ctx), t.id) }));
    return [...lists, ...todos];
  };
}

export function moveItems(s: State, move: (loc: Todo['location'], label: string) => void) {
  return (q: string): FinderItem[] => [
    { key: 'inbox', label: 'Inbox', icon: <InboxIcon />, run: () => move({ kind: 'inbox' }, 'Inbox') },
    ...s.areas.map((a) => ({ key: a.id, label: a.title, icon: <BoxIcon />, hint: 'Area', run: () => move({ kind: 'area', areaId: a.id }, a.title) })),
    ...s.projects.filter((p) => p.status === 'open').map((p) => ({ key: p.id, label: p.title, icon: <PieIcon value={0} />, hint: 'Project', run: () => move({ kind: 'project', projectId: p.id }, p.title) })),
  ].filter((i) => match(q, i.label)).sort((a, b) => rank(q, a.label) - rank(q, b.label));
}
