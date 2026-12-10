import { useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_WORK_HOURS, shouldMarkBusy, type CalendarEvent, type WorkHours } from '@todo/core';
import { loadConn, type Conn } from './connection';

export interface OutlookSettings { workHours: Omit<WorkHours, 'zone'>; busySubject: string }
export interface OutlookStatus {
  graphConfigured: boolean; level: 1 | 2 | 3 | null; status: 'ok' | 'reauth' | 'error' | null;
  lastImport: number | null; lastError: string | null; canWrite: boolean; settings: OutlookSettings;
  /** When the Windows app last sent company events read from desktop Outlook. */ desktopImport?: number | null;
  /** A Windows app reads desktop Outlook, so the server leaves ICS off. */ desktopRead?: boolean;
}

let current: OutlookStatus | null = null;
const subs = new Set<() => void>();
const set = (s: OutlookStatus | null) => { current = s; subs.forEach((f) => f()); };

async function call<T>(conn: Conn, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${conn.server}/api/outlook${path}`, {
    ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}`, ...(init.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || '서버에 연결하지 못했습니다');
  return body;
}

/** The status last read, without subscribing (for event handlers). */
export const outlookStatus = (): OutlookStatus | null => current;
let inflight: Promise<OutlookStatus> | null = null;
/** Reads the status from the server. Calls made while one is in flight share it (many screens ask on mount). */
export const refreshOutlook = (conn: Conn): Promise<OutlookStatus> => {
  inflight ??= call<OutlookStatus>(conn, '').then((s) => { set(s); return s; }).finally(() => { inflight = null; });
  return inflight;
};
export async function connectGraph(conn: Conn, access: 'write' | 'read'): Promise<string> {
  return (await call<{ url: string }>(conn, '/connect', { method: 'POST', body: JSON.stringify({ access }) })).url;
}
export async function connectIcs(conn: Conn, url: string): Promise<void> {
  try { await call(conn, '/ics', { method: 'POST', body: JSON.stringify({ url }) }); }
  finally { await refreshOutlook(conn).catch(() => {}); }
}
export async function saveOutlookSettings(conn: Conn, s: OutlookSettings): Promise<void> {
  await call(conn, '/settings', { method: 'PUT', body: JSON.stringify(s) });
  await refreshOutlook(conn);
}
export const importOutlookNow = async (conn: Conn) => { await call(conn, '/refresh', { method: 'POST' }); await refreshOutlook(conn); };
export async function disconnectOutlook(conn: Conn): Promise<void> { await call(conn, '', { method: 'DELETE' }); await refreshOutlook(conn); }

/** The server's Outlook status (fetched once per mount when paired; null when local-only or unknown). */
export function useOutlook(): OutlookStatus | null {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current);
  useEffect(() => { const c = loadConn(); if (c) void refreshOutlook(c).catch(() => {}); }, []);
  return s;
}

/** True when saving this event puts a 바쁨 block on the work Outlook calendar (Outlook is linked here and the event falls in work hours). */
export function marksOutlookBusy(o: OutlookStatus | null, desktopWriter: boolean, ev: CalendarEvent, zone: string, work: boolean): boolean {
  if (!desktopWriter && (!o || o.level === null)) return false;
  if (ev.outlookBusy === 'auto' && !work) return false; // only 업무 items go to the work calendar
  const wh: WorkHours = { ...(o?.settings?.workHours ?? DEFAULT_WORK_HOURS), zone };
  try { return shouldMarkBusy(ev, wh); } catch { return false; }
}

/** True when this event would be mirrored as busy but the connection cannot write to Outlook. */
export function busyNotMirrored(o: OutlookStatus | null, ev: CalendarEvent, zone: string, work: boolean): boolean {
  if (!o || o.level === null || o.canWrite) return false;
  if (ev.outlookBusy === 'auto' && !work) return false;
  const wh: WorkHours = { ...(o.settings?.workHours ?? DEFAULT_WORK_HOURS), zone };
  try { return shouldMarkBusy(ev, wh); } catch { return false; }
}
