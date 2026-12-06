import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Store } from './store';

export const StoreContext = createContext<Store | null>(null);
export function useStoreInstance(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('StoreContext missing');
  return s;
}
/** Re-renders when the replica changes. */
export function useReplica() {
  const s = useStoreInstance();
  return useSyncExternalStore((fn) => s.subscribe(fn), () => s.replica);
}
