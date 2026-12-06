export interface Conn { server: string; token: string; deviceId: string }
const KEY = 'todo.conn';

export function loadConn(): Conn | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
export function saveConn(c: Conn | null) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY);
}
export const normalizeServer = (s: string) => s.trim().replace(/\/+$/, '');

async function register(server: string, body: object, fetchImpl: typeof fetch): Promise<Conn> {
  const base = normalizeServer(server);
  const res = await fetchImpl(`${base}/api/devices`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status === 429) throw new Error('시도가 너무 많습니다. 15분 뒤에 다시 해 주세요.');
  if (!res.ok) throw new Error('연결하지 못했습니다. 주소와 비밀번호(코드)를 확인해 주세요.');
  const { deviceId, token } = (await res.json()) as { deviceId: string; token: string };
  return { server: base, token, deviceId };
}
export const registerWithSecret = (server: string, secret: string, name: string, f: typeof fetch = fetch) => register(server, { secret, name }, f);
export const registerWithCode = (server: string, code: string, name: string, f: typeof fetch = fetch) => register(server, { code, name }, f);

export async function requestPairCode(conn: Conn, f: typeof fetch = fetch): Promise<string> {
  const res = await f(`${conn.server}/api/pair`, { method: 'POST', headers: { authorization: `Bearer ${conn.token}` } });
  if (!res.ok) throw new Error('코드를 만들지 못했습니다.');
  return ((await res.json()) as { code: string }).code;
}
