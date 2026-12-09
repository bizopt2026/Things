import { randomBytes } from 'node:crypto';
import { COLLECTIONS, isHlc, type Replica } from '@todo/core';
import type { Db } from './db';
import type { Hub } from './hub';

/** The slice of an object store the backup uses (an R2 bucket on Cloudflare). */
export interface Bucket {
  put(key: string, body: string): Promise<void>;
  get(key: string): Promise<string | null>;
  list(prefix: string): Promise<string[]>;
  delete(keys: string[]): Promise<void>;
}

export interface BackupFile { version: 1; seq: number; replica: Replica }

const PREFIX = 'backups/';
const KEY = /^backups\/todo-\d{4}-\d{2}-\d{2}\.json$/;

/**
 * Once per UTC day, writes `backups/todo-YYYY-MM-DD.json` = `{ version: 1, seq, replica }` and keeps the newest `keep`.
 * Only the synced data: kv (Outlook tokens, the Kakao iCal address, settings) and devices stay out. Returns null when today's exists.
 */
export async function backupToBucket(db: Db, hub: Hub, bucket: Bucket, now: Date, keep = 7): Promise<string | null> {
  const day = now.toISOString().slice(0, 10);
  if (db.kvGet('backup.last') === day) return null;
  const key = `${PREFIX}todo-${day}.json`;
  const file: BackupFile = { version: 1, seq: db.lastSeq(), replica: hub.replica() };
  await bucket.put(key, JSON.stringify(file));
  db.kvSet('backup.last', day);
  const old = (await bucket.list(PREFIX)).filter((k) => KEY.test(k)).sort().slice(0, -keep);
  if (old.length) await bucket.delete(old);
  return key;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function isReplica(x: unknown): x is Replica {
  if (!isObj(x) || !isObj(x.state) || !isObj(x.meta)) return false;
  const state = x.state;
  if (!COLLECTIONS.every((c) => Array.isArray(state[c]) && (state[c] as unknown[]).every((r) => isObj(r) && typeof r.id === 'string'))) return false;
  return Object.values(x.meta).every((m) => isObj(m) && isObj(m.fields) && Object.values(m.fields).every(isHlc) && (m.deleted === undefined || isHlc(m.deleted)));
}

/** Parses a backup file; throws unless it is a whole version-1 backup. */
export function parseBackup(text: string): BackupFile {
  let x: unknown;
  try { x = JSON.parse(text); } catch { throw new Error('backup is not JSON'); }
  if (!isObj(x) || x.version !== 1) throw new Error('not a version 1 backup');
  if (!Number.isInteger(x.seq) || (x.seq as number) < 0) throw new Error('backup has no valid seq');
  if (!isReplica(x.replica)) throw new Error('backup has no valid replica');
  return x as unknown as BackupFile;
}

/**
 * Replaces the synced state with a backup. Clears the op log, swaps the hub's replica and starts a new sync epoch.
 * `log_start` is set past every seq handed out so far: any device whose `since` is below it, a fresh one at 0
 * included, is told to reset and reloads /api/state (the cleared log can no longer bring it up to date).
 * Edits synced after the backup are lost; ops a device has not sent yet are kept and resent after its reset.
 * The log no longer holds the state, so a caller that restarts from a snapshot passes `persist`: it runs inside the
 * same transaction with the restored replica and the new seq, so the cleared log, the new epoch and the saved replica
 * commit together (if `persist` throws, nothing changes). Without it the restored state lives only in memory.
 * Connected clients are not notified; they reset on their next sync.
 */
export async function restoreFromBucket(
  db: Db, hub: Hub, bucket: Bucket, key: string, persist?: (replica: Replica, seq: number) => void,
): Promise<{ seq: number }> {
  if (!KEY.test(key)) throw new Error('not a backup key');
  const text = await bucket.get(key);
  if (text === null) throw new Error('backup not found');
  const { replica } = parseBackup(text);
  db.transaction(() => {
    // Burn one seq so the next seq is past everything handed out (AUTOINCREMENT never reuses it), even on an empty server.
    db.raw.prepare("insert into ops (device, op) values ('restore', '{}')").run();
    db.raw.prepare('delete from ops').run();
    const start = db.lastSeq();
    db.kvSet('log_start', String(start));
    db.kvSet('compacted_through', String(start));
    db.kvSet('sync_epoch', randomBytes(9).toString('base64url'));
    persist?.(replica, start);
  });
  hub.replace(replica);
  return { seq: db.lastSeq() };
}
