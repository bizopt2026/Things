import { useSyncExternalStore } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import type { State, Todo } from '@todo/core';
import type { Store } from '../store/store';
import { inArea, isMeetingTitle, loadSolbox, normalizeSolboxUrl, workAreaId, type SolboxSettings } from './solbox';

/**
 * 메모함: the work area's to-dos go to SolBox (`POST /api/thingz/memos`, Bearer 연결 열쇠), where they wait in the
 * person's memo inbox. SolBox sits on the company network and the Things server cannot reach it, so this browser
 * (the company PC) sends them while it is open. Only what changed since the last send goes out; a to-do that was
 * sent and is now deleted or moved out of the work area goes out as `removed`.
 */
const KEY = 'todo.solboxPush';
export const BATCH = 200; // SolBox takes at most 500 per request
/** A request stays under this many bytes (SolBox refuses 4 MB; a 100,000-character Korean transcript is about 300 KB). */
export const BATCH_BYTES = 1_000_000;
const DEBOUNCE_MS = 5_000;
const EVERY_MS = 2 * 60_000;
/** Finished to-dos older than this are not sent the first time (connecting does not flood the inbox with the logbook). */
export const RECENT_DONE_DAYS = 14;

export interface SolboxItem {
  id: string; title: string; notes: string; checklist: { title: string; done: boolean }[]; links: { url: string; title: string }[];
  area: string; project: string; status: Todo['status']; completedAt?: string;
}
export type Outgoing = SolboxItem | { id: string; removed: true };

interface Saved {
  /** Which SolBox and key `sent` belongs to (a new key or address starts over). */ target: string;
  /** What SolBox holds per to-do: the fingerprint of the last item it accepted. */ sent: Record<string, string>;
  lastRun: number | null; lastCount: number; error: string | null;
}
export interface PushState extends Saved { running: boolean }
const DEFAULTS: Saved = { target: '', sent: {}, lastRun: null, lastCount: 0, error: null };
const load = (): Saved => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; } };
let current: PushState = { ...load(), running: false };
const subs = new Set<() => void>();
function set(p: Partial<PushState>) {
  current = { ...current, ...p };
  const { running: _, ...saved } = current;
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
  subs.forEach((f) => f());
}
export const useSolboxPush = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current);

/** Sending is on when this device has a SolBox address and a 연결 열쇠. */
export const pushTarget = (s: SolboxSettings | null) => {
  const base = s?.key ? normalizeSolboxUrl(s.url) : null;
  return base && s?.key ? { base, key: s.key, target: `${base}|${s.key.slice(-12)}` } : null;
};

/** The to-do as SolBox stores it. */
export function solboxItem(t: Todo, s: State): SolboxItem {
  const project = t.location.kind === 'project' ? s.projects.find((p) => p.id === (t.location as { projectId: string }).projectId) : undefined;
  const areaId = t.location.kind === 'area' ? t.location.areaId : project?.areaId;
  return {
    id: t.id, title: t.title, notes: t.notes,
    checklist: t.checklist.map((c) => ({ title: c.title, done: c.done })),
    links: t.links.map((l) => ({ url: l.url, title: l.title })),
    area: s.areas.find((a) => a.id === areaId)?.title ?? '', project: project?.title ?? '',
    status: t.status, ...(t.completedAt ? { completedAt: t.completedAt } : {}),
  };
}

/**
 * What this device remembers of an item SolBox accepted: its length and two 32-bit hashes, not the item itself
 * (a meeting transcript is up to 100,000 characters, and localStorage holds about 5 million in all).
 */
export function fingerprint(item: SolboxItem): string {
  const text = JSON.stringify(item);
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; }
  return `${text.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** Splits what goes out into requests of at most BATCH items and about BATCH_BYTES; an item larger than that goes alone. */
export function batches(items: Outgoing[]): Outgoing[][] {
  const enc = new TextEncoder();
  const out: Outgoing[][] = []; let cur: Outgoing[] = []; let size = 0;
  for (const it of items) {
    const n = enc.encode(JSON.stringify(it)).length + 1;
    if (cur.length && (cur.length >= BATCH || size + n > BATCH_BYTES)) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** What to send now: work to-dos that are new or changed since `sent`, and sent ones that left the work area. */
export function outgoing(s: State, settings: SolboxSettings, sent: Record<string, string>, now: Temporal.Instant): { items: Outgoing[]; prints: Record<string, string | null> } {
  const areaId = workAreaId(s, settings);
  const cutoff = now.subtract({ hours: RECENT_DONE_DAYS * 24 }).epochMilliseconds;
  const items: Outgoing[] = []; const prints: Record<string, string | null> = {}; const keep = new Set<string>();
  if (areaId) for (const t of s.todos) {
    if (t.trashedAt || !inArea(t, s, areaId)) continue;
    const old = t.status !== 'open' && (!t.completedAt || Temporal.ZonedDateTime.from(t.completedAt).epochMilliseconds < cutoff);
    // Never sent: leave the logbook out. A meeting transcript is born finished, so it goes however long this PC was off.
    if (old && !(t.id in sent) && !isMeetingTitle(t.title)) continue;
    keep.add(t.id);
    const item = solboxItem(t, s); const fp = fingerprint(item);
    if (sent[t.id] !== fp) { items.push(item); prints[t.id] = fp; }
  }
  for (const id of Object.keys(sent)) if (!keep.has(id)) { items.push({ id, removed: true }); prints[id] = null; }
  return { items, prints };
}

let store: Store | null = null;
let queued: Promise<void> | null = null;
let again = false;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** fetch's own failure, in words a person can act on. */
const unreachable = (base: string) => `솔박스(${base.replace(/^https?:\/\//, '')})에 닿지 못했습니다. 회사 망인지, 주소와 인증서가 맞는지 확인하세요.`;

async function post(base: string, key: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
      headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch { throw new Error(unreachable(base)); }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `솔박스가 받지 않았습니다 (${res.status})`);
  return data;
}

/** 연결 확인: whose memo inbox the key opens. */
export async function pingSolbox(settings: SolboxSettings): Promise<string> {
  const t = pushTarget(settings);
  if (!t) throw new Error('솔박스 주소와 연결 열쇠를 넣어 주세요.');
  const r = await post(t.base, t.key, '/api/thingz/ping');
  return typeof r.name === 'string' ? r.name : '';
}

async function pushOnce(): Promise<void> {
  const settings = loadSolbox(); const t = pushTarget(settings);
  if (!store || !settings || !t) return;
  if (current.target !== t.target) set({ target: t.target, sent: {}, error: null, lastCount: 0 });
  const { items, prints } = outgoing(store.replica.state, settings, current.sent, Temporal.Now.instant());
  set({ running: true });
  let count = 0;
  try {
    for (const batch of batches(items)) {
      await post(t.base, t.key, '/api/thingz/memos', { items: batch });
      const sent = { ...current.sent };
      for (const it of batch) { const fp = prints[it.id]; if (fp == null) delete sent[it.id]; else sent[it.id] = fp; }
      count += batch.length;
      set({ sent });
    }
    set({ lastRun: Date.now(), error: null, ...(count ? { lastCount: count } : {}) });
  } catch (e) { set({ error: message(e) }); }
  finally { set({ running: false }); }
}

/** Sends one round; a request during a run schedules exactly one more. */
export function pushSolbox(): Promise<void> {
  if (queued) { again = true; return queued; }
  queued = pushOnce().finally(() => { queued = null; if (again) { again = false; void pushSolbox(); } });
  return queued;
}

/** After a new key or address: forget what the old one received, then send everything again. */
export function restartSolboxPush(): Promise<void> {
  set({ target: '', sent: {}, error: null, lastRun: null, lastCount: 0 });
  return pushSolbox();
}

/** Sends shortly after each change, and every 2 minutes (to retry, and to catch changes synced from the phone). */
export function startSolboxPush(s: Store): () => void {
  store = s;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const on = () => !!pushTarget(loadSolbox());
  const unsub = s.subscribe(() => { if (!on()) return; clearTimeout(timer); timer = setTimeout(() => void pushSolbox(), DEBOUNCE_MS); });
  const every = setInterval(() => { if (on()) void pushSolbox(); }, EVERY_MS);
  if (on()) void pushSolbox();
  return () => { unsub(); clearTimeout(timer); clearInterval(every); store = null; };
}
