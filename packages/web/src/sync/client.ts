import type { Op } from '@todo/core';
import type { Store } from '../store/store';
import type { Conn } from './connection';

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';
export interface SyncClient {
  syncNow(): Promise<void>;
  start(): void;
  stop(): void;
  readonly status: SyncStatus;
  readonly lastSynced: number | null;
  onStatus(fn: (s: SyncStatus) => void): () => void;
}

export function createSyncClient(store: Store, conn: Conn, fetchImpl: typeof fetch = fetch, onUnauthorized?: () => void): SyncClient {
  let status: SyncStatus = 'idle';
  let lastSynced: number | null = null;
  let inflight: Promise<void> | null = null;
  let again = false;
  let backoff = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  const cleanups: (() => void)[] = [];
  const listeners = new Set<(s: SyncStatus) => void>();
  const setStatus = (s: SyncStatus) => { status = s; listeners.forEach((fn) => fn(s)); };

  async function once(): Promise<void> {
    for (let more = true; more;) {
      const ops: Op[] = store.pending.slice();
      const res = await fetchImpl(`${conn.server}/api/sync`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` },
        body: JSON.stringify({ since: store.seq, ops }),
      });
      if (res.status === 401) throw Object.assign(new Error('unauthorized'), { unauthorized: true });
      if (!res.ok) throw new Error(`sync ${res.status}`);
      const body = (await res.json()) as { seq: number; ops: Op[]; more?: boolean };
      store.acked(ops.length);
      store.receive(body.ops, body.seq);
      more = !!body.more;
    }
  }

  async function run(): Promise<void> {
    setStatus('syncing');
    try {
      do { again = false; await once(); } while (again);
      backoff = 0; lastSynced = Date.now();
      setStatus('idle');
    } catch (e) {
      if ((e as { unauthorized?: boolean }).unauthorized) { setStatus('error'); onUnauthorized?.(); return; }
      setStatus('offline');
      backoff = Math.min(backoff ? backoff * 2 : 2000, 60_000);
      clearTimeout(retryTimer);
      if (cleanups.length) retryTimer = setTimeout(() => void client.syncNow(), backoff);
    }
  }

  const client: SyncClient = {
    get status() { return status; },
    get lastSynced() { return lastSynced; },
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    syncNow() {
      if (status === 'error') return Promise.resolve();
      if (inflight) { again = true; return inflight; }
      inflight = run().finally(() => { inflight = null; });
      return inflight;
    },
    start() {
      const kick = () => void client.syncNow();
      const soon = () => { clearTimeout(debounce); debounce = setTimeout(kick, 300); };
      let lastPending = store.pending.length;
      cleanups.push(store.subscribe(() => { if (store.pending.length > lastPending) soon(); lastPending = store.pending.length; }));
      const onVisible = () => { if (document.visibilityState === 'visible') kick(); };
      window.addEventListener('online', kick);
      document.addEventListener('visibilitychange', onVisible);
      cleanups.push(() => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', onVisible); });
      const timer = setInterval(kick, 60_000);
      cleanups.push(() => clearInterval(timer));
      let ws: WebSocket | null = null;
      let wsRetry: ReturnType<typeof setTimeout> | undefined;
      const openWs = () => {
        ws = new WebSocket(`${conn.server.replace(/^http/, 'ws')}/api/ws?token=${encodeURIComponent(conn.token)}`);
        ws.onmessage = () => kick();
        ws.onclose = () => { if (cleanups.length) wsRetry = setTimeout(openWs, 5000); };
      };
      openWs();
      cleanups.push(() => { clearTimeout(wsRetry); const w = ws; ws = null; w?.close(); });
      kick();
    },
    stop() {
      const fns = cleanups.splice(0);
      fns.forEach((fn) => fn());
      clearTimeout(retryTimer); clearTimeout(debounce);
    },
  };
  return client;
}
