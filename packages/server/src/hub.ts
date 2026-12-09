import { applyOps, emptyReplica, type Op, type Replica } from '@todo/core';
import type { Db } from './db';

export interface Hub {
  replica(): Replica;
  append(device: string, ops: Op[]): number;
  subscribe(fn: (seq: number) => void): () => void;
  /** Swaps in a replica built elsewhere (compaction, restore); subscribers are not told, the log did not grow. */
  replace(replica: Replica): void;
}

/** Drops puts for rows already deleted (here or earlier in the batch): they change nothing, and keeping them out of the log means a device that has forgotten the tombstone cannot bring the row back. */
function withoutDeadPuts(replica: Replica, ops: Op[]): Op[] {
  const dead = new Set<string>();
  return ops.filter((op) => {
    const key = `${op.collection}:${op.id}`;
    if (op.kind === 'del') { dead.add(key); return true; }
    return !dead.has(key) && !replica.meta[key]?.deleted;
  });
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
    append(device, incoming) {
      const ops = withoutDeadPuts(replica, incoming);
      if (!ops.length) return db.lastSeq();
      const seq = db.appendOps(device, ops);
      replica = applyOps(replica, ops);
      for (const fn of subs) fn(seq);
      return seq;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    replace(next) { replica = next; },
  };
}
