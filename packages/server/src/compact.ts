import { randomBytes } from 'node:crypto';
import { hlcFloor, pruneTombstones, SERVER_TOMBSTONE_DAYS } from '@todo/core';
import type { Db } from './db';
import type { Hub } from './hub';

const DAY = 86_400_000;
/** Bound parameters per delete: Durable Object SQLite allows at most 100 per statement. */
const CHUNK = 90;

/**
 * Forgets rows deleted more than SERVER_TOMBSTONE_DAYS ago: their ops (puts and the del) leave the log and their
 * tombstones leave the replica. `compacted_through` records the newest seq removed, so a device that last synced
 * before it is told to reset instead of missing a delete.
 */
export function compactLog(db: Db, hub: Hub, nowMs: number): { removedOps: number; prunedTombstones: number } {
  const before = hub.replica();
  const after = pruneTombstones(before, hlcFloor(nowMs - SERVER_TOMBSTONE_DAYS * DAY));
  if (after === before) return { removedOps: 0, prunedTombstones: 0 };
  const keys = new Set(Object.keys(before.meta).filter((k) => !(k in after.meta)));
  // One pass over the log: per-key json_extract deletes rescan the whole table for every pruned row.
  const rows = db.raw.prepare("select seq, json_extract(op, '$.collection') || ':' || json_extract(op, '$.id') k from ops").all() as { seq: number; k: string }[];
  const seqs = rows.filter((r) => keys.has(r.k)).map((r) => r.seq);
  const prev = Number(db.kvGet('compacted_through') ?? 0);
  const through = seqs.reduce((m, s) => (s > m ? s : m), prev);
  db.transaction(() => {
    for (let i = 0; i < seqs.length; i += CHUNK) {
      const part = seqs.slice(i, i + CHUNK);
      db.raw.prepare(`delete from ops where seq in (${part.map(() => '?').join(',')})`).run(...part);
    }
    if (through > prev) db.kvSet('compacted_through', String(through));
  });
  hub.replace(after);
  return { removedOps: seqs.length, prunedTombstones: keys.size };
}

/** The server's sync generation. Devices send it back; a different value (after a restore) makes them reset. */
export function syncEpoch(db: Db): string {
  let epoch = db.kvGet('sync_epoch');
  if (!epoch) { epoch = randomBytes(9).toString('base64url'); db.kvSet('sync_epoch', epoch); }
  return epoch;
}

/** True when a device syncing from `since` (with its saved `epoch`) can no longer catch up from the log. */
export function needsReset(db: Db, since: number, epoch: string | undefined): boolean {
  if (since > 0 && since < Number(db.kvGet('compacted_through') ?? 0)) return true;
  // A restore cleared the log: before `log_start` (a fresh device at 0 too) only /api/state has the data.
  if (since < Number(db.kvGet('log_start') ?? 0)) return true;
  // Ahead of the server: its database was wiped or replaced by an older one.
  if (since > db.lastSeq()) return true;
  const current = db.kvGet('sync_epoch');
  return !!epoch && !!current && epoch !== current;
}
