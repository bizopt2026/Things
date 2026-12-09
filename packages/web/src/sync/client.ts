import type { Op, Replica } from '@todo/core';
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

  const headers = () => ({ 'content-type': 'application/json', authorization: `Bearer ${conn.token}` });
  const check = (res: Response) => {
    if (res.status === 401) throw Object.assign(new Error('unauthorized'), { unauthorized: true });
    if (!res.ok) throw new Error(`sync ${res.status}`);
  };

  /** `resets` counts how often this run already reloaded the server state (a second reset in one run is an error). */
  async function once(resets: { n: number }): Promise<void> {
    for (let more = true; more;) {
      const ops: Op[] = store.pending.slice();
      const res = await fetchImpl(`${conn.server}/api/sync`, {
        method: 'POST', headers: headers(),
        // `epoch` is always sent (null when unknown): the server gives a reset only to apps that send it.
        body: JSON.stringify({ since: store.seq, ops, epoch: store.epoch ?? null }),
      });
      check(res);
      const body = (await res.json()) as { reset: true } | { seq: number; ops: Op[]; more?: boolean; epoch?: string };
      if ('reset' in body) {
        // The server's log no longer reaches this device (compacted or restored). Nothing in this request was stored:
        // take the server's state, keep the unsent ops on top, and send them on the next round.
        if (resets.n++ >= 1) throw new Error('sync reset again');
        const st = await fetchImpl(`${conn.server}/api/state`, { headers: headers() });
        check(st);
        const state = (await st.json()) as { seq: number; replica: Replica; epoch?: string };
        store.rebase(state.replica, state.seq, state.epoch);
        more = true;
        continue;
      }
      store.acked(ops);
      store.receive(body.ops, body.seq);
      store.setEpoch(body.epoch);
      more = !!body.more;
    }
  }

  async function run(): Promise<void> {
    setStatus('syncing');
    try {
      const resets = { n: 0 };
      do { again = false; await once(resets); } while (again);
      store.pruneTombstones();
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
