import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });
export function renderMarkdown(src: string): string {
  const html = DOMPurify.sanitize(marked.parse(src, { async: false }) as string);
  return html.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
}

/** Rendered Markdown that turns into a plain textarea while editing. */
export function Notes({ value, onChange, flushRef }: { value: string; onChange(v: string): void; flushRef?: MutableRefObject<(() => void) | null> }) {
  const [editing, setEditing] = useState(!value);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Commit an unsaved draft however the editor goes away (blur, Escape, outside click, navigation).
  const latest = useRef({ draft, value, onChange, editing });
  latest.current = { draft, value, onChange, editing };
  const saved = useRef(value);
  const flush = () => { const l = latest.current; if (l.editing && l.draft !== l.value && l.draft !== saved.current) { saved.current = l.draft; l.onChange(l.draft); } };
  if (flushRef) flushRef.current = flush;
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const html = useMemo(() => renderMarkdown(value), [value]);
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }, [draft, editing]);
  if (!editing) {
    return <div className="notes-view" role="textbox" aria-label="메모" tabIndex={0} dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; setDraft(value); setEditing(true); setTimeout(() => ref.current?.focus()); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setDraft(value); setEditing(true); setTimeout(() => ref.current?.focus()); } }} />;
  }
  return (
    <textarea ref={ref} className="notes-edit" aria-label="메모" placeholder="메모" value={draft} rows={1}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { flush(); if (draft.trim()) setEditing(false); }} />
  );
}
