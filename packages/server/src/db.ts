import type { Op } from '@todo/core';

/** The slice of SQLite the server uses: better-sqlite3 on Node, a Durable Object's storage on Cloudflare. */
export interface Stmt {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
export interface Sql {
  prepare(sql: string): Stmt;
  exec(sql: string): unknown;
}

export interface Db {
  raw: Sql;
  appendOps(device: string, ops: Op[]): number;
  opsSince(since: number, limit: number): { seq: number; op: Op }[];
  lastSeq(): number;
  kvGet(key: string): string | undefined;
  kvSet(key: string, value: string): void;
  /** Runs `fn` atomically. */
  transaction(fn: () => void): void;
}

const SCHEMA = [
  'create table if not exists ops (seq integer primary key autoincrement, device text not null, op text not null)',
  'create table if not exists devices (id text primary key, name text not null, token_hash text not null unique, created_at integer not null)',
  'create table if not exists pair_codes (code text primary key, expires_at integer not null)',
  'create table if not exists kv (key text primary key, value text not null)',
  'create table if not exists push_subs (endpoint text primary key, device text not null, sub text not null)',
  'create table if not exists held_alerts (key text primary key, payload text not null, held_at integer not null)',
  'create table if not exists sent_alerts (key text primary key, sent_at integer not null)',
];

/** Builds the store on any `Sql`; `transaction` runs its callback atomically. */
export function createDb<R extends Sql>(raw: R, transaction: (fn: () => void) => void): Db & { raw: R } {
  for (const s of SCHEMA) raw.exec(s);
  // Older databases lack the column; SQLite (and Durable Object SQLite) throws on a duplicate column, so ignore that.
  try { raw.exec("alter table push_subs add column platform text not null default 'other'"); } catch (e) { if (!/duplicate column/i.test(String((e as Error)?.message ?? e))) throw e; }
  return {
    raw,
    appendOps(device, ops) {
      transaction(() => { for (const op of ops) raw.prepare('insert into ops (device, op) values (?, ?)').run(device, JSON.stringify(op)); });
      return this.lastSeq();
    },
    opsSince(since, limit) {
      return (raw.prepare('select seq, op from ops where seq > ? order by seq limit ?').all(since, limit) as { seq: number; op: string }[])
        .map((r) => ({ seq: r.seq, op: JSON.parse(r.op) as Op }));
    },
    // AUTOINCREMENT's counter, not max(seq): it never goes back when compaction or a restore deletes the newest ops.
    lastSeq() {
      return (raw.prepare("select max(coalesce((select seq from sqlite_sequence where name = 'ops'), 0), coalesce((select max(seq) from ops), 0)) s").get() as { s: number }).s;
    },
    kvGet(key) { return (raw.prepare('select value from kv where key = ?').get(key) as { value: string } | undefined)?.value; },
    transaction,
    kvSet(key, value) { raw.prepare('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, value); },
  };
}
