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

export function createPairCode(db: Db, now: number): string {
  db.raw.prepare('delete from pair_codes where expires_at <= ?').run(now);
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
  db.raw.prepare('delete from push_subs where device = ?').run(id);
  return db.raw.prepare('delete from devices where id = ?').run(id).changes > 0;
}
