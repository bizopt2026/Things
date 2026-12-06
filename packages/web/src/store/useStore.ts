import { createContext, useContext, useSyncExternalStore } from 'react';
import { liveState } from '@todo/core';
import type { Store } from './store';

export const StoreContext = createContext<Store | null>(null);
export function useStoreInstance(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('StoreContext missing');
  return s;
}
type Replica = Store['replica'];
const live = new WeakMap<Replica, Replica>();
/** The replica as screens show it: deleted areas, projects, headings and tags left out. */
function shown(r: Replica): Replica {
  let v = live.get(r);
  if (!v) { const state = liveState(r.state); v = state === r.state ? r : { ...r, state }; live.set(r, v); }
  return v;
}
/** Re-renders when the replica changes. */
export function useReplica() {
  const s = useStoreInstance();
  return useSyncExternalStore((fn) => s.subscribe(fn), () => shown(s.replica));
}
