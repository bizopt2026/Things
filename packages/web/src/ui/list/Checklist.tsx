import { useEffect, useRef } from 'react';
import { generateKeyBetween } from 'fractional-indexing';
import type { ChecklistItem } from '@todo/core';
import { CheckIcon } from '../icons';

export function Checklist({ items, onChange, focusNew }: { items: ChecklistItem[]; onChange(items: ChecklistItem[]): void; focusNew?: number }) {
  const sorted = [...items].sort((a, b) => (a.order < b.order ? -1 : 1));
  const refs = useRef(new Map<string, HTMLInputElement>());
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => { if (pendingFocus.current) { refs.current.get(pendingFocus.current)?.focus(); pendingFocus.current = null; } });
  const add = (after?: string) => {
    const i = after ? sorted.findIndex((x) => x.id === after) : sorted.length - 1;
    const item = { id: crypto.randomUUID(), title: '', done: false, order: generateKeyBetween(sorted[i]?.order ?? null, sorted[i + 1]?.order ?? null) };
    pendingFocus.current = item.id;
    onChange([...items, item]);
  };
  useEffect(() => { if (focusNew) add(); }, [focusNew]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (id: string, patch: Partial<ChecklistItem>) => onChange(items.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <ul className="checklist" aria-label="체크리스트">
      {sorted.map((c, i) => (
        <li key={c.id} className={c.done ? 'done' : ''}>
          <button role="checkbox" aria-checked={c.done} aria-label={c.title || '항목'} className="check small" onClick={() => set(c.id, { done: !c.done })}><CheckIcon /></button>
          <input ref={(el) => { if (el) refs.current.set(c.id, el); else refs.current.delete(c.id); }} value={c.title} placeholder="항목" aria-label="체크리스트 항목"
            onChange={(e) => set(c.id, { title: e.target.value })}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') { e.preventDefault(); if (c.title.trim()) add(c.id); }
              if (e.key === 'Backspace' && !c.title) { e.preventDefault(); pendingFocus.current = sorted[i - 1]?.id ?? null; onChange(items.filter((x) => x.id !== c.id)); }
            }}
            onBlur={() => { if (!c.title.trim()) onChange(items.filter((x) => x.id !== c.id)); }} />
        </li>
      ))}
    </ul>
  );
}
