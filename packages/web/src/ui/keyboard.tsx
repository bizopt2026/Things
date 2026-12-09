import { withRo } from './korean';
import { useEffect, useMemo, useState } from 'react';
import { moveTodo, setWhen, toggleTag, trashTodo } from '../store/actions';
import { useReplica, useStoreInstance } from '../store/useStore';
import { tagForShortcut } from '@todo/core';
import { navigate, type Route } from './Router';
import { SIDEBAR_NAV } from './nav';
import { Shortcuts } from './Shortcuts';
import { todayStr, useCtx } from './time';
import { useUi } from './uiState';
import { useQuick } from './quick/QuickEntry';
import { useCalendar } from './today/EventEditor';
import { Finder, moveItems, travelItems } from './finder/Finder';

export const isTyping = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); };
const rowIds = () => [...document.querySelectorAll<HTMLElement>('main li[data-todo-id]')].map((el) => el.dataset.todoId!);
/** To-dos on screen (list rows and today's time blocks): keys act only on these, never on a selection a filter hid. */
const shownIds = () => new Set([...document.querySelectorAll<HTMLElement>('main li[data-todo-id], main [data-block-todo]')].map((el) => el.dataset.todoId ?? el.dataset.blockTodo!));
const reveal = (id: string) => document.querySelector(`main li[data-todo-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });

/** The app-wide keyboard table (see plan Task 7). Returns the Type Travel / Move overlay to render. */
export function useKeyboard(route: Route, createHere: () => string) {
  const store = useStoreInstance(); const ui = useUi(); const quick = useQuick(); const cal = useCalendar();
  const s = useReplica().state; const ctx = useCtx();
  const [help, setHelp] = useState(false);
  const [finder, setFinder] = useState<{ kind: 'travel'; initial: string } | { kind: 'move'; ids: string[] } | null>(null);

  useEffect(() => {
    const on = (e: Event) => setFinder({ kind: 'move', ids: (e as CustomEvent<string[]>).detail });
    window.addEventListener('todo:move', on);
    return () => window.removeEventListener('todo:move', on);
  }, []);
  useEffect(() => {
    const on = () => setHelp(true);
    window.addEventListener('todo:shortcuts', on);
    return () => window.removeEventListener('todo:shortcuts', on);
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      // Letters by physical key, so T/E/S/D/B also work while the keyboard is in Korean (ㅅ, ㄷ, ㄴ, ㅇ, ㅠ).
      const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : k.toLowerCase();
      if (e.code === 'KeyN' && e.altKey && !ctrl) { e.preventDefault(); quick.openQuick(); return; }
      if (e.code === 'KeyK' && ctrl) { e.preventDefault(); setFinder({ kind: 'travel', initial: '' }); return; }
      if (e.defaultPrevented || (!(ctrl || e.altKey) && (e.target as HTMLElement).closest?.('.timeline')) || isTyping(e) || quick.prefill || finder || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const shown = shownIds();
      const sel = (ui.selected ? [ui.selected, ...[...ui.multi].filter((x) => x !== ui.selected)] : []).filter((id) => shown.has(id));
      const ids = rowIds();

      if (e.altKey && !ctrl && /^Digit[1-7]$/.test(e.code)) { e.preventDefault(); navigate(SIDEBAR_NAV[Number(e.code.slice(5)) - 1]!.path); return; }
      if (ctrl && lower === 'z') { e.preventDefault(); const l = e.shiftKey ? store.redo() : store.undo(); if (l) ui.showToast(`${e.shiftKey ? '다시 실행' : '되돌렸습니다'}: ${l}`); return; }
      if (ctrl && (k === 'Enter' || k === '.')) { if (sel.length) { e.preventDefault(); sel.forEach((id) => ui.toggleComplete(id)); } return; }
      if (ctrl && e.shiftKey && lower === 'm') { if (sel.length) { e.preventDefault(); setFinder({ kind: 'move', ids: sel }); } return; }
      if (ctrl || e.altKey) return;
      if (k === '?') { e.preventDefault(); setHelp(true); return; }

      if (k === 'ArrowDown' || k === 'ArrowUp') {
        if (!ids.length || ui.openCard) return;
        e.preventDefault();
        const cur = ui.selected ? ids.indexOf(ui.selected) : -1;
        const next = cur < 0 ? (k === 'ArrowDown' ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, cur + (k === 'ArrowDown' ? 1 : -1)));
        const id = ids[next]!;
        if (e.shiftKey && ui.selected) { const m = new Set(ui.multi); m.add(ui.selected); if (m.has(id)) m.delete(ui.selected); m.delete(id); ui.select(id); ui.setMulti(m); }
        else ui.select(id);
        reveal(id);
        return;
      }
      if (k === ' ') { e.preventDefault(); createHere(); return; }
      // Esc closes an open card and keeps the row selected, so ↑↓ go on from there; a second Esc clears the selection.
      if (k === 'Escape') { if (ui.openCard) ui.setOpenCard(null); else ui.select(null); return; }
      if (k === 'Enter' && ui.selected && sel.includes(ui.selected) && !ui.openCard) {
        e.preventDefault(); ui.setOpenCard(ui.selected);
        // Opened from the keyboard: the caret goes to the end of the title, ready to type.
        setTimeout(() => { const t = document.querySelector<HTMLInputElement>('.card .card-title'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 0);
        return;
      }
      if ((k === 'Delete' || k === 'Backspace') && sel.length) {
        e.preventDefault();
        trashTodo(store, sel);
        ui.select(null);
        ui.showToast(sel.length > 1 ? `${sel.length}개를 휴지통으로 옮겼습니다` : '휴지통으로 옮겼습니다');
        return;
      }
      if (sel.length && e.shiftKey && /^(Key[A-Z]|Digit[0-9])$/.test(e.code)) {
        const tag = tagForShortcut(s, e.code.slice(e.code.startsWith('Key') ? 3 : 5).toLowerCase());
        if (tag) { e.preventDefault(); const added = toggleTag(store, sel, tag.id); if (added !== null) ui.showToast(`‘${tag.title}’ 태그를 ${added ? '붙였습니다' : '뗐습니다'}`); }
        return;
      }
      if (sel.length && !e.shiftKey) {
        const today = todayStr(ctx);
        if (lower === 't' || lower === 'e') {
          e.preventDefault();
          sel.forEach((id) => setWhen(store, id, { kind: 'date', date: today, evening: lower === 'e' }));
          ui.showToast(lower === 't' ? '오늘로 옮겼습니다' : '오늘 저녁으로 옮겼습니다');
          return;
        }
        if (lower === 's') { e.preventDefault(); ui.setOpenCard(sel[0]!, 'when'); return; }
        if (lower === 'd') { e.preventDefault(); ui.setOpenCard(sel[0]!, 'deadline'); return; }
        if (lower === 'b') { e.preventDefault(); cal.openTimeSheet(sel[0]!); return; }
      }
      // Type Travel: start typing anywhere with nothing selected.
      if (!sel.length && ((k.length === 1 && /\S/.test(k)) || k === 'Process')) { e.preventDefault(); setFinder({ kind: 'travel', initial: k === 'Process' ? '' : k }); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [createHere, ui, store, quick, cal, ctx, finder, s]);

  const go = (path: string, select?: string) => { navigate(path); if (select) { ui.select(select); setTimeout(() => reveal(select), 50); } };
  const travel = useMemo(() => travelItems(s, ctx, go), [s, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
  const move = useMemo(() => finder?.kind === 'move' ? moveItems(s, (loc, label) => {
    finder.ids.forEach((id) => moveTodo(store, id, loc));
    ui.select(null); ui.setSelecting(false);
    ui.showToast(`${withRo(label)} 옮겼습니다`);
  }) : null, [s, finder, store, ui]);

  if (help) return <Shortcuts onClose={() => setHelp(false)} />;
  if (!finder) return null;
  return finder.kind === 'travel'
    ? <Finder label="찾아 가기" placeholder="리스트, 프로젝트, 태그, 할 일 찾기" initial={finder.initial} items={travel} onClose={() => setFinder(null)} />
    : <Finder label="이동" placeholder="어디로 옮길까요?" items={move!} onClose={() => setFinder(null)} />;
}
