import { useEffect, useSyncExternalStore } from 'react';
import { loadConn, type Conn } from './connection';

export interface KakaoStatus {
  configured: boolean; connected: boolean; source: 'ics' | 'api' | null; status: 'ok' | 'reauth' | 'error' | null;
  lastImport: number | null; lastError: string | null;
}

let current: KakaoStatus | null = null;
const subs = new Set<() => void>();
const set = (s: KakaoStatus | null) => { current = s; subs.forEach((f) => f()); };

async function call<T>(conn: Conn, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${conn.server}/api/kakao${path}`, {
    ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}`, ...(init.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || '서버에 연결하지 못했습니다');
  return body;
}

export const refreshKakao = async (conn: Conn) => { set(await call<KakaoStatus>(conn, '')); return current!; };
export async function connectKakao(conn: Conn): Promise<string> {
  return (await call<{ url: string }>(conn, '/connect', { method: 'POST' })).url;
}
/** Import from the Talk Calendar's private iCal address (replaces a Kakao-account connection). */
export async function connectKakaoIcs(conn: Conn, url: string): Promise<void> {
  try { await call(conn, '/ics', { method: 'POST', body: JSON.stringify({ url }) }); }
  finally { await refreshKakao(conn).catch(() => {}); }
}
export const importKakaoNow = async (conn: Conn) => { await call(conn, '/refresh', { method: 'POST' }); await refreshKakao(conn); };
export async function disconnectKakao(conn: Conn): Promise<void> { await call(conn, '', { method: 'DELETE' }); await refreshKakao(conn); }

/** The server's Kakao status (fetched once per mount when paired; null when local-only or unknown). */
export function useKakao(): KakaoStatus | null {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current);
  useEffect(() => { const c = loadConn(); if (c) void refreshKakao(c).catch(() => {}); }, []);
  return s;
}
