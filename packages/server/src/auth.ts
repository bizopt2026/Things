import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db } from './db';

export const PAIR_CODE_TTL_MS = 10 * 60_000;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function registerDevice(db: Db, name: string, now: number): { deviceId: string; token: string } {
  const deviceId = randomBytes(8).toString('hex');
  const token = randomBytes(32).toString('base64url');
  db.raw.prepare('insert into devices (id, name, token_hash, created_at) values (?, ?, ?, ?)').run(deviceId, name.slice(0, 80), hash(token), now);
  return { deviceId, token };
}

export function deviceForToken(db: Db, token: string): string | undefined {
  return (db.raw.prepare('select id from devices where token_hash = ?').get(hash(token)) as { id: string } | undefined)?.id;
}

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60_000;

export function registrationLocked(db: Db, now: number): boolean {
  return Number(db.kvGet('reg_locked_until') ?? 0) > now;
}
/** After MAX_FAILED_ATTEMPTS wrong secrets/codes: drop every live pair code and lock registration for LOCK_MS. */
export function recordFailedAttempt(db: Db, now: number) {
  const n = Number(db.kvGet('reg_failures') ?? 0) + 1;
  if (n >= MAX_FAILED_ATTEMPTS) {
    db.raw.prepare('delete from pair_codes').run();
    db.kvSet('reg_locked_until', String(now + LOCK_MS));
    db.kvSet('reg_failures', '0');
  } else db.kvSet('reg_failures', String(n));
}
export const clearFailedAttempts = (db: Db) => db.kvSet('reg_failures', '0');

/** Only one live code at a time: a new code replaces any previous one. */
export function createPairCode(db: Db, now: number): string {
  db.raw.prepare('delete from pair_codes').run();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  db.raw.prepare('insert or replace into pair_codes (code, expires_at) values (?, ?)').run(code, now + PAIR_CODE_TTL_MS);
  return code;
}

/** Consumes the code: valid once, only before expiry. */
export function consumePairCode(db: Db, code: string, now: number): boolean {
  const row = db.raw.prepare('delete from pair_codes where code = ? returning expires_at').get(code) as { expires_at: number } | undefined;
  return !!row && row.expires_at > now;
}

export function revokeDevice(db: Db, id: string): boolean {
  revokedListeners.forEach((fn) => fn(id));
  db.raw.prepare('delete from push_subs where device = ?').run(id);
  return db.raw.prepare('delete from devices where id = ?').run(id).changes > 0;
}

const revokedListeners = new Set<(id: string) => void>();
export const onDeviceRevoked = (fn: (id: string) => void) => { revokedListeners.add(fn); return () => revokedListeners.delete(fn); };
