import { Temporal } from '@js-temporal/polyfill';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { newClock, tick, type Area, type Clock, type Ctx, type Op, type Project, type Tag, type Todo } from '@todo/core';
import { openDb } from '../../server/src/nodeDb';
import { createApp } from '../../server/src/app';
import { createHub } from '../../server/src/hub';
import { ThingsClient, type Fetch } from '../src/client';
import { createServer } from '../src/server';

export const ZONE = 'Asia/Seoul';
/** Friday 2026-12-11 10:00 in Seoul. */
export const NOW = Temporal.ZonedDateTime.from('2026-12-11T10:00:00+09:00[Asia/Seoul]').epochMilliseconds;
export const ctxAt = (ms = NOW): Ctx => ({ now: Temporal.Instant.fromEpochMilliseconds(ms), zone: ZONE });

export const todo = (id: string, title: string, extra: Partial<Todo> = {}): Todo => ({
  id, title, notes: '', location: { kind: 'inbox' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [],
  status: 'open', order: `a${id}`, links: [], ...extra,
});

export interface Seed { todos?: Todo[]; tags?: Tag[]; areas?: Area[]; projects?: Project[] }

export function seedOps(seed: Seed, clock: Clock = newClock('seed')): Op[] {
  const ops: Op[] = [];
  const add = (collection: Op['collection'], rows: { id: string }[] = []) => {
    for (const r of rows) { let hlc: string; [clock, hlc] = tick(clock, NOW - 60_000); ops.push({ kind: 'put', collection, id: r.id, fields: { ...r }, hlc }); }
  };
  add('areas', seed.areas); add('projects', seed.projects); add('tags', seed.tags); add('todos', seed.todos);
  return ops;
}

/** A real 띵즈 server (in-memory SQLite) reached through `fetch`, plus an MCP client talking to our server in memory. */
export async function setup(seed: Seed, opts: { allowWrite?: boolean } = {}) {
  const db = openDb(':memory:');
  const hub = createHub(db);
  const app = createApp({ db, hub, adminSecret: 'secret-0123456789', now: () => NOW });
  hub.append('seed', seedOps(seed));
  const reg = await app.request('/api/devices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'mcp', secret: 'secret-0123456789' }) });
  const { token } = (await reg.json()) as { token: string };
  const requests: { method: string; path: string; body?: unknown }[] = [];
  const fetchImpl: Fetch = async (url, init) => {
    const path = new URL(url).pathname;
    requests.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return app.request(path, init);
  };
  let n = 0;
  const server = createServer({ client: new ThingsClient('http://things.local:8787', token, fetchImpl, () => NOW), zone: ZONE, allowWrite: !!opts.allowWrite, now: () => NOW, newId: () => `new-${++n}-0000` });
  const client = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join('\n'), isError: !!r.isError };
  };
  return { db, hub, app, client, call, requests, state: () => hub.replica().state };
}
