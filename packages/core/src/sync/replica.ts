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

export function applyOp(r: Replica, op: Op): Replica {
  const key = `${op.collection}:${op.id}`;
  const prev: Meta = r.meta[key] ?? { fields: {} };
  const rows = r.state[op.collection] as unknown as Row[];
  if (op.kind === 'del') {
    if (prev.deleted && prev.deleted >= op.hlc) return r;
    return {
      state: { ...r.state, [op.collection]: rows.filter((x) => x.id !== op.id) },
      meta: { ...r.meta, [key]: { ...prev, deleted: op.hlc } },
    };
  }
  if (prev.deleted) return r;
  const existing = rows.find((x) => x.id === op.id);
  const row: Row = { ...(existing ?? {}), id: op.id };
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
  if (!changed && existing) return r;
  const next = [...rows.filter((x) => x.id !== op.id), row].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { state: { ...r.state, [op.collection]: next }, meta: { ...r.meta, [key]: { fields } } };
}

export const applyOps = (r: Replica, ops: Op[]): Replica => ops.reduce(applyOp, r);
