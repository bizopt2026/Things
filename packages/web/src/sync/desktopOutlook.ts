import { useSyncExternalStore } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { toZoned, wantedBusy, type State } from '@todo/core';
import type { Store } from '../store/store';
import { localZone } from '../store/actions';
import { loadConn } from './connection';
import { refreshOutlook, type OutlookSettings, type OutlookStatus } from './outlook';

/**
 * In the Windows app, busy time can be written straight into desktop (classic) Outlook on this PC: the app computes
 * the same placeholders the server would write through Graph and hands them to the shell, which drives Outlook.
 * Used when the server cannot write (ICS or read-only connection). Switched on per PC.
 */
export const AHEAD_DAYS = 60;
const KEY = 'todo.outlookDesktop';
const EVERY_MS = 5 * 60_000;
const DEBOUNCE_MS = 5_000;

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
interface Report { created: number; updated: number; deleted: number; error: string | null }
export interface DesktopState { on: boolean; lastRun: number | null; error: string | null; running: boolean }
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

const read = (): Pick<DesktopState, 'on' | 'lastRun' | 'error'> => {
  try { return { on: false, lastRun: null, error: null, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { on: false, lastRun: null, error: null }; }
};
let current: DesktopState = { ...read(), running: false };
const subs = new Set<() => void>();
function set(p: Partial<DesktopState>) {
  current = { ...current, ...p };
  const { on, lastRun, error } = current;
  try { localStorage.setItem(KEY, JSON.stringify({ on, lastRun, error })); } catch { /* private mode */ }
  subs.forEach((f) => f());
}
export const useDesktopOutlook = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current);
/** True on a PC whose Windows app writes busy time into Outlook (the event editor need not warn there). */
export const desktopWriterOn = () => current.on && !!desktopInvoke();

let store: Store | null = null;
let queued: Promise<void> | null = null;
let again = false;

/** One sync with the shell; `clear` removes this app's upcoming placeholders (switching off). */
async function syncOnce(clear = false): Promise<void> {
  const invoke = desktopInvoke(); const conn = loadConn();
  if (!invoke || !store || !conn) return;
  if (!current.on) clear = true; // switched off meanwhile: take ours out of Outlook
  set({ running: true });
  try {
    const o = await refreshOutlook(conn);
    const zone = localZone();
    const today = Temporal.Now.plainDateISO(zone).toString();
    const wanted = clear || serverWrites(o) ? [] : desktopWanted(store.replica.state, o.settings, zone, today);
    const rep = (await invoke('outlook_busy_sync', { wanted, subject: o.settings.busySubject })) as Report;
    set({ lastRun: Date.now(), error: rep.error ?? null });
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) });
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

/** Keeps Outlook in step: shortly after each change, and every 5 minutes (the day rolls over, the server's settings change). */
export function startDesktopOutlook(s: Store): () => void {
  if (!desktopInvoke()) return () => {};
  store = s;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsub = s.subscribe(() => { if (!current.on) return; clearTimeout(timer); timer = setTimeout(() => void syncDesktopOutlook(), DEBOUNCE_MS); });
  const every = setInterval(() => { if (current.on) void syncDesktopOutlook(); }, EVERY_MS);
  if (current.on) void syncDesktopOutlook();
  return () => { unsub(); clearTimeout(timer); clearInterval(every); store = null; };
}
