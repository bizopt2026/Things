import { toZoned, type Wanted, type ZonedStr } from '@todo/core';
import type { Db } from '../db';
import { GraphNotFound, type GraphClient } from './graph';

export { wantedBusy, type Wanted } from '@todo/core';

interface Row { source_key: string; graph_id: string; start: string; end: string; subject: string; user_deleted: number }
/** Rows older than this past `keepBefore` are forgotten (beyond the import window, so ICS cannot see them either). */
const FORGET_AFTER_MS = 8 * 24 * 3600_000;

const utc = (z: ZonedStr) => toZoned(z).withTimeZone('UTC').toPlainDateTime().toString({ smallestUnit: 'second' });

/**
 * Make Outlook match `wanted`: create missing busy events, move changed ones, delete ones no longer wanted.
 * An event the user deleted in Outlook (404) is remembered and never recreated.
 */
export async function reconcileBusy(db: Db, graph: GraphClient, wanted: Wanted[], subject: string, keepBefore = -Infinity) {
  const rows = new Map((db.raw.prepare('select * from outlook_busy').all() as Row[]).map((r) => [r.source_key, r]));
  const res = { created: 0, updated: 0, deleted: 0 };
  const forgetDeleted = db.raw.prepare('update outlook_busy set user_deleted = 1 where source_key = ?');
  for (const w of wanted) {
    const body = { subject, start: utc(w.start), end: utc(w.end) };
    const row = rows.get(w.key); rows.delete(w.key);
    if (row?.user_deleted) continue;
    if (!row) {
      const { id } = await graph.createEvent(body);
      const ins = db.raw.prepare('insert into outlook_busy (source_key, graph_id, start, end, subject, user_deleted) values (?, ?, ?, ?, ?, 0) on conflict(source_key) do nothing')
        .run(w.key, id, w.start, w.end, subject);
      if (!ins.changes) { await graph.deleteEvent(id).catch(() => {}); continue; } // someone else recorded it first: drop ours
      res.created++;
    } else if (row.start !== w.start || row.end !== w.end || row.subject !== subject) {
      try {
        await graph.updateEvent(row.graph_id, body);
        db.raw.prepare('update outlook_busy set start = ?, end = ?, subject = ? where source_key = ?').run(w.start, w.end, subject, w.key);
        res.updated++;
      } catch (e) { if (e instanceof GraphNotFound) forgetDeleted.run(w.key); else throw e; }
    }
  }
  for (const row of rows.values()) { // no longer wanted
    const ended = toZoned(row.end as ZonedStr).epochMilliseconds;
    if (ended < keepBefore) { // past busy time stays in Outlook; forget the row once it is beyond the import window
      if (ended < keepBefore - FORGET_AFTER_MS) db.raw.prepare('delete from outlook_busy where source_key = ?').run(row.source_key);
      continue;
    }
    if (!row.user_deleted) {
      try { await graph.deleteEvent(row.graph_id); res.deleted++; } catch (e) { if (!(e instanceof GraphNotFound)) throw e; }
    }
    db.raw.prepare('delete from outlook_busy where source_key = ?').run(row.source_key);
  }
  return res;
}
