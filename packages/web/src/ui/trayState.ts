import { useSyncExternalStore } from 'react';

/** A touch drag in progress (long-press on a row), and which drop tray slot is under the finger. */
export interface TrayDrag { id: string; over: string | null }
let current: TrayDrag | null = null;
const subs = new Set<() => void>();
const set = (v: TrayDrag | null) => { current = v; subs.forEach((f) => f()); };
export const startTray = (id: string) => set({ id, over: null });
export const overTray = (over: string | null) => { if (current && current.over !== over) set({ ...current, over }); };
export const endTray = () => { if (current) set(null); };
export const useTray = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current);

/** The tray slot under a point, if any. */
export const trayTarget = (x: number, y: number): string | null =>
  (document.elementsFromPoint(x, y).find((el) => el instanceof HTMLElement && el.dataset.tray) as HTMLElement | undefined)?.dataset.tray ?? null;
/** Fired when a touch-dragged row is let go over a tray slot; the tray carries out the move. */
export const TRAY_DROP = 'todo:tray-drop';
