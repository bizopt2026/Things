import { useSyncExternalStore } from 'react';
import type { State, Todo } from '@todo/core';
import type { Store } from '../store/store';

/**
 * 솔박스 메모함: every to-do of the work area (업무 by default) is sent to the person's SolBox memo box, and sent again
 * when it changes; a to-do that is deleted or moved out of the area is sent as removed. SolBox runs inside the company
 * network, which the 띵즈 server cannot reach, so the app on the company PC sends it (POST /api/thingz/memos with the
 * person's 연결 열쇠). Settings and what was sent are per device (localStorage): only the company PC is set up.
 */
export interface SolboxSettings { url: string; key: string; areaId?: string }
export interface SolboxStatus { lastOk: number | null; sent: number; error: string | null; running: boolean }
export interface MemoItem {
  id: string; title: string; notes: string; area: string; project: string; status: Todo['status'];
  completedAt?: string; checklist: { title: string; done: boolean }[]; links: { url: string; title: string }[];
}
export type Outgoing = MemoItem | { id: string; removed: true };

const KEY = 'todo.solbox';
const SENT_KEY = 'todo.solbox.sent';
const STATUS_KEY = 'todo.solbox.status';
export const DEFAULT_AREA_TITLE = '업무';
export const BATCH = 200;
const DEBOUNCE_MS = 3_000;
const EVERY_MS = 5 * 60_000;

const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export function loadSolbox(): SolboxSettings | null {
  const s = read<SolboxSettings | null>(KEY, null);
  return s && typeof s.url === 'string' && s.url && typeof s.key === 'string' && s.key ? s : null;
}
/** Saving new settings forgets what was sent, so everything goes to the (possibly new) memo box again. */
export function saveSolbox(s: SolboxSettings | null) {
  write(KEY, s); write(SENT_KEY, null); setStatus({ lastOk: null, sent: 0, error: null });
  kick();
}

/** `https://solbox:8443/` → `https://solbox:8443`; a bare host gets https://. Returns null for anything but http(s). */
export function normalizeSolboxUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch { return null; }
}

/** The chosen work area, or (when none was chosen or it was deleted) the live area titled 업무. */
export function workAreaId(s: State, settings: Pick<SolboxSettings, 'areaId'> | null): string | undefined {
  const live = s.areas.filter((a) => !a.trashedAt);
  if (settings?.areaId && live.some((a) => a.id === settings.areaId)) return settings.areaId;
  return live.find((a) => a.title.trim() === DEFAULT_AREA_TITLE)?.id;
}

/** In the area itself, or in a project of that area. */
export function inArea(t: Todo, s: State, areaId: string): boolean {
  if (t.location.kind === 'area') return t.location.areaId === areaId;
  if (t.location.kind === 'project') { const { projectId } = t.location; return s.projects.find((p) => p.id === projectId)?.areaId === areaId; }
  return false;
}

/** What SolBox should hold: every live to-do of the work area. */
export function memoItems(s: State, areaId: string | undefined): MemoItem[] {
  if (!areaId) return [];
  const area = s.areas.find((a) => a.id === areaId)?.title ?? '';
  return s.todos.filter((t) => !t.trashedAt && inArea(t, s, areaId)).map((t) => {
    const project = t.location.kind === 'project' ? s.projects.find((p) => p.id === (t.location as { projectId: string }).projectId)?.title ?? '' : '';
    return {
      id: t.id, title: t.title, notes: t.notes, area, project, status: t.status, ...(t.completedAt ? { completedAt: t.completedAt } : {}),
      checklist: t.checklist.map((c) => ({ title: c.title, done: c.done })), links: t.links.map((l) => ({ url: l.url, title: l.title })),
    };
  });
}

/** What to send: new or changed items, and removals for items sent before that are gone now. `sent` maps id → what was sent. */
export function outgoing(items: MemoItem[], sent: Record<string, string>): { send: Outgoing[]; sigs: Record<string, string | null> } {
  const send: Outgoing[] = []; const sigs: Record<string, string | null> = {};
  const live = new Set<string>();
  for (const it of items) {
    live.add(it.id);
    const sig = JSON.stringify(it);
    if (sent[it.id] !== sig) { send.push(it); sigs[it.id] = sig; }
  }
  for (const id of Object.keys(sent)) if (!live.has(id)) { send.push({ id, removed: true }); sigs[id] = null; }
  return { send, sigs };
}

// ---------- status (for the settings section) ----------

let status: SolboxStatus = { lastOk: null, sent: 0, error: null, ...read<Partial<SolboxStatus>>(STATUS_KEY, {}), running: false };
const listeners = new Set<() => void>();
function setStatus(p: Partial<SolboxStatus>) {
  status = { ...status, ...p };
  const { running: _r, ...saved } = status; write(STATUS_KEY, saved);
  for (const f of listeners) f();
}
export const useSolboxStatus = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => status);

function errorText(e: unknown, res?: Response, body?: { error?: string }): string {
  if (res?.status === 401) return '연결 열쇠가 맞지 않아요. 솔박스 내 정보 › 띵즈 연결에서 새 열쇠를 만들어 넣어 주세요.';
  if (res) return body?.error || `솔박스가 받지 않았어요 (${res.status}).`;
  void e;
  return '솔박스에 닿지 못했어요. 솔박스 주소, 회사 네트워크, 브라우저의 내부망 접근 허용을 확인해 주세요.';
}

/** "연결 확인": whose memo box the key opens. */
export async function checkSolbox(s: SolboxSettings, f: typeof fetch = fetch): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  let res: Response | undefined;
  try {
    res = await f(`${s.url}/api/thingz/ping`, { headers: { authorization: `Bearer ${s.key}` }, cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as { name?: string; error?: string };
    return res.ok ? { ok: true, name: body.name ?? '' } : { ok: false, error: errorText(null, res, body) };
  } catch (e) { return { ok: false, error: errorText(e, res) }; }
}

/** Send what changed, in batches. Returns how many items went out (0 when there was nothing to send or it failed). */
export async function pushOnce(state: State, f: typeof fetch = fetch): Promise<number> {
  const settings = loadSolbox();
  if (!settings) return 0;
  const sent = read<Record<string, string>>(SENT_KEY, {});
  const { send, sigs } = outgoing(memoItems(state, workAreaId(state, settings)), sent);
  if (!send.length) { setStatus({ error: null }); return 0; }
  let done = 0;
  for (let i = 0; i < send.length; i += BATCH) {
    const batch = send.slice(i, i + BATCH);
    let res: Response | undefined;
    try {
      res = await f(`${settings.url}/api/thingz/memos`, {
        method: 'POST', cache: 'no-store',
        headers: { authorization: `Bearer ${settings.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ items: batch }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch (e) {
      const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : undefined;
      write(SENT_KEY, sent);
      setStatus({ error: errorText(e, res, body) });
      return done;
    }
    for (const it of batch) { const sig = sigs[it.id]; if (sig == null) delete sent[it.id]; else sent[it.id] = sig; }
    done += batch.length;
  }
  write(SENT_KEY, sent);
  setStatus({ error: null, lastOk: Date.now(), sent: status.sent + done });
  return done;
}

// ---------- running in the app ----------

let kick: () => void = () => {};
/** Send now (settings saved, or the "지금 보내기" button). */
export const sendSolboxNow = () => kick();

export function startSolboxSync(store: Store) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let again = false;
  const run = async () => {
    if (status.running) { again = true; return; }
    if (!loadSolbox()) return;
    setStatus({ running: true });
    try { await pushOnce(store.replica.state); } finally { setStatus({ running: false }); }
    if (again) { again = false; void run(); }
  };
  kick = () => { clearTimeout(timer); void run(); };
  store.subscribe(() => { clearTimeout(timer); timer = setTimeout(() => void run(), DEBOUNCE_MS); });
  setInterval(() => void run(), EVERY_MS);
  void run();
}
