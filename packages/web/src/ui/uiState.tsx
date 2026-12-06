import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { completeTodo } from '../store/actions';
import { useStoreInstance } from '../store/useStore';

export const LINGER_MS = 1200;
interface UiState {
  selected: string | null; select(id: string | null): void;
  openCard: string | null; setOpenCard(id: string | null): void;
  editingTitle: string | null; setEditingTitle(id: string | null): void;
  lingering: Set<string>; toggleComplete(id: string): void;
  toast: { text: string; key: number } | null; showToast(text: string): void; hideToast(): void;
}
const Ctx = createContext<UiState | null>(null);
export const useUi = () => { const c = useContext(Ctx); if (!c) throw new Error('UiProvider missing'); return c; };

export function UiProvider({ children }: { children: ReactNode }) {
  const store = useStoreInstance();
  const [selected, select] = useState<string | null>(null);
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<UiState['toast']>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showToast = useCallback((text: string) => {
    setToast({ text, key: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);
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
      showToast('완료했습니다');
    }, LINGER_MS));
  }, [store, showToast]);

  const value = useMemo(() => ({ selected, select, openCard, setOpenCard, editingTitle, setEditingTitle, lingering, toggleComplete, toast, showToast, hideToast }),
    [selected, openCard, editingTitle, lingering, toggleComplete, toast, showToast, hideToast]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
