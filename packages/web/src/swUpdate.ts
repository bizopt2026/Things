/**
 * Browsers look for a new service worker only on a page load. The app is kept open all day (Windows shell, Chrome app
 * window, iPhone home screen), so a deploy was not picked up until the window was closed. Check again when the app comes
 * back to the foreground and every hour; with registerType 'autoUpdate' a new version then reloads the page by itself.
 */
export const UPDATE_EVERY_MS = 60 * 60_000;
/** Don't ask more often than this when the window flips between visible and hidden. */
export const MIN_GAP_MS = 5 * 60_000;

export function watchForUpdates(reg: { update(): Promise<unknown> }, doc: Document = document, now: () => number = Date.now) {
  let last = now();
  const check = () => {
    if (now() - last < MIN_GAP_MS || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    last = now();
    reg.update().catch(() => { /* offline or server down: try again next time */ });
  };
  const onVisible = () => { if (doc.visibilityState === 'visible') check(); };
  doc.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(check, UPDATE_EVERY_MS);
  return () => { doc.removeEventListener('visibilitychange', onVisible); clearInterval(timer); };
}
