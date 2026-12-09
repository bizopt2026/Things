/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { onNotificationClick, onPush } from './swHandlers';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

// App shell: everything the build emitted. /api/* is never cached (network only, by not routing it).
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Font subsets: hashed file names, so cache-first forever. Only the Hangul ranges a device actually renders get fetched.
registerRoute(({ request }) => request.destination === 'font', new CacheFirst({ cacheName: 'fonts' }));
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, /^\/download\//] }));

self.addEventListener('install', () => { void self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => onPush(self as never, e as never));
self.addEventListener('notificationclick', (e) => onNotificationClick(self as never, e as never));
