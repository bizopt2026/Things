import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { NodeDb } from './nodeDb';

/** Daily snapshot `todo-YYYY-MM-DD.sqlite` (UTC date); keeps the newest `keep`. */
export async function backupDb(db: NodeDb, dir: string, now: Date, keep = 7): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `todo-${now.toISOString().slice(0, 10)}.sqlite`);
  rmSync(file, { force: true });
  await db.raw.backup(file);
  const old = readdirSync(dir).filter((f) => /^todo-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort().slice(0, -keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}
