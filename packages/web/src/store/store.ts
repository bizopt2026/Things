import { get, set } from 'idb-keyval';
import { applyOp, emptyReplica, newClock, receive as clockReceive, tick, type Clock, type Op, type Replica } from '@todo/core';

export interface Saved { replica: Replica; pending: Op[]; clock: Clock; seq: number; deviceId: string }
export interface Persist { load(): Promise<Saved | undefined>; save(s: Saved): Promise<void> }
export type OpDraft = Op extends infer O ? (O extends Op ? Omit<O, 'hlc'> : never) : never;

export const idbPersist = (key = 'todo.state'): Persist => ({ load: () => get<Saved>(key), save: (s) => set(key, s) });
export function memoryPersist(): Persist {
  let saved: Saved | undefined;
  return { load: async () => (saved ? structuredClone(saved) : undefined), save: async (s) => { saved = structuredClone(s); } };
}

interface Entry { label: string; forward: OpDraft[]; inverse: OpDraft[] }
const UNDO_LIMIT = 100;

/** Inverse of a draft against the current replica: restores previous field values or deletes a new row. */
function invert(r: Replica, op: OpDraft): OpDraft | null {
  const rows = r.state[op.collection] as unknown as Record<string, unknown>[];
  const existing = rows.find((x) => x.id === op.id);
  if (op.kind === 'del') return existing ? { kind: 'put', collection: op.collection, id: op.id, fields: { ...existing } } : null;
  if (!existing) return { kind: 'del', collection: op.collection, id: op.id };
  const fields: Record<string, unknown> = {};
  for (const f of Object.keys(op.fields)) fields[f] = existing[f] === undefined ? null : existing[f];
  return { kind: 'put', collection: op.collection, id: op.id, fields };
}

export class Store {
  private listeners = new Set<() => void>();
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  private constructor(private persist: Persist, private now: () => number, private saved: Saved) {}

  static async open(persist: Persist, now: () => number = Date.now): Promise<Store> {
    const saved = (await persist.load()) ?? (() => {
      const deviceId = crypto.randomUUID().slice(0, 8);
      return { replica: emptyReplica(), pending: [], clock: newClock(deviceId), seq: 0, deviceId };
    })();
    return new Store(persist, now, saved);
  }

  get replica() { return this.saved.replica; }
  get pending() { return this.saved.pending; }
  get seq() { return this.saved.seq; }
  get deviceId() { return this.saved.deviceId; }
  get canUndo() { return this.undoStack.length > 0; }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { for (const fn of this.listeners) fn(); }

  private apply(drafts: OpDraft[]) {
    let { replica, pending, clock } = this.saved;
    for (const d of drafts) {
      let hlc: string;
      [clock, hlc] = tick(clock, this.now());
      const op = { ...d, hlc } as Op;
      replica = applyOp(replica, op);
      pending = [...pending, op];
    }
    this.saved = { ...this.saved, replica, pending, clock };
    this.scheduleSave();
    this.emit();
  }

  commit(drafts: OpDraft[], label: string): void {
    if (!drafts.length) return;
    let r = this.saved.replica;
    const inverse: OpDraft[] = [];
    for (const d of drafts) {
      const inv = invert(r, d);
      if (inv) inverse.unshift(inv);
      r = applyOp(r, { ...d, hlc: 'zzzzzzzzzzzzzzz' } as Op);
    }
    this.undoStack = [...this.undoStack.slice(-UNDO_LIMIT + 1), { label, forward: drafts, inverse }];
    this.redoStack = [];
    this.apply(drafts);
  }

  undo(): string | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.redoStack.push(e);
    this.apply(e.inverse);
    return e.label;
  }

  redo(): string | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.undoStack.push(e);
    this.apply(e.forward);
    return e.label;
  }

  receive(ops: Op[], seq: number): void {
    let { replica, clock } = this.saved;
    for (const op of ops) { clock = clockReceive(clock, op.hlc, this.now()); replica = applyOp(replica, op); }
    this.saved = { ...this.saved, replica, clock, seq: Math.max(this.saved.seq, seq) };
    this.scheduleSave();
    this.emit();
  }

  acked(count: number): void {
    this.saved = { ...this.saved, pending: this.saved.pending.slice(count) };
    this.scheduleSave();
  }

  /** Replace everything (first sync of a new device from /api/state). */
  reset(replica: Replica, seq: number): void {
    this.saved = { ...this.saved, replica, seq, pending: [] };
    this.undoStack = []; this.redoStack = [];
    this.scheduleSave();
    this.emit();
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flush(); }, 50);
  }

  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    const snapshot = this.saved;
    this.saving = this.saving.then(() => this.persist.save(snapshot));
    return this.saving;
  }
}
