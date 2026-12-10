import { useSyncExternalStore } from 'react';
import { desktopInvoke } from './desktopOutlook';

/**
 * Versions: the screen (this web build) and, inside the Windows app, the app itself. The app asks its saved server
 * for a newer installer and installs it when the button is pressed (see apps/windows/src-tauri/src/update.rs).
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type ChannelCtor = new () => { onmessage: (m: unknown) => void };
export interface Progress { received: number; total: number | null }

export type ShellUpdate =
  /** Not the Windows app. */ | { kind: 'none' }
  /** A Windows app from before the update button (0.1.x): it needs one more manual install. */ | { kind: 'old' }
  | { kind: 'checking'; current: string }
  | { kind: 'latest'; current: string }
  | { kind: 'failed'; current: string; error: string }
  | { kind: 'available'; current: string; version: string; notes: string; date: string | null }
  | { kind: 'installing'; current: string; version: string; notes: string; date: string | null; received: number; total: number | null; error?: string };

export const CHECK_EVERY_MS = 24 * 60 * 60_000;
const CHECK_FAILED = '업데이트를 확인하지 못했습니다';

const text = (e: unknown, fallback: string) => (typeof e === 'string' && e ? e : e instanceof Error && e.message ? e.message : fallback);

function channelCtor(): ChannelCtor | undefined {
  return (globalThis as { __TAURI__?: { core?: { Channel?: ChannelCtor } } }).__TAURI__?.core?.Channel;
}

export async function checkShellUpdate(invoke: Invoke | null = desktopInvoke()): Promise<ShellUpdate> {
  if (!invoke) return { kind: 'none' };
  let current: string;
  try { current = String(await invoke('shell_version')); } catch (e) {
    // The shell's own refusals are in Korean (page is not the saved server); anything else means the command
    // does not exist, which is a shell from before the update button.
    const why = text(e, '');
    return /[가-힣]/.test(why) ? { kind: 'failed', current: '', error: why } : { kind: 'old' };
  }
  try {
    const r = (await invoke('update_check')) as { current?: string; available?: { version?: unknown; notes?: unknown; date?: unknown } | null } | null;
    if (!r || typeof r !== 'object') return { kind: 'failed', current, error: CHECK_FAILED };
    const a = r.available;
    if (!a || typeof a.version !== 'string' || !a.version) return { kind: 'latest', current };
    return { kind: 'available', current, version: a.version, notes: typeof a.notes === 'string' ? a.notes : '', date: typeof a.date === 'string' ? a.date : null };
  } catch (e) {
    return { kind: 'failed', current, error: text(e, CHECK_FAILED) };
  }
}

/** Installs the newest version. The app closes itself when the installer starts, so a return value is an error text. */
export async function installShellUpdate(onProgress: (p: Progress) => void, invoke: Invoke | null = desktopInvoke(), Channel: ChannelCtor | undefined = channelCtor()): Promise<string> {
  if (!invoke) return 'Windows 앱에서만 업데이트합니다';
  try {
    const args: Record<string, unknown> = {};
    if (Channel) {
      const ch = new Channel();
      ch.onmessage = (m) => {
        const p = m as Partial<Progress> | null;
        if (p && typeof p.received === 'number') onProgress({ received: p.received, total: typeof p.total === 'number' ? p.total : null });
      };
      args.onProgress = ch;
    }
    await invoke('update_install', args);
    return '업데이트하지 못했습니다';
  } catch (e) {
    return text(e, '업데이트하지 못했습니다');
  }
}

const mb = (n: number) => (n / 1_048_576).toFixed(1);
export function progressText(received: number, total: number | null): string {
  if (!total || total < received) return `${mb(received)}MB`;
  return `${mb(received)} / ${mb(total)}MB (${Math.floor((received / total) * 100)}%)`;
}

export interface Build { version: string; commit: string; built: string }
export const BUILD: Build = {
  version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
  commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '',
  built: typeof __APP_BUILT__ === 'string' ? __APP_BUILT__ : '',
};
/** "0.1.0 · abc1234 · 2026-12-10": package version, commit and build day of the screen. */
export function screenVersion(b: Build = BUILD): string {
  return [b.version, b.commit.slice(0, 7), b.built.slice(0, 10)].filter(Boolean).join(' · ');
}

// One state for the settings row and the dot on the settings link.
let state: ShellUpdate = { kind: 'none' };
const listeners = new Set<() => void>();
const set = (s: ShellUpdate) => { state = s; listeners.forEach((l) => l()); };
let running: Promise<void> | null = null;

/** Asks the shell again. A check already running is shared; nothing happens while an install is running. */
export function refreshShellUpdate(): Promise<void> {
  if (state.kind === 'installing' && !state.error) return Promise.resolve();
  if (running) return running;
  if ('current' in state) set({ kind: 'checking', current: state.current });
  running = checkShellUpdate().then(set).finally(() => { running = null; });
  return running;
}

export async function runShellUpdate(): Promise<void> {
  if (state.kind !== 'available' && !(state.kind === 'installing' && state.error)) return;
  const base = { current: state.current, version: state.version, notes: state.notes, date: state.date };
  set({ kind: 'installing', ...base, received: 0, total: null });
  const error = await installShellUpdate((p) => { if (state.kind === 'installing') set({ ...state, ...p }); });
  set({ kind: 'installing', ...base, received: 0, total: null, error });
}

/** Checks now and once a day. Only inside the Windows app's main window. */
export function startShellUpdateWatch(): () => void {
  if (!desktopInvoke()) return () => {};
  void refreshShellUpdate();
  const timer = setInterval(() => void refreshShellUpdate(), CHECK_EVERY_MS);
  return () => clearInterval(timer);
}

export function useShellUpdate(): ShellUpdate {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}
/** A newer Windows app is waiting (the dot on the settings link). */
export const hasShellUpdate = (s: ShellUpdate) => s.kind === 'available' || s.kind === 'installing';
