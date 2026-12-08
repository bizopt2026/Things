import { openDb } from '../src/nodeDb';
import { createApp } from '../src/app';

export function setup(file = ':memory:') {
  let now = 1_800_000_000_000;
  const db = openDb(file);
  const app = createApp({ db, adminSecret: 'secret', now: () => now });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
  const register = async (name = 'pc') => (await (await call('POST', '/api/devices', { name, secret: 'secret' })).json()) as { deviceId: string; token: string };
  return { db, app, call, register, advance: (ms: number) => { now += ms; } };
}
