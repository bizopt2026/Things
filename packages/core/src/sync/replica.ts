import type { State } from '../model';
import type { Hlc } from './hlc';

export type Collection = 'areas' | 'projects' | 'headings' | 'todos' | 'tags' | 'events' | 'blocks' | 'external';
export const COLLECTIONS: Collection[] = ['areas', 'projects', 'headings', 'todos', 'tags', 'events', 'blocks', 'external'];
export type Op =
  | { kind: 'put'; collection: Collection; id: string; fields: Record<string, unknown>; hlc: Hlc }
  | { kind: 'del'; collection: Collection; id: string; hlc: Hlc };
export interface Meta { fields: Record<string, Hlc>; deleted?: Hlc }
export interface Replica { state: State; meta: Record<string, Meta> }

export const emptyReplica = (): Replica => ({
  state: { areas: [], projects: [], headings: [], todos: [], tags: [], events: [], blocks: [], external: [] },
  meta: {},
});

type Row = { id: string } & Record<string, unknown>;

/** Applies ops in one pass: copies each touched collection once, so replay is linear in the op count. */
export function applyOps(r: Replica, ops: Op[]): Replica {
  if (!ops.length) return r;
  const meta: Record<string, Meta> = { ...r.meta };
  const cols = new Map<Collection, Map<string, Row>>();
  const col = (c: Collection) => {
    let m = cols.get(c);
    if (!m) { m = new Map((r.state[c] as unknown as Row[]).map((x) => [x.id, x])); cols.set(c, m); }
    return m;
  };
  for (const op of ops) {
    const key = `${op.collection}:${op.id}`;
    const prev: Meta = meta[key] ?? { fields: {} };
    if (op.kind === 'del') {
      if (prev.deleted && prev.deleted >= op.hlc) continue;
      col(op.collection).delete(op.id);
      meta[key] = { ...prev, deleted: op.hlc };
      continue;
    }
    if (prev.deleted) continue;
    const rows = col(op.collection);
    const row: Row = { ...(rows.get(op.id) ?? {}), id: op.id };
    const fields = { ...prev.fields };
    let changed = false;
    for (const [f, v] of Object.entries(op.fields)) {
      if (f === 'id') continue;
      const cur = fields[f];
      if (cur !== undefined && cur >= op.hlc) continue;
      fields[f] = op.hlc;
      if (v === undefined || v === null) delete row[f]; else row[f] = v;
      changed = true;
    }
    if (!changed && rows.has(op.id)) continue;
    rows.set(op.id, row);
    meta[key] = { fields };
  }
  const state = { ...r.state };
  for (const [c, m] of cols)
    (state as Record<Collection, unknown>)[c] = [...m.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { state, meta };
}

export const applyOp = (r: Replica, op: Op): Replica => applyOps(r, [op]);

/** State-based merge of two replicas (same op history semantics as applyOps): newest field stamp wins, tombstones win. */
export function mergeReplicas(a: Replica, b: Replica): Replica {
  const meta: Record<string, Meta> = { ...a.meta };
  const cols = new Map<Collection, Map<string, Row>>();
  const col = (c: Collection) => {
    let m = cols.get(c);
    if (!m) { m = new Map((a.state[c] as unknown as Row[]).map((x) => [x.id, x])); cols.set(c, m); }
    return m;
  };
  for (const [key, bm] of Object.entries(b.meta)) {
    const am = a.meta[key];
    const i = key.indexOf(':');
    const c = key.slice(0, i) as Collection; const id = key.slice(i + 1);
    if (!COLLECTIONS.includes(c)) continue;
    const deleted = am?.deleted && bm.deleted ? (am.deleted > bm.deleted ? am.deleted : bm.deleted) : am?.deleted ?? bm.deleted;
    const fields: Record<string, Hlc> = { ...(am?.fields ?? {}) };
    const bRow = (b.state[c] as unknown as Row[]).find((x) => x.id === id);
    const row: Row = { ...(col(c).get(id) ?? {}), id };
    let changed = false;
    for (const [f, h] of Object.entries(bm.fields)) {
      if (fields[f] !== undefined && fields[f]! >= h) continue;
      fields[f] = h; changed = true;
      const v = bRow?.[f];
      if (v === undefined || v === null) delete row[f]; else row[f] = v;
    }
    if (deleted) { col(c).delete(id); meta[key] = { fields, deleted }; continue; }
    if (!changed && am) continue;
    col(c).set(id, row);
    meta[key] = { fields };
  }
  const state = { ...a.state };
  for (const [c, m] of cols)
    (state as Record<Collection, unknown>)[c] = [...m.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { state, meta };
}

export const CLIENT_TOMBSTONE_DAYS = 30, SERVER_TOMBSTONE_DAYS = 60;

/** Forgets tombstones stamped before `before`. Returns the same replica when nothing qualifies. */
export function pruneTombstones(r: Replica, before: Hlc): Replica {
  let meta: Record<string, Meta> | undefined;
  for (const [key, m] of Object.entries(r.meta)) {
    if (m.deleted === undefined || m.deleted >= before) continue;
    meta ??= { ...r.meta };
    delete meta[key];
  }
  return meta ? { state: r.state, meta } : r;
}
