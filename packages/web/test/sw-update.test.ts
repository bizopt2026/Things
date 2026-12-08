import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_GAP_MS, UPDATE_EVERY_MS, watchForUpdates } from '../src/swUpdate';

describe('watchForUpdates', () => {
  let t = 0; let visibility: DocumentVisibilityState = 'visible';
  const doc = new EventTarget() as unknown as Document;
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
  beforeEach(() => { vi.useFakeTimers(); t = 0; visibility = 'visible'; });
  afterEach(() => vi.useRealTimers());

  it('checks every hour and when the app comes back to the foreground, but not in quick succession', () => {
    const reg = { update: vi.fn(() => Promise.resolve()) };
    const stop = watchForUpdates(reg, doc, () => t);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled(); // just loaded: the page load already checked
    t += MIN_GAP_MS; visibility = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled(); // going to the background does not check
    visibility = 'visible'; doc.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);
    t += UPDATE_EVERY_MS; vi.advanceTimersByTime(UPDATE_EVERY_MS);
    expect(reg.update).toHaveBeenCalledTimes(2);
    stop();
    t += UPDATE_EVERY_MS; vi.advanceTimersByTime(UPDATE_EVERY_MS);
    expect(reg.update).toHaveBeenCalledTimes(2);
  });

  it('a failed check is ignored', async () => {
    const reg = { update: vi.fn(() => Promise.reject(new Error('offline'))) };
    const stop = watchForUpdates(reg, doc, () => t);
    t += UPDATE_EVERY_MS; vi.advanceTimersByTime(UPDATE_EVERY_MS);
    await Promise.resolve();
    expect(reg.update).toHaveBeenCalledTimes(1);
    stop();
  });
});
