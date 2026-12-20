/// <reference lib="webworker" />
// Service worker: caches the app's code (fast start, installable as an app, starts offline, #283) and shows Web Push
// notifications. The page (index.html) and config.json come from the server whenever it answers; only without a connection
// the last copy is used. Fonts and the app's own icons are kept once loaded. Nothing about people is cached here: no API,
// database or storage answers (avatars, photos, files). What a leader takes offline is the encrypted Fahrtenmappe (#284).
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, NetworkFirst } from 'workbox-strategies'
import { pushTarget } from './utils/pushUrl'

declare let self: ServiceWorkerGlobalScope

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

/** paths that are never the app itself: answers of the servers behind the app's origin */
const SERVER_PATHS = /^\/(api|rest|storage|realtime|auth\/v1)\//

// pages: always the app's index.html; from the server, after 5 s without an answer or offline the last copy. Every address
// serves the same index.html, so it is kept once (under "/"): offline, any address of the app opens, also one never visited.
registerRoute(new NavigationRoute(new NetworkFirst({
  cacheName: 'sms-page',
  networkTimeoutSeconds: 5,
  plugins: [{ cacheKeyWillBeUsed: async () => `${self.location.origin}/` }],
}), { denylist: [SERVER_PATHS] }))
registerRoute(({ url }) => url.origin === self.location.origin && url.pathname === '/config.json',
  new NetworkFirst({ cacheName: 'sms-config', networkTimeoutSeconds: 5 }))
// fonts and the app's own icons/logos (not storage: avatars and photos stay out of the cache)
registerRoute(({ request, url }) => url.origin === self.location.origin && !SERVER_PATHS.test(url.pathname)
  && ['font', 'image', 'manifest'].includes(request.destination),
new CacheFirst({ cacheName: 'sms-assets' }))

self.addEventListener('install', () => {
  self.skipWaiting()
})
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', event => {
  const data = (event.data?.json() ?? {}) as { title?: string, body?: string, url?: string, id?: string }
  event.waitUntil(self.registration.showNotification(data.title ?? 'SMS', {
    body: data.body,
    icon: '/logo_rot_filled_192x192.png',
    badge: '/logo_rot_filled_192x192.png',
    data: { url: pushTarget(data.url, self.location.origin, data.id) },
    lang: 'de',
  }))
})

// a click opens the page the notification is about, in an open app window if there is one
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = pushTarget(event.notification.data?.url, self.location.origin)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(w => w.url.startsWith(self.location.origin))
    if (open) {
      return open.navigate(url).then(w => (w ?? open).focus())
    }
    return self.clients.openWindow(url)
  }))
})
