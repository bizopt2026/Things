import { useSyncExternalStore } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { toZoned, wantedBusy, type State } from '@todo/core';
import type { Store } from '../store/store';
import { localZone } from '../store/actions';
import { loadConn, type Conn } from './connection';
import { refreshOutlook, type OutlookSettings, type OutlookStatus } from './outlook';

/**
 * In the Windows app, busy time can be written straight into desktop (classic) Outlook on this PC: the app computes
 * the same placeholders the server would write through Graph and hands them to the shell, which drives Outlook.
 * Used when the server cannot write (ICS or read-only connection). Switched on per PC.
 */
export const AHEAD_DAYS = 60;
const KEY = 'todo.outlookDesktop';
const EVERY_MS = 2 * 60_000;
/** The company-event window the server imports (same as its ICS import: a week back, 60 days ahead). */
const READ_BACK_DAYS = 7;
const DEBOUNCE_MS = 5_000;

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
interface Report { created: number; updated: number; deleted: number; error: string | null }
export interface DesktopState {
  /** Write busy time into this PC's Outlook. */ on: boolean; lastRun: number | null; error: string | null;
  /** Read company events from this PC's Outlook (faster than the published ICS). */ read: boolean; lastRead: number | null; readError: string | null;
  running: boolean;
}
/** A company event as the shell reads it from desktop Outlook (times in epoch ms). */
export interface DesktopEvent { uid: string; title: string; start: number; end: number; allDay: boolean; location?: string }
export interface WantedSlot { key: string; start: string; end: string; endMs: number }

/** The shell's command bridge, when running inside the Windows app. */
export function desktopInvoke(): Invoke | null {
  const w = globalThis as { __TAURI__?: { core?: { invoke?: Invoke } }; __TAURI_INTERNALS__?: { invoke?: Invoke } };
  return w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke ?? null;
}

const utcIso = (z: string) => toZoned(z).toInstant().toString({ smallestUnit: 'second' });

/** What desktop Outlook should hold from `today` for the next 60 days, in UTC for the shell. */
export function desktopWanted(state: State, settings: OutlookSettings, zone: string, today: string): WantedSlot[] {
  const to = Temporal.PlainDate.from(today).add({ days: AHEAD_DAYS }).toString();
  return wantedBusy(state, { ...settings.workHours, zone }, today, to)
    .map((w) => ({ key: w.key, start: utcIso(w.start), end: utcIso(w.end), endMs: toZoned(w.end).epochMilliseconds }));
}

/** Server already writes through Graph: the PC must not write a second copy. */
export const serverWrites = (o: OutlookStatus | null) => !!o?.canWrite;

type Saved = Omit<DesktopState, 'running'>;
const DEFAULTS: Saved = { on: false, lastRun: null, error: null, read: false, lastRead: null, readError: null };
const load = (): Saved => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; }
};
let current: DesktopState = { ...load(), running: false };
const subs = new Set<() => void>();
function set(p: Partial<DesktopState>) {
  current = { ...current, ...p };
  const { running: _, ...saved } = current;
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
  subs.forEach((f) => f());
}
export const useDesktopOutlook = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current);
/** True on a PC whose Windows app writes busy time into Outlook (the event editor need not warn there). */
export const desktopWriterOn = () => current.on && !!desktopInvoke();

let store: Store | null = null;
let queued: Promise<void> | null = null;
let again = false;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Company events from desktop Outlook → the server (which then stops waiting for the published ICS). */
async function readCompanyEvents(invoke: Invoke, conn: Conn, today: string): Promise<void> {
  try {
    const d = Temporal.PlainDate.from(today);
    const events = (await invoke('outlook_read_events', {
      from: d.subtract({ days: READ_BACK_DAYS }).toString(), toExclusive: d.add({ days: AHEAD_DAYS + 1 }).toString(),
    })) as DesktopEvent[];
    const res = await fetch(`${conn.server}/api/outlook/desktop`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` }, body: JSON.stringify({ events }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; skipped?: boolean };
    if (!res.ok) throw new Error(body.error || '서버에 보내지 못했습니다');
    set({ lastRead: Date.now(), readError: body.skipped ? '서버가 회사 계정으로 직접 읽고 있어 이 PC에서 읽지 않습니다' : null });
  } catch (e) { set({ readError: message(e) }); }
}

/** One round with the shell: busy time into Outlook (or out of it when switched off), then company events out. */
async function syncOnce(clear = false): Promise<void> {
  const invoke = desktopInvoke(); const conn = loadConn();
  if (!invoke || !store || !conn) return;
  if (!current.on) clear = true; // switched off meanwhile: take ours out of Outlook
  set({ running: true });
  try {
    const o = await refreshOutlook(conn);
    const zone = localZone();
    const today = Temporal.Now.plainDateISO(zone).toString();
    try {
      const wanted = clear || serverWrites(o) ? [] : desktopWanted(store.replica.state, o.settings, zone, today);
      const rep = (await invoke('outlook_busy_sync', { wanted, subject: o.settings.busySubject })) as Report;
      if (current.on) set({ lastRun: Date.now(), error: rep.error ?? null });
    } catch (e) { if (current.on) set({ error: message(e) }); }
    // Read after writing, so this app's own placeholders are known and left out.
    if (current.read) await readCompanyEvents(invoke, conn, today);
  } catch (e) {
    set(current.read && !current.on ? { readError: message(e) } : { error: message(e) });
  } finally { set({ running: false }); }
}

/** Runs syncs one after another; a request during a run schedules exactly one more. */
export function syncDesktopOutlook(clear = false): Promise<void> {
  if (queued) { again = true; return queued; }
  queued = syncOnce(clear).finally(() => {
    queued = null;
    if (again) { again = false; void syncDesktopOutlook(); }
  });
  return queued;
}

export async function setDesktopOutlook(on: boolean): Promise<void> {
  set({ on, error: null });
  await syncDesktopOutlook(!on);
}

export async function setDesktopRead(read: boolean): Promise<void> {
  set({ read, readError: null });
  if (read) { await syncDesktopOutlook(); return; }
  // The server keeps ICS off while this PC reads; switching off hands company events back to ICS right away.
  const conn = loadConn(); if (!conn) return;
  try {
    const res = await fetch(`${conn.server}/api/outlook/desktop/stop`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` }, body: '{}' });
    if (!res.ok) throw new Error('서버에 알리지 못했습니다');
    await refreshOutlook(conn);
  } catch (e) { set({ readError: `${message(e)} — 3일 뒤 ICS로 돌아갑니다` }); }
}

/**
 * Keeps Outlook in step: busy time shortly after each change, and both directions every 2 minutes (new company
 * meetings, the day rolling over, the server's settings changing).
 */
export function startDesktopOutlook(s: Store): () => void {
  if (!desktopInvoke()) return () => {};
  store = s;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsub = s.subscribe(() => { if (!current.on) return; clearTimeout(timer); timer = setTimeout(() => void syncDesktopOutlook(), DEBOUNCE_MS); });
  const every = setInterval(() => { if (current.on || current.read) void syncDesktopOutlook(); }, EVERY_MS);
  if (current.on || current.read) void syncDesktopOutlook();
  return () => { unsub(); clearTimeout(timer); clearInterval(every); store = null; };
}
