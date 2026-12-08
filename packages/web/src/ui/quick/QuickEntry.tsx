import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { DEFAULT_EVENT_ALERT_MINUTES } from '@todo/core';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { createEvent, createTodo } from '../../store/actions';
import { useRoute, navigate, type Route } from '../Router';
import { newTodoInit } from '../pages';
import { todayStr, useCtx } from '../time';
import { useUi } from '../uiState';
import { interpret, rangeKey, type Kind } from './interpret';
import { ParsedPreview } from './ParsedPreview';
import { getSyncClient } from '../syncStatus';
import { loadConn } from '../../sync/connection';
import { marksOutlookBusy, useOutlook } from '../../sync/outlook';
import { desktopWriterOn } from '../../sync/desktopOutlook';
import './quick.css';
import { useBackdropClose } from '../backdrop';

export interface QuickPrefill { title?: string; notes?: string; url?: string; when?: string; closeAfter?: boolean }
interface QuickCtx { prefill: QuickPrefill | null; openQuick(p?: QuickPrefill): void; closeQuick(): void }
const Ctx = createContext<QuickCtx | null>(null);
export const useQuick = () => { const c = useContext(Ctx); if (!c) throw new Error('QuickProvider missing'); return c; };

export function QuickProvider({ children }: { children: ReactNode }) {
  const [prefill, setPrefill] = useState<QuickPrefill | null>(null);
  const openQuick = useCallback((p: QuickPrefill = {}) => setPrefill(p), []);
  const closeQuick = useCallback(() => setPrefill(null), []);
  const value = useMemo(() => ({ prefill, openQuick, closeQuick }), [prefill, openQuick, closeQuick]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Where a new item from quick entry lands, given the list on screen. */
function target(route: Route) {
  const [a] = route.parts;
  return a === 'add' ? { parts: [] as string[] } : route;
}

/** Closes a quick-entry window only once the item is on disk (and, briefly, sent to the server). */
async function closeWhenSaved(store: ReturnType<typeof useStoreInstance>) {
  try { await store.flush(); } catch { return; } // keep the window open: the item is not saved yet
  const sync = getSyncClient();
  if (sync) await Promise.race([sync.syncNow(), new Promise((r) => setTimeout(r, 3000))]);
  window.close();
}

/** On iOS, /add opened in Safari (e.g. from a Shortcut) has its own storage, separate from the home-screen app. */
export function isDetachedBrowser(): boolean {
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return !standalone && !loadConn();
}

export function QuickEntry() {
  const { prefill, closeQuick } = useQuick();
  if (!prefill) return null;
  return <QuickDialog prefill={prefill} onClose={closeQuick} />;
}

function QuickDialog({ prefill, onClose }: { prefill: QuickPrefill; onClose(): void }) {
  const store = useStoreInstance();
  const { projects, areas } = useReplica().state;
  const route = useRoute();
  const ui = useUi();
  const ctx = useCtx();
  const initial = [prefill.title, prefill.when].filter(Boolean).join(' ');
  const [text, setText] = useState(initial);
  const [notes, setNotes] = useState(prefill.notes ?? '');
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<Kind | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const it = interpret(text, ignored, kind, ctx);
  const outlook = useOutlook();
  const busy = it.kind === 'event' && !!it.event
    && marksOutlookBusy(outlook, desktopWriterOn(), { id: 'new', title: '', notes: '', alertMinutes: null, outlookBusy: 'auto', ...it.event }, ctx.zone);
  const init = newTodoInit(target(route) as Route, todayStr(ctx));
  const loc = init.location;
  const place = loc?.kind === 'project' ? projects.find((p) => p.id === loc.projectId)?.title ?? '프로젝트'
    : loc?.kind === 'area' ? areas.find((x) => x.id === loc.areaId)?.title ?? '영역' : init.when?.kind === 'anytime' ? '언제든지' : '수신함';

  useEffect(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  const syncScroll = () => { if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft; };

  const finish = () => {
    onClose();
    if (route.parts[0] === 'add') {
      if (prefill.closeAfter) void closeWhenSaved(store);
      navigate('/inbox', true);
    }
  };
  const backdrop = useBackdropClose(() => finish());
  const save = () => {
    const title = it.title || text.trim();
    if (!title && !notes.trim()) return finish();
    if (it.kind === 'event' && it.event) {
      const { repeat: evRepeat, ...ev } = it.event;
      createEvent(store, { title: title || '새 일정', ...ev, ...(evRepeat ? { repeat: evRepeat } : {}), notes, alertMinutes: it.event.allDay ? null : DEFAULT_EVENT_ALERT_MINUTES, outlookBusy: 'auto' });
      ui.showToast(busy ? '일정을 추가했습니다 · Outlook에 바쁨으로 표시합니다' : '일정을 추가했습니다');
    } else {
      const when = it.when.kind !== 'none' ? it.when : init.when ?? { kind: 'none' as const };
      const id = createTodo(store, {
        title, notes, ...init, when, ...(it.deadline ? { deadline: it.deadline } : {}), ...(it.repeat ? { repeat: it.repeat } : {}),
        links: prefill.url ? [{ url: prefill.url, title: '' }] : [],
      }, { top: true });
      ui.select(id);
      ui.showToast(`${place}에 추가했습니다`);
    }
    finish();
  };

  // Raw text with recognized ranges (and ignored ones) as clickable marks.
  const marks = [...it.spans.map((r) => ({ ...r, ignored: false })),
    ...[...ignored].map((k) => { const [s, e, ...rest] = k.split(':'); return { start: +s!, end: +e!, ignored: true, ok: text.slice(+s!, +e!) === rest.join(':') }; }).filter((m) => m.ok)]
    .sort((a, b) => a.start - b.start);
  const segs: ReactNode[] = []; let at = 0;
  for (const m of marks) {
    if (m.start < at) continue;
    segs.push(text.slice(at, m.start));
    const word = text.slice(m.start, m.end);
    segs.push(
      <button key={m.start} className={`hl ${m.ignored ? 'ignored' : ''}`} aria-label={m.ignored ? `${word} 다시 해석` : `${word} 해석 무시`}
        title={m.ignored ? '다시 해석하기' : '해석하지 않고 제목에 남기기'}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setIgnored((s) => { const n = new Set(s); const k = rangeKey(text, m); if (m.ignored) n.delete(k); else n.add(k); return n; })}>{word}</button>);
    at = m.end;
  }
  segs.push(text.slice(at));

  return (
    <div className="qe-backdrop" {...backdrop}>
      <motion.div className="qe" role="dialog" aria-modal="true" aria-label="빠른 입력"
        initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } }}>
        <div className="qe-line">
          <input ref={input} className="qe-input" aria-label="빠른 입력" enterKeyHint="done" placeholder="새 할 일 — 예: 금요일 오후 3시까지 보고서, 내일 저녁 장보기"
            value={text} onScroll={syncScroll} onKeyUp={syncScroll}
            onChange={(e) => { setText(e.target.value); setKind(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } }} />
          <div ref={mirror} className="qe-mirror" aria-hidden={marks.length === 0}>{segs}</div>
        </div>
        <textarea className="qe-notes" aria-label="메모" placeholder="메모" rows={notes ? 2 : 1} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {prefill.url && <div className="qe-link">{prefill.url}</div>}
        <ParsedPreview it={it} ctx={ctx} place={place} busy={busy} onKind={setKind} />
        <div className="qe-actions">
          <button type="button" className="qe-btn" onMouseDown={(e) => e.preventDefault()} onClick={finish}>취소</button>
          <button type="button" className="qe-btn primary" onMouseDown={(e) => e.preventDefault()} onClick={save} disabled={!text.trim() && !notes.trim()}>추가</button>
        </div>
        {route.parts[0] === 'add' && isDetachedBrowser() && (
          <p className="qe-warn" role="note">이 브라우저에만 저장됩니다. 홈 화면 앱과 합치려면 설정에서 이 브라우저도 동기화에 연결하세요.</p>
        )}
      </motion.div>
    </div>
  );
}
