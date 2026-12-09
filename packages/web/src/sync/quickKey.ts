import type { Conn } from './connection';

/** The shortcut entry key (server `/api/quick/key`): the iPhone shortcut sends to-dos with it (`POST /api/quick`). */
export interface QuickKeyStatus { exists: boolean; createdAt?: number; lastUsedAt?: number }

async function call<T>(conn: Conn, method: string): Promise<T> {
  const res = await fetch(`${conn.server}/api/quick/key`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` }, ...(method === 'POST' ? { body: '{}' } : {}) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(res.status === 404 ? '서버가 아직 단축어 입력을 지원하지 않습니다. 서버를 업데이트하세요.' : body.error || '서버에 연결하지 못했습니다');
  return body;
}

export const quickKeyStatus = (conn: Conn) => call<QuickKeyStatus>(conn, 'GET');
/** Makes a new key (any earlier key stops working). The server shows it only this once. */
export const createQuickKey = async (conn: Conn) => (await call<{ key: string }>(conn, 'POST')).key;
export const dropQuickKey = async (conn: Conn) => { await call(conn, 'DELETE'); };
/** Where the shortcut posts. */
export const quickUrl = (conn: Conn) => `${conn.server.replace(/\/+$/, '')}/api/quick`;
