import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { emptyReplica, type State, type Todo } from '@todo/core';
import { alertsToShow, isQuickWindow, platformOf, startDesktopAlerts } from '../src/sync/desktopAlerts';

const state = (p: Partial<State>): State => ({ ...emptyReplica().state, ...p });
const todo = (reminder: string): Todo => ({ ...(emptyReplica().state.todos[0] ?? {}), id: 't1', title: '약 먹기', status: 'open', reminders: [reminder] } as unknown as Todo);
const ms = (s: string) => Date.parse(s);
const Z = 'Asia/Seoul';
const R = '2026-12-09T10:00:00+09:00[Asia/Seoul]';

describe('platformOf', () => {
  test('platformOf recognises Windows, iPhone and others', () => {
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('windows');
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari')).toBe('ios');
    expect(platformOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Linux; Android 14) Chrome/120')).toBe('other');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('other');
  });
});

describe('isQuickWindow', () => {
  test('only the Windows quick entry window (/add?close=1) counts', () => {
    expect(isQuickWindow('https://t.example/add?close=1')).toBe(true);
    expect(isQuickWindow('https://t.example/add?close=1&url=https%3A%2F%2Fa.b')).toBe(true);
    expect(isQuickWindow('https://t.example/add?title=x')).toBe(false);
    expect(isQuickWindow('https://t.example/today')).toBe(false);
  });
});

describe('alertsToShow', () => {
  const s = state({ todos: [todo(R)] });
  test('alertsToShow skips keys already shown', () => {
    const at = ms('2026-12-09T01:00:30Z');
    const first = alertsToShow(s, at - 60_000, at, new Set(), Z);
    expect(first).toHaveLength(1);
    expect(alertsToShow(s, at - 60_000, at, new Set([first[0]!.key]), Z)).toEqual([]);
  });
  test('alertsToShow catches a reminder that synced in 10 minutes late', () => {
    const late = ms('2026-12-09T01:10:00Z');
    expect(alertsToShow(s, late - 60_000, late, new Set(), Z)).toHaveLength(1);
    const tooLate = ms('2026-12-09T01:16:00Z');
    expect(alertsToShow(s, tooLate - 60_000, tooLate, new Set(), Z)).toEqual([]);
  });
});

describe('startDesktopAlerts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  test('startDesktopAlerts invokes notify once per alert across two ticks', async () => {
    vi.setSystemTime(ms('2026-12-09T00:59:40Z'));
    const store = { replica: { state: state({ todos: [todo(R)] }) } } as never;
    const invoke = vi.fn().mockResolvedValue(undefined);
    const fetchFn = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchFn);
    const stop = startDesktopAlerts(store, { server: 'https://s', token: 'tok', deviceId: 'd' }, invoke);
    expect(fetchFn).toHaveBeenCalledWith('https://s/api/notify/desktop', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ on: true }) }));
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('notify', { title: '약 먹기', body: '리마인더', url: '/todo/t1' });
    expect(Object.keys(JSON.parse(localStorage.getItem('todo.desktopAlerts.shown')!))).toEqual(['r:t1:' + R]);
    stop();
  });

  const conn = { server: 'https://s', token: 'tok', deviceId: 'd' };
  const mk = () => ({ replica: { state: state({ todos: [todo(R)] }) } }) as never;

  test('a failed notify is retried next tick', async () => {
    vi.setSystemTime(ms('2026-12-09T00:59:40Z'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    const invoke = vi.fn().mockRejectedValueOnce(new Error('shell busy')).mockResolvedValue(undefined);
    const stop = startDesktopAlerts(mk(), conn, invoke);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(invoke).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(invoke).toHaveBeenCalledTimes(2);
    stop();
  });

  test('shown keys survive a restart of startDesktopAlerts', async () => {
    vi.setSystemTime(ms('2026-12-09T00:59:40Z'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    const invoke = vi.fn().mockResolvedValue(undefined);
    const stop = startDesktopAlerts(mk(), conn, invoke);
    await vi.advanceTimersByTimeAsync(60_000);
    stop();
    const stop2 = startDesktopAlerts(mk(), conn, invoke);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(invoke).toHaveBeenCalledTimes(1);
    stop2();
  });

  test('registration is retried until the server accepts it', async () => {
    vi.setSystemTime(ms('2026-12-09T00:00:00Z'));
    const fetchFn = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchFn);
    const stop = startDesktopAlerts(mk(), conn, vi.fn().mockResolvedValue(undefined));
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    stop();
  });
});
