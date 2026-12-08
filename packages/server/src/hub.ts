import { applyOps, emptyReplica, type Op, type Replica } from '@todo/core';
import type { Db } from './db';

export interface Hub {
  replica(): Replica;
  append(device: string, ops: Op[]): number;
  subscribe(fn: (seq: number) => void): () => void;
}

/** Rebuilds the replica from the op log, starting from `start` (a saved snapshot) when given. */
export function createHub(db: Db, start?: { seq: number; replica: Replica }): Hub {
  let replica = start?.replica ?? emptyReplica();
  for (let since = start?.seq ?? 0; ;) {
    const rows = db.opsSince(since, 10_000);
    if (!rows.length) break;
    replica = applyOps(replica, rows.map((r) => r.op));
    since = rows[rows.length - 1]!.seq;
  }
  const subs = new Set<(seq: number) => void>();
  return {
    replica: () => replica,
    append(device, ops) {
      if (!ops.length) return db.lastSeq();
      const seq = db.appendOps(device, ops);
      replica = applyOps(replica, ops);
      for (const fn of subs) fn(seq);
      return seq;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
