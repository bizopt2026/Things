/** Service-worker event handlers, kept free of globals so they can be unit-tested with a mock `self`. */
interface PushPayload { title?: string; body?: string; tag?: string; url?: string }
type SW = { registration: { showNotification(title: string, opts: NotificationOptions): Promise<void> } };
type ClientLike = { url: string; focus(): Promise<{ navigate?(url: string): Promise<unknown> } | null>; navigate?(url: string): Promise<unknown> };
type SWClients = { clients: { matchAll(o: object): Promise<readonly ClientLike[]>; openWindow(url: string): Promise<unknown> }; location: { origin: string } };
type Ext = { waitUntil(p: Promise<unknown>): void };

export function onPush(self: SW, e: Ext & { data: { json(): unknown } | null }) {
  let p: PushPayload = {};
  try { p = (e.data?.json() as PushPayload) ?? {}; } catch { /* plain text or empty */ }
  e.waitUntil(self.registration.showNotification(p.title || '할 일', {
    body: p.body ?? '', tag: p.tag, data: { url: p.url || '/today' }, icon: '/icon-192.png', badge: '/badge-72.png',
  } as NotificationOptions));
}

export function onNotificationClick(self: SWClients, e: Ext & { notification: { close(): void; data?: { url?: string } } }) {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/today', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = all.find((c) => c.url.startsWith(self.location.origin));
    if (win) { const f = await win.focus(); await (f?.navigate ?? win.navigate)?.call(f ?? win, url); return; }
    await self.clients.openWindow(url);
  })());
}
