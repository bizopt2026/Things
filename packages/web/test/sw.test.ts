import { describe, expect, test, vi } from 'vitest';
import { onNotificationClick, onPush } from '../src/swHandlers';

const waitUntil = () => { const ps: Promise<unknown>[] = []; return { ps, fn: (p: Promise<unknown>) => ps.push(p) }; };

describe('service worker handlers', () => {
  test('push shows a notification with title, body, tag and url data', async () => {
    const showNotification = vi.fn(async () => {});
    const w = waitUntil();
    onPush({ registration: { showNotification } } as never, { data: { json: () => ({ title: '보고서', body: '마감 15:00', tag: 'todo:1', url: '/today' }) }, waitUntil: w.fn } as never);
    await Promise.all(w.ps);
    expect(showNotification).toHaveBeenCalledWith('보고서', expect.objectContaining({ body: '마감 15:00', tag: 'todo:1', data: { url: '/today' } }));
  });

  test('push without a payload still shows something sensible', async () => {
    const showNotification = vi.fn(async () => {});
    const w = waitUntil();
    onPush({ registration: { showNotification } } as never, { data: null, waitUntil: w.fn } as never);
    await Promise.all(w.ps);
    expect(showNotification).toHaveBeenCalledWith('할 일', expect.objectContaining({ data: { url: '/today' } }));
  });

  test('notification click focuses an open window and navigates it', async () => {
    const navigate = vi.fn(async () => {}); const focus = vi.fn(async () => ({ navigate }));
    const client = { url: 'https://x/inbox', focus, navigate };
    const openWindow = vi.fn();
    const w = waitUntil(); const close = vi.fn();
    onNotificationClick({ clients: { matchAll: async () => [client], openWindow }, location: { origin: 'https://x' } } as never,
      { notification: { close, data: { url: '/today' } }, waitUntil: w.fn } as never);
    await Promise.all(w.ps);
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('https://x/today');
    expect(openWindow).not.toHaveBeenCalled();
  });

  test('notification click opens a new window when none is open', async () => {
    const openWindow = vi.fn(async () => null);
    const w = waitUntil();
    onNotificationClick({ clients: { matchAll: async () => [], openWindow }, location: { origin: 'https://x' } } as never,
      { notification: { close: () => {}, data: { url: '/upcoming' } }, waitUntil: w.fn } as never);
    await Promise.all(w.ps);
    expect(openWindow).toHaveBeenCalledWith('https://x/upcoming');
  });
});
