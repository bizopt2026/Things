/** Hybrid logical clock stamp "MMMMMMMMMMMMMMM-CCCCC-device"; string order = causal/time order. */
export type Hlc = string;
export interface Clock { ms: number; counter: number; device: string }

const fmt = (c: Clock): Hlc => `${String(c.ms).padStart(15, '0')}-${String(c.counter).padStart(5, '0')}-${c.device}`;
const parse = (h: Hlc) => { const [ms, counter] = h.split('-'); return { ms: Number(ms), counter: Number(counter) }; };

export const newClock = (device: string): Clock => ({ ms: 0, counter: 0, device });

export function tick(c: Clock, nowMs: number): [Clock, Hlc] {
  const next = nowMs > c.ms ? { ...c, ms: nowMs, counter: 0 } : { ...c, counter: c.counter + 1 };
  return [next, fmt(next)];
}

export function receive(c: Clock, remote: Hlc, nowMs: number): Clock {
  const r = parse(remote);
  const ms = Math.max(c.ms, r.ms, nowMs);
  const counter = ms === c.ms && ms === r.ms ? Math.max(c.counter, r.counter) + 1
    : ms === c.ms ? c.counter + 1 : ms === r.ms ? r.counter + 1 : 0;
  return { ...c, ms, counter };
}

export const HLC_PATTERN = /^\d{15}-\d{5}-[A-Za-z0-9_-]{1,64}$/;
export const isHlc = (h: unknown): h is Hlc => typeof h === 'string' && HLC_PATTERN.test(h);

/** Smallest valid HLC at `ms` ('-' sorts below every other device-id character), so `deleted < hlcFloor(ms)` means "stamped before ms". */
export const hlcFloor = (ms: number): Hlc => `${String(Math.max(0, Math.floor(ms))).padStart(15, '0')}-00000--`;
