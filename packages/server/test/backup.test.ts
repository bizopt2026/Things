import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/nodeDb';
import { backupDb } from '../src/backup';

const dir = () => mkdtempSync(join(tmpdir(), 'bk-'));
test('backup writes a dated file', async () => {
  const d = dir(); const db = openDb(':memory:');
  const f = await backupDb(db, d, new Date('2026-12-07T03:00:00Z'));
  expect(f.endsWith('todo-2026-12-07.sqlite')).toBe(true);
  expect(readdirSync(d)).toEqual(['todo-2026-12-07.sqlite']);
});
test('keeps only 7 newest', async () => {
  const d = dir(); const db = openDb(':memory:');
  for (let i = 1; i <= 9; i++) await backupDb(db, d, new Date(`2026-12-0${i}T03:00:00Z`));
  expect(readdirSync(d).sort()).toEqual(['03', '04', '05', '06', '07', '08', '09'].map((x) => `todo-2026-12-${x}.sqlite`));
});
test('same day overwrites', async () => {
  const d = dir(); const db = openDb(':memory:');
  await backupDb(db, d, new Date('2026-12-07T03:00:00Z')); await backupDb(db, d, new Date('2026-12-07T09:00:00Z'));
  expect(readdirSync(d)).toHaveLength(1);
});
