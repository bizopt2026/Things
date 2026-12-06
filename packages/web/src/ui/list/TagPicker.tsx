import { useState } from 'react';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { createTag } from '../../store/actions';
import { Popover } from '../pickers/Popover';

export function TagPicker({ value, onChange, onClose }: { value: string[]; onChange(ids: string[]): void; onClose(): void }) {
  const store = useStoreInstance();
  const tags = useReplica().state.tags;
  const [q, setQ] = useState('');
  const shown = tags.filter((t) => t.title.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = tags.find((t) => t.title === q.trim());
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <Popover label="태그" onClose={onClose}>
      <input autoFocus className="popover-input" placeholder="태그 검색 또는 새로 만들기" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || !q.trim()) return;
          e.preventDefault();
          if (exact) toggle(exact.id); else onChange([...value, createTag(store, q.trim())]);
          setQ('');
        }} />
      <div className="popover-list">
        {shown.map((t) => (
          <button key={t.id} className="popover-item" role="menuitemcheckbox" aria-checked={value.includes(t.id)} onClick={() => toggle(t.id)}>
            <span style={{ width: 14 }}>{value.includes(t.id) ? '✓' : ''}</span>{t.title}
          </button>
        ))}
        {q.trim() && !exact && <button className="popover-item" onClick={() => { onChange([...value, createTag(store, q.trim())]); setQ(''); }}>“{q.trim()}” 태그 만들기</button>}
      </div>
    </Popover>
  );
}
