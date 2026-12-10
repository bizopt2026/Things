import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { completeTodo, localZone } from '../store/actions';
import { loadSolbox, solboxLink } from '../sync/solbox';
import { useStoreInstance } from '../store/useStore';

export const LINGER_MS = 1200;
/** A link shown beside the toast text, e.g. "솔박스에 기록" after finishing a work to-do. */
export interface ToastLink { label: string; href: string }
export type CardPanel = 'when' | 'deadline' | 'tags' | 'repeat' | null;
export interface UiState {
  selected: string | null; select(id: string | null): void;
  /** Extra rows in a Shift/Ctrl range selection (the focus row is `selected`). */
  multi: Set<string>; setMulti(ids: Set<string>): void;
  /** Touch multi-select mode (entered by swiping right on a row). */
  selecting: boolean; setSelecting(on: boolean): void;
  /** Rows the When sheet is open for (swipe left, or the selection bar). */
  whenSheet: string[] | null; setWhenSheet(ids: string[] | null): void;
  openCard: string | null; setOpenCard(id: string | null, panel?: CardPanel): void; cardPanel: CardPanel;
  editingTitle: string | null; setEditingTitle(id: string | null): void;
  lingering: Set<string>; toggleComplete(id: string): void;
  /** Tag chosen in each list's filter bar, by route path. Screen state only; never saved. */
  tagFilters: Record<string, string>; setTagFilter(path: string, id: string | null): void;
  toast: { text: string; key: number; undo: object | null; link?: ToastLink } | null; showToast(text: string, link?: ToastLink): void; hideToast(): void;
}
const Ctx = createContext<UiState | null>(null);
export const useUi = () => { const c = useContext(Ctx); if (!c) throw new Error('UiProvider missing'); return c; };
/**
 * The latest UI state without subscribing to it: list rows read it in event handlers and take what they show as props,
 * so a change (a card opening, the selection moving) re-renders only the rows it concerns.
 */
const RefCtx = createContext<{ readonly current: UiState } | null>(null);
export const useUiRef = () => { const c = useContext(RefCtx); if (!c) throw new Error('UiProvider missing'); return c; };

export function UiProvider({ children }: { children: ReactNode }) {
  const store = useStoreInstance();
  const [selected, setSelected] = useState<string | null>(null);
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [whenSheet, setWhenSheet] = useState<string[] | null>(null);
  const select = useCallback((id: string | null) => { setSelected(id); setMulti(new Set()); }, []);
  const [openCard, setOpenCardRaw] = useState<string | null>(null);
  const [cardPanel, setCardPanel] = useState<CardPanel>(null);
  const setOpenCard = useCallback((id: string | null, panel: CardPanel = null) => { setOpenCardRaw(id); setCardPanel(panel); }, []);
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const [tagFilters, setTagFilters] = useState<Record<string, string>>({});
  // A new filter can hide the selected rows: drop the selection so keys don't act on what isn't shown.
  const setTagFilter = useCallback((path: string, id: string | null) => {
    setTagFilters((m) => { if ((m[path] ?? null) === id) return m; const { [path]: _, ...rest } = m; return id ? { ...rest, [path]: id } : rest; });
    select(null);
  }, [select]);
  const [toast, setToast] = useState<UiState['toast']>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showToast = useCallback((text: string, link?: ToastLink) => {
    // Undo is offered only when this toast reports an action recorded a moment ago.
    const top = store.undoTop;
    setToast({ text, key: Date.now(), undo: top && Date.now() - store.undoPushedAt < 600 ? top : null, ...(link ? { link } : {}) });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), link ? 8000 : 4000);
  }, [store]);
  const hideToast = useCallback(() => setToast(null), []);

  /** Check → linger LINGER_MS (click again to cancel) → commit completion and offer undo. */
  const toggleComplete = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t); timers.current.delete(id);
      setLingering((s) => { const n = new Set(s); n.delete(id); return n; });
      return;
    }
    setLingering((s) => new Set(s).add(id));
    timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      setLingering((s) => { const n = new Set(s); n.delete(id); return n; });
      completeTodo(store, id);
      const s = store.replica.state; const done = s.todos.find((x) => x.id === id);
      const href = done && solboxLink(done, s, loadSolbox(), localZone());
      showToast('완료했습니다', href ? { label: '솔박스에 기록', href } : undefined);
    }, LINGER_MS));
  }, [store, showToast]);

  const value = useMemo(() => ({ selected, select, multi, setMulti, selecting, setSelecting, whenSheet, setWhenSheet, openCard, setOpenCard, cardPanel, editingTitle, setEditingTitle, lingering, toggleComplete, tagFilters, setTagFilter, toast, showToast, hideToast }),
    [selected, select, multi, selecting, whenSheet, openCard, setOpenCard, cardPanel, editingTitle, lingering, toggleComplete, tagFilters, setTagFilter, toast, showToast, hideToast]);
  const ref = useRef(value);
  ref.current = value;
  return <RefCtx.Provider value={ref}><Ctx.Provider value={value}>{children}</Ctx.Provider></RefCtx.Provider>;
}
