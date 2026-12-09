import { createHash } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { newClock, tick, type Collection, type ExternalEvent, type Op } from '@todo/core';
import type { Hub } from '../hub';
import type { GraphEvent } from './graph';

const SERVER = 'server';
let clock = newClock(SERVER);
/** Server-originated ops (Outlook import) with a monotonic server HLC. */
export type Draft = { kind: 'put'; collection: Collection; id: string; fields: Record<string, unknown> } | { kind: 'del'; collection: Collection; id: string };
export function serverOps(drafts: Draft[], now: number): Op[] {
  return drafts.map((d) => { let hlc; [clock, hlc] = tick(clock, now); return { ...d, hlc } as Op; });
}

/** Graph calendarView row → ExternalEvent in `zone` (times arrive in UTC; all-day events are floating dates). */
export function fromGraph(g: GraphEvent, zone: string): Omit<ExternalEvent, 'id'> {
  const t = (s: string) => Temporal.Instant.from(`${s.replace(/(\.\d{3})\d*$/, '$1')}Z`).toZonedDateTimeISO(zone);
  const day = (s: string) => Temporal.PlainDate.from(s.slice(0, 10)).toZonedDateTime({ timeZone: zone });
  const allDay = !!g.isAllDay;
  const start = allDay ? day(g.start.dateTime) : t(g.start.dateTime), end = allDay ? day(g.end.dateTime) : t(g.end.dateTime);
  const loc = g.location?.displayName?.trim();
  return { title: g.subject?.trim() || '(제목 없음)', start: start.toString(), end: end.toString(), allDay, ...(loc ? { location: loc } : {}) };
}

export type ExternalSource = 'o:' | 'k:';
/**
 * Replace this source's (`prefix`) rows of the `external` collection with `events` (source ids → stable row ids).
 * A source event that vanished and came back gets a fresh row id, since deleted ids stay tombstoned.
 */
export function importExternal(hub: Hub, events: (Omit<ExternalEvent, 'id'> & { sourceId: string })[], now: number, prefix: ExternalSource = 'o:'): number {
  const r = hub.replica();
  const current = new Map(r.state.external.filter((e) => e.id.startsWith(prefix)).map((e) => [e.id, e]));
  // A live row keeps its id even if an older id's tombstone was since compacted away (`base` free again while it lives at `base~1`).
  const liveByBase = new Map([...current.keys()].map((id) => [id.replace(/~\d+$/, ''), id]));
  const rowId = (src: string) => {
    const base = prefix + createHash('sha1').update(src).digest('hex').slice(0, 20);
    const live = liveByBase.get(base);
    if (live) return live;
    for (let n = 0; ; n++) { const id = n ? `${base}~${n}` : base; if (!r.meta[`external:${id}`]?.deleted) return id; }
  };
  const drafts: Draft[] = [];
  const keep = new Set<string>();
  for (const { sourceId, ...e } of events) {
    const id = rowId(sourceId); keep.add(id);
    const cur = current.get(id);
    const fields: Record<string, unknown> = {};
    for (const k of ['title', 'start', 'end', 'allDay', 'location'] as const) {
      const v = e[k] ?? null;
      if (!cur || (cur[k] ?? null) !== v) fields[k] = v;
    }
    if (!cur || Object.keys(fields).length) drafts.push({ kind: 'put', collection: 'external', id, fields: cur ? fields : { ...e, id } });
  }
  for (const id of current.keys()) if (!keep.has(id)) drafts.push({ kind: 'del', collection: 'external', id });
  if (drafts.length) hub.append(SERVER, serverOps(drafts, now));
  return drafts.length;
}
