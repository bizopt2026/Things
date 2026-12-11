import { randomBytes } from 'node:crypto';
import { newClock, receive, tick, type Clock, type Hlc, type Op, type Replica, type State } from '@todo/core';
import type { Draft } from './write';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class ServerError extends Error {}

/**
 * Talks to the 띵즈 server as one paired device, over the same API the apps use:
 * GET /api/state to read, POST /api/sync to write. It never opens the database.
 */
export class ThingsClient {
  private clock: Clock;
  constructor(private url: string, private token: string, private fetchImpl: Fetch = fetch, private now: () => number = Date.now) {
    this.url = url.replace(/\/+$/, '');
    this.clock = newClock(`mcp${randomBytes(4).toString('hex')}`);
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.url + path, {
        method, headers: { authorization: `Bearer ${this.token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (e) {
      throw new ServerError(`띵즈 서버(${this.url})에 연결하지 못했습니다: ${(e as Error).message}`);
    }
    if (res.status === 401) throw new ServerError('띵즈 서버가 토큰을 받지 않습니다. 기기 연결이 끊겼으면 연결 코드로 다시 연결해 주세요 (things-mcp pair).');
    if (!res.ok) throw new ServerError(`띵즈 서버 오류 (HTTP ${res.status})`);
    return res.json();
  }

  async load(): Promise<{ state: State; replica: Replica; seq: number; epoch?: string }> {
    const r = (await this.call('GET', '/api/state')) as { seq: number; replica: Replica; epoch?: string };
    return { state: r.replica.state, replica: r.replica, seq: r.seq, epoch: r.epoch };
  }

  /** Stamps the drafts after every stamp already in `replica` (so they win over older edits, as a device's do) and sends them. */
  async send(drafts: Draft[], at: { replica: Replica; seq: number; epoch?: string }): Promise<'ok' | 'reset'> {
    let max: Hlc | undefined;
    for (const m of Object.values(at.replica.meta)) {
      for (const h of Object.values(m.fields)) if (!max || h > max) max = h;
      if (m.deleted && (!max || m.deleted > max)) max = m.deleted;
    }
    if (max) this.clock = receive(this.clock, max, this.now());
    const ops: Op[] = drafts.map((d) => { let hlc: Hlc; [this.clock, hlc] = tick(this.clock, this.now()); return { ...d, hlc } as Op; });
    const r = (await this.call('POST', '/api/sync', { since: at.seq, ops, epoch: at.epoch ?? null })) as { reset?: boolean };
    return r.reset ? 'reset' : 'ok';
  }

  /** Builds drafts from fresh state and sends them; if the server asks for a reload (its log was compacted or restored), rebuilds once. */
  async write<T extends { drafts: Draft[] }>(build: (state: State) => T): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const at = await this.load();
      const out = build(at.state);
      if ((await this.send(out.drafts, at)) === 'ok') return out;
      if (attempt) throw new ServerError('띵즈 서버와 동기화하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    }
  }
}

/** Registers this tool as a new device with a 6-digit code from 설정 › 기기 연결 코드 만들기; returns its id and token. */
export async function pair(url: string, code: string, name: string, fetchImpl: Fetch = fetch): Promise<{ deviceId: string; token: string }> {
  const res = await fetchImpl(`${url.replace(/\/+$/, '')}/api/devices`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim(), name }),
  });
  if (res.status === 401) throw new ServerError('연결 코드가 맞지 않거나 10분이 지났습니다. 새 코드를 받아 주세요.');
  if (res.status === 429) throw new ServerError('잘못된 시도가 많아 15분 동안 연결이 잠겼습니다.');
  if (!res.ok) throw new ServerError(`띵즈 서버 오류 (HTTP ${res.status})`);
  return (await res.json()) as { deviceId: string; token: string };
}
