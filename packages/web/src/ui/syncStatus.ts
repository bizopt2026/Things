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
/** Plain words for each sync state (status lines, the sidebar mark's label). */
export const SYNC_TEXT: Record<SyncStatus | 'local', string> = { idle: '동기화됨', syncing: '동기화 중…', offline: '오프라인: 연결되면 이어서 보냅니다', error: '동기화하지 못했습니다. 잠시 뒤 다시 시도합니다', local: '이 기기에만 저장됨' };
export function useSyncStatus(): SyncStatus | 'local' {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => client?.status ?? 'local');
}
