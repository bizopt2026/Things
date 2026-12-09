import { randomBytes } from 'node:crypto';
import { hlcFloor, pruneTombstones, SERVER_TOMBSTONE_DAYS } from '@todo/core';
import type { Db } from './db';
import type { Hub } from './hub';

const DAY = 86_400_000;

/**
 * Forgets rows deleted more than SERVER_TOMBSTONE_DAYS ago: their ops (puts and the del) leave the log and their
 * tombstones leave the replica. `compacted_through` records the newest seq removed, so a device that last synced
 * before it is told to reset instead of missing a delete.
 */
export function compactLog(db: Db, hub: Hub, nowMs: number): { removedOps: number; prunedTombstones: number } {
  const before = hub.replica();
  const after = pruneTombstones(before, hlcFloor(nowMs - SERVER_TOMBSTONE_DAYS * DAY));
  if (after === before) return { removedOps: 0, prunedTombstones: 0 };
  const keys = Object.keys(before.meta).filter((k) => !(k in after.meta));
  const find = db.raw.prepare("select max(seq) s, count(*) n from ops where json_extract(op, '$.collection') = ? and json_extract(op, '$.id') = ?");
  const remove = db.raw.prepare("delete from ops where json_extract(op, '$.collection') = ? and json_extract(op, '$.id') = ?");
  let removedOps = 0;
  let through = Number(db.kvGet('compacted_through') ?? 0);
  db.transaction(() => {
    for (const key of keys) {
      const i = key.indexOf(':');
      const c = key.slice(0, i), id = key.slice(i + 1);
      const { s, n } = find.get(c, id) as { s: number | null; n: number };
      if (!n) continue;
      remove.run(c, id);
      removedOps += n;
      if (s !== null && s > through) through = s;
    }
    if (String(through) !== (db.kvGet('compacted_through') ?? '0')) db.kvSet('compacted_through', String(through));
  });
  hub.replace(after);
  return { removedOps, prunedTombstones: keys.length };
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
  const current = db.kvGet('sync_epoch');
  return !!epoch && !!current && epoch !== current;
}
