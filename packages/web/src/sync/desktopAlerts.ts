import { Temporal } from '@js-temporal/polyfill';
import { dueAlerts, type Alert, type State } from '@todo/core';
import type { Store } from '../store/store';
import { localZone } from '../store/actions';
import type { Conn } from './connection';

/**
 * The Windows app cannot receive web push, so it computes reminders itself and asks the shell to show them.
 * Same 15-minute catch-up window as the server's MISSED_ALERT_WINDOW_MS (the web cannot import it).
 */
export const MISSED_ALERT_WINDOW_MS = 15 * 60_000;
const SHOWN_KEY = 'todo.desktopAlerts.shown';
const EVERY_MS = 60_000;
const KEEP_MS = 7 * 24 * 3_600_000;

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
export type Platform = 'windows' | 'ios' | 'other';

export function platformOf(ua: string): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

/**
 * Alerts due in (to - 15 min, to] that have not been shown yet. `from` (the previous tick) is ignored on purpose:
 * the window is always the full 15 minutes so late-synced reminders still show.
 */
export function alertsToShow(state: State, _from: number, to: number, shown: Set<string>, zone: string): Alert[] {
  const start = to - MISSED_ALERT_WINDOW_MS;
  const a = Temporal.Instant.fromEpochMilliseconds(start), b = Temporal.Instant.fromEpochMilliseconds(to);
  return dueAlerts(state, a, b, zone).filter((x) => !shown.has(x.key));
}

function loadShown(now: number): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as Record<string, number>;
    return Object.fromEntries(Object.entries(raw).filter(([, t]) => typeof t === 'number' && now - t < KEEP_MS));
  } catch { return {}; }
}

/** The Windows app's small quick entry window (`/add?close=1`): the main window already shows the alerts. */
export function isQuickWindow(href: string): boolean {
  const u = new URL(href);
  return u.pathname === '/add' && u.searchParams.get('close') === '1';
}

/** Every minute, show what came due through the shell. Marks this PC as the desktop notifier on the server. */
export function startDesktopAlerts(store: Store, conn: Conn, invoke: Invoke): () => void {
  let registered = false;
  const register = async () => {
    try {
      const res = await fetch(`${conn.server}/api/notify/desktop`, {
        method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` }, body: JSON.stringify({ on: true }),
      });
      if (res.ok) registered = true;
    } catch { /* offline: retry next tick */ }
  };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!registered) await register();
      const now = Date.now();
      const shown = loadShown(now);
      const due = alertsToShow(store.replica.state, now - EVERY_MS, now, new Set(Object.keys(shown)), localZone());
      for (const a of due) {
        try { await invoke('notify', { title: a.title, body: a.body, url: a.url }); } catch { continue; /* retry next tick */ }
        shown[a.key] = now;
        try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shown)); } catch { /* storage full or blocked */ }
      }
    } catch { /* never let a tick reject */ } finally { busy = false; }
  };
  void tick();
  const timer = setInterval(() => void tick(), EVERY_MS);
  return () => clearInterval(timer);
}

/** Re-report this browser's platform for an existing push subscription. Never prompts. */
export async function reportPlatform(conn: Conn, ua: string = navigator.userAgent): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await fetch(`${conn.server}/api/push/subscribe`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` },
      body: JSON.stringify({ subscription: sub.toJSON(), platform: platformOf(ua) }),
    });
  } catch { /* best effort */ }
}
