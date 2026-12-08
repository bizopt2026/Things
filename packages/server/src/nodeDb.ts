import Database from 'better-sqlite3';
import { createDb, type Db } from './db';

export type NodeDb = Db & { raw: Database.Database };

/** The Node server's store: one SQLite file (WAL). */
export function openDb(file: string): NodeDb {
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  return createDb(raw as Database.Database & import('./db').Sql, (fn) => raw.transaction(fn)()) as NodeDb;
}
