import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });
export function renderMarkdown(src: string): string {
  const html = DOMPurify.sanitize(marked.parse(src, { async: false }) as string);
  return html.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
}

/** Rendered Markdown that turns into a plain textarea while editing. */
export function Notes({ value, onChange }: { value: string; onChange(v: string): void }) {
  const [editing, setEditing] = useState(!value);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const html = useMemo(() => renderMarkdown(value), [value]);
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }, [draft, editing]);
  if (!editing) {
    return <div className="notes-view" role="textbox" aria-label="메모" tabIndex={0} dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; setEditing(true); setTimeout(() => ref.current?.focus()); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(true); setTimeout(() => ref.current?.focus()); } }} />;
  }
  return (
    <textarea ref={ref} className="notes-edit" aria-label="메모" placeholder="메모" value={draft} rows={1}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== value) onChange(draft); if (draft.trim()) setEditing(false); }} />
  );
}
