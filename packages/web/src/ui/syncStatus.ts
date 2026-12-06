import { useSyncExternalStore } from 'react';
import type { SyncClient, SyncStatus } from '../sync/client';

let client: SyncClient | null = null;
const subs = new Set<() => void>();
let unsub: (() => void) | null = null;
export function setSyncClient(c: SyncClient | null) {
  unsub?.(); client = c;
  unsub = c ? c.onStatus(() => subs.forEach((f) => f())) : null;
  subs.forEach((f) => f());
}
export const getSyncClient = () => client;
export function useSyncStatus(): SyncStatus | 'local' {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => client?.status ?? 'local');
}
