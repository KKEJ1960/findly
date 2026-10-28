/// <reference lib="webworker" />
// Service worker de Findly (vite-plugin-pwa, stratégie injectManifest).

import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare let self: ServiceWorkerGlobalScope

// Mise en cache des fichiers de l'app (liste injectée au build par vite-plugin-pwa).
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// Navigation hors ligne : toutes les routes de l'app servent index.html.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))

// Mise à jour à la demande de la page (registerType « prompt »).
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})

// -----------------------------------------------------------------------------
// Notifications push (payload JSON de l'Edge Function send-push)
// -----------------------------------------------------------------------------
type PushPayload = {
  title?: string
  body?: string
  tag?: string
  url?: string
  requireInteraction?: boolean
  actions?: { action: string; title: string }[]
  data?: Record<string, string>
}

self.addEventListener('push', (event) => {
  let payload: PushPayload = {}
  try {
    payload = event.data?.json() ?? {}
  } catch {
    payload = { body: event.data?.text() }
  }

  // `actions` n'est pas dans les types TypeScript du DOM, mais Chrome/Android le gère.
  const options: NotificationOptions & { actions?: PushPayload['actions'] } = {
    body: payload.body,
    tag: payload.tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    requireInteraction: payload.requireInteraction ?? false,
    actions: payload.actions,
    data: { ...payload.data, url: payload.url ?? '/' },
  }
  event.waitUntil(self.registration.showNotification(payload.title ?? 'Findly', options))
})

// Clic (y compris sur les actions « Accepter » / « Refuser ») : ouvre la page de la
// notification ; la décision se prend dans l'app, jamais en arrière-plan.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Chemin relatif complété par l'adresse de l'app (localhost, Vercel…) ; jamais un autre site.
  const target = new URL((event.notification.data as { url?: string } | null)?.url ?? '/', self.location.origin)
  const url = target.origin === self.location.origin ? target.href : self.location.origin + '/'

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const existing = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (existing) {
        await existing.focus()
        await existing.navigate(url)
      } else {
        await self.clients.openWindow(url)
      }
    })(),
  )
})
