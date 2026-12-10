import { get, setMany } from 'idb-keyval';
import { Temporal } from '@js-temporal/polyfill';
import { applyOp, applyOps, CLIENT_TOMBSTONE_DAYS, emptyReplica, hlcFloor, mergeReplicas, newClock, pruneTombstones, receive as clockReceive, tick, type Clock, type Collection, type Op, type Replica } from '@todo/core';

/**
 * `epoch` is the server's sync epoch last seen. `base` counts rebases: a save with a higher `base` replaced the replica
 * with the server's, so tabs adopt it instead of merging an older replica (which may hold rows the server forgot) back in.
 */
export interface Saved { replica: Replica; pending: Op[]; clock: Clock; seq: number; deviceId: string; epoch?: string; base?: number }
/**
 * `channel` names a BroadcastChannel other tabs on the same storage listen on; `lock` runs a load-then-save
 * exclusively across every tab on the same storage. `version` cheaply reads a token that every `save` replaces (and
 * returns): a store that wrote the token it reads back knows the disk holds its own last save and skips loading it.
 */
export interface Persist {
  load(): Promise<Saved | undefined>; save(s: Saved): Promise<string | void>; channel?: string; lock?<T>(fn: () => Promise<T>): Promise<T>;
  version?(): Promise<string | undefined>;
}
export type OpDraft = Op extends infer O ? (O extends Op ? Omit<O, 'hlc'> : never) : never;

/** In-process exclusive section (one chain per storage), used where Web Locks are missing. */
function chainLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => { const run = tail.catch(() => {}).then(fn); tail = run; return run; };
}
export const idbPersist = (key = 'todo.state'): Persist => {
  const local = chainLock();
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  const versionKey = `${key}.version`;
  return {
    load: () => get<Saved>(key), channel: key,
    // One transaction: the token never names a state it was not written with.
    save: async (s) => { const v = crypto.randomUUID(); await setMany([[key, s], [versionKey, v]]); return v; },
    version: () => get<string>(versionKey),
    lock: <T,>(fn: () => Promise<T>) => (locks ? (locks.request(key, fn) as Promise<T>) : local(fn)),
  };
};
export function memoryPersist(): Persist {
  let saved: Saved | undefined;
  let version = 0;
  return {
    load: async () => (saved ? structuredClone(saved) : undefined),
    save: async (s) => { saved = structuredClone(s); return String(++version); },
    version: async () => (saved ? String(version) : undefined), lock: chainLock(),
  };
}

/** Entries whose inverse deletes a row cannot be redone (tombstones win), so they skip the redo stack. */
interface Entry { label: string; forward: OpDraft[]; inverse: OpDraft[]; redoable: boolean }
const UNDO_LIMIT = 100;
/** Rows that soft-delete via trashedAt: undoing their creation trashes them, so redo can revive them. */
const SOFT: Collection[] = ['todos', 'events', 'blocks'];
const DAY_MS = 86_400_000;
const nowZoned = () => Temporal.Now.zonedDateTimeISO().toString({ smallestUnit: 'second' });

/** Inverse of a put against the current replica: restores previous field values, or removes a new row. */
function invert(r: Replica, op: OpDraft & { kind: 'put' }): OpDraft {
  const rows = r.state[op.collection] as unknown as Record<string, unknown>[];
  const existing = rows.find((x) => x.id === op.id);
  if (!existing) return SOFT.includes(op.collection)
    ? { kind: 'put', collection: op.collection, id: op.id, fields: { trashedAt: nowZoned() } }
    : { kind: 'del', collection: op.collection, id: op.id };
  const fields: Record<string, unknown> = {};
  for (const f of Object.keys(op.fields)) fields[f] = existing[f] === undefined ? null : existing[f];
  return { kind: 'put', collection: op.collection, id: op.id, fields };
}

/**
 * Unsent ops still worth re-applying on top of `next` (a server replica, or one rebased onto it). An op is dropped when its
 * row is unknown to `next` but `prev` knew it from the server (some stamp there is not one of the pending ops'): the
 * server deleted that row and forgot it, and re-applying the edit would revive a partial row. Rows that only pending ops
 * created (new to-dos) are kept.
 */
function survivingPending(prev: Replica, next: Replica, pending: Op[]): Op[] {
  const mine = new Set(pending.map((o) => o.hlc));
  return pending.filter((o) => {
    const key = `${o.collection}:${o.id}`;
    if (next.meta[key]) return true;
    const old = prev.meta[key];
    if (!old) return true;
    const stamps = [...Object.values(old.fields), ...(old.deleted ? [old.deleted] : [])];
    return stamps.every((h) => mine.has(h));
  });
}

export class Store {
  private listeners = new Set<() => void>();
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  private acks = new Set<string>();
  private channel: BroadcastChannel | null = null;
  /** The disk's version token as of this store's last save: unchanged, the disk holds that save and need not be read. */
  private diskVersion: string | undefined;
  /** Last save failure, if the latest save failed (cleared by the next good one). */
  saveError: unknown = null;
  private constructor(private persist: Persist, private now: () => number, private saved: Saved) {
    if (persist.channel && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(persist.channel);
      this.channel.onmessage = () => { void this.reloadFromDisk(); };
    }
  }

  static async open(persist: Persist, now: () => number = Date.now): Promise<Store> {
    const loaded = (await persist.load()) ?? (() => {
      const deviceId = crypto.randomUUID().slice(0, 8);
      return { replica: emptyReplica(), pending: [], clock: newClock(deviceId), seq: 0, deviceId };
    })();
    // Each open store (tab, window) stamps with its own clock node, so two tabs never mint the same HLC.
    const node = `${loaded.deviceId}-${crypto.randomUUID().slice(0, 4)}`;
    const replica = pruneTombstones(loaded.replica, hlcFloor(now() - CLIENT_TOMBSTONE_DAYS * DAY_MS));
    return new Store(persist, now, { ...loaded, replica, clock: { ...loaded.clock, device: node } });
  }

  get replica() { return this.saved.replica; }
  get pending() { return this.saved.pending; }
  get seq() { return this.saved.seq; }
  get deviceId() { return this.saved.deviceId; }
  get epoch() { return this.saved.epoch; }
  get canUndo() { return this.undoStack.length > 0; }
  /** The entry Ctrl+Z would undo now, and when it was recorded (a toast offers undo only for the action that just ran). */
  get undoTop(): object | undefined { return this.undoStack[this.undoStack.length - 1]; }
  undoPushedAt = 0;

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

  /** Applies drafts as one undo step. A draft that deletes (`del`) is permanent: such a commit is not undoable. */
  commit(drafts: OpDraft[], label: string): void {
    if (!drafts.length) return;
    if (drafts.some((d) => d.kind === 'del')) { this.apply(drafts); return; }
    let r = this.saved.replica;
    const inverse: OpDraft[] = [];
    const forward: OpDraft[] = [];
    for (const d of drafts as (OpDraft & { kind: 'put' })[]) {
      const inv = invert(r, d);
      inverse.unshift(inv);
      // A create revives on redo: its trashedAt is cleared explicitly.
      forward.push(inv.kind === 'put' && 'trashedAt' in inv.fields && !('trashedAt' in d.fields) && !r.state[d.collection].some((x) => x.id === d.id)
        ? { ...d, fields: { ...d.fields, trashedAt: null } } : d);
      r = applyOp(r, { ...d, hlc: 'zzzzzzzzzzzzzzz' } as Op);
    }
    this.undoStack = [...this.undoStack.slice(-UNDO_LIMIT + 1), { label, forward, inverse, redoable: !inverse.some((x) => x.kind === 'del') }];
    this.undoPushedAt = Date.now();
    this.redoStack = [];
    this.apply(drafts);
  }

  undo(): string | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    if (e.redoable) this.redoStack.push(e);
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

  /** The server stored these ops: drop them from pending. */
  acked(ops: Op[]): void {
    const done = new Set(ops.map((o) => o.hlc));
    if (this.acks.size > 10_000) this.acks.clear();
    for (const h of done) this.acks.add(h);
    this.saved = { ...this.saved, pending: this.saved.pending.filter((o) => !done.has(o.hlc)) };
    this.scheduleSave();
  }

  /** Remembers the server's sync epoch (sent back on every sync). */
  setEpoch(epoch: string | undefined): void {
    if (epoch === undefined || epoch === this.saved.epoch) return;
    this.saved = { ...this.saved, epoch };
    this.scheduleSave();
  }

  /**
   * The server can no longer catch this device up from its log: take its replica, re-apply the ops not sent yet on top
   * (they stay pending), and forget undo history (its inverses were computed against the old replica).
   */
  rebase(replica: Replica, seq: number, epoch?: string): void {
    let clock = this.saved.clock;
    let newest = '';
    for (const m of Object.values(replica.meta)) {
      for (const h of Object.values(m.fields)) if (h > newest) newest = h;
      if (m.deleted && m.deleted > newest) newest = m.deleted;
    }
    if (newest) clock = clockReceive(clock, newest, this.now());
    const pending = survivingPending(this.saved.replica, replica, this.saved.pending);
    this.saved = { ...this.saved, replica: this.pruned(applyOps(replica, pending)), pending, seq, clock,
      epoch: epoch ?? this.saved.epoch, base: this.nextBase() };
    this.undoStack = []; this.redoStack = [];
    this.scheduleSave();
    this.emit();
  }

  /** Replace everything (first sync of a new device from /api/state). */
  reset(replica: Replica, seq: number): void {
    this.saved = { ...this.saved, replica, seq, pending: [], base: this.nextBase() };
    this.undoStack = []; this.redoStack = [];
    this.scheduleSave();
    this.emit();
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flush(); }, 50);
  }

  /** Folds another tab's saved work (same device storage) into this store. Returns whether anything changed. */
  private absorb(disk: Saved | undefined): boolean {
    if (!disk) return false;
    // Two tabs opened on empty storage minted different ids; the one on disk wins.
    if (disk.deviceId !== this.saved.deviceId) this.saved = { ...this.saved, deviceId: disk.deviceId };
    const mine = new Set(this.saved.pending.map((o) => o.hlc));
    const extra = disk.pending.filter((o) => !mine.has(o.hlc) && !this.acks.has(o.hlc));
    const myBase = this.saved.base ?? 0, diskBase = disk.base ?? 0;
    if (diskBase > myBase) {
      // Another tab rebased onto the server's replica: adopt it, keeping this tab's unsent ops on top.
      let clock = this.saved.clock;
      for (const o of disk.pending) clock = clockReceive(clock, o.hlc, this.now());
      if (disk.clock.ms > clock.ms) clock = { ...clock, ms: disk.clock.ms, counter: disk.clock.counter + 1 };
      const diskHlcs = new Set(disk.pending.map((o) => o.hlc));
      const own = survivingPending(this.saved.replica, disk.replica, this.saved.pending.filter((o) => !diskHlcs.has(o.hlc)));
      this.saved = { ...this.saved, clock, replica: this.pruned(applyOps(disk.replica, own)), pending: [...disk.pending.filter((o) => !this.acks.has(o.hlc)), ...own],
        seq: disk.seq, epoch: disk.epoch, base: diskBase };
      this.undoStack = []; this.redoStack = [];
      return true;
    }
    if (diskBase < myBase) {
      // This tab rebased after that save: the disk replica is older than the rebase, so only its unsent ops are taken.
      const extraKept = survivingPending(disk.replica, this.saved.replica, extra);
      let clock = this.saved.clock;
      for (const o of extra) clock = clockReceive(clock, o.hlc, this.now());
      this.saved = { ...this.saved, clock, replica: applyOps(this.saved.replica, extraKept), pending: [...this.saved.pending, ...extraKept] };
      return extraKept.length > 0;
    }
    if (!extra.length && disk.seq <= this.saved.seq && disk.clock.ms <= this.saved.clock.ms) return false;
    const advanced = extra.length > 0 || disk.seq > this.saved.seq;
    let clock = this.saved.clock;
    for (const o of extra) clock = clockReceive(clock, o.hlc, this.now());
    if (disk.clock.ms > clock.ms) clock = { ...clock, ms: disk.clock.ms, counter: disk.clock.counter + 1 };
    this.saved = { ...this.saved, clock, replica: this.pruned(mergeReplicas(this.saved.replica, disk.replica)),
      pending: [...this.saved.pending, ...extra], seq: Math.max(this.saved.seq, disk.seq), epoch: this.saved.epoch ?? disk.epoch };
    return advanced;
  }

  /**
   * Forgets tombstones past the device's retention. Called after each sync, since a long-running tab may never reopen
   * the store; otherwise it would ignore a row the server re-creates under an id it pruned. Saves only when something went.
   */
  pruneTombstones(): void {
    const replica = this.pruned(this.saved.replica);
    if (replica === this.saved.replica) return;
    this.saved = { ...this.saved, replica };
    this.scheduleSave();
  }

  /** A rebase generation above any earlier one, even one another tab minted from the same old value. */
  private nextBase(): number { return Math.max((this.saved.base ?? 0) + 1, this.now()); }

  /** Drops tombstones older than the device keeps them (merging another tab's save would bring them back). */
  private pruned(r: Replica): Replica { return pruneTombstones(r, hlcFloor(this.now() - CLIENT_TOMBSTONE_DAYS * DAY_MS)); }

  /** Another tab saved: merge its work in. */
  reloadFromDisk(): Promise<void> {
    this.saving = this.saving.catch(() => {}).then(async () => { if (this.absorb(await this.persist.load())) this.emit(); });
    return this.saving;
  }

  /** Saves now. Merges what other tabs saved first, so tabs never overwrite each other. */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    const exclusive = <T,>(fn: () => Promise<T>) => (this.persist.lock ? this.persist.lock(fn) : fn());
    const run = async () => {
      try {
        const changed = await exclusive(async () => {
          // Reading back the whole state is most of a save's cost: skip it when no other tab saved since this one did.
          const same = this.diskVersion !== undefined && this.persist.version && (await this.persist.version()) === this.diskVersion;
          const c = same ? false : this.absorb(await this.persist.load());
          const v = await this.persist.save(this.saved);
          this.diskVersion = typeof v === 'string' ? v : undefined;
          return c;
        });
        this.saveError = null;
        this.channel?.postMessage('saved');
        if (changed) this.emit();
      } catch (e) {
        this.saveError = e;
        console.error('save failed', e);
        this.emit();
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => { void this.flush(); }, 5_000);
        throw e;
      }
    };
    this.saving = this.saving.catch(() => {}).then(run);
    return this.saving;
  }
}
