import Database from 'better-sqlite3';
import type { Op } from '@todo/core';

export interface Db {
  raw: Database.Database;
  appendOps(device: string, ops: Op[]): number;
  opsSince(since: number, limit: number): { seq: number; op: Op }[];
  lastSeq(): number;
  kvGet(key: string): string | undefined;
  kvSet(key: string, value: string): void;
}

export function openDb(file: string): Db {
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  raw.exec(`
    create table if not exists ops (seq integer primary key autoincrement, device text not null, op text not null);
    create table if not exists devices (id text primary key, name text not null, token_hash text not null unique, created_at integer not null);
    create table if not exists pair_codes (code text primary key, expires_at integer not null);
    create table if not exists kv (key text primary key, value text not null);
    create table if not exists push_subs (endpoint text primary key, device text not null, sub text not null);
    create table if not exists sent_alerts (key text primary key, sent_at integer not null);
  `);
  const insert = raw.prepare('insert into ops (device, op) values (?, ?)');
  const appendOps = raw.transaction((device: string, ops: Op[]) => {
    for (const op of ops) insert.run(device, JSON.stringify(op));
  });
  return {
    raw,
    appendOps(device, ops) { appendOps(device, ops); return this.lastSeq(); },
    opsSince(since, limit) {
      return (raw.prepare('select seq, op from ops where seq > ? order by seq limit ?').all(since, limit) as { seq: number; op: string }[])
        .map((r) => ({ seq: r.seq, op: JSON.parse(r.op) as Op }));
    },
    lastSeq() { return (raw.prepare('select coalesce(max(seq), 0) s from ops').get() as { s: number }).s; },
    kvGet(key) { return (raw.prepare('select value from kv where key = ?').get(key) as { value: string } | undefined)?.value; },
    kvSet(key, value) { raw.prepare('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, value); },
  };
}
