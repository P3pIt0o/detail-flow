/*
 * DetailFlow — service worker de l'espace pro (L123), enregistré avec la portée /admin.
 * - Hors connexion : seule la page /hors-ligne.html est mise en cache. Aucune
 *   donnée (pages, API, clients, réservations) n'est jamais stockée.
 * - Notifications : affiche le message reçu ; un toucher ouvre l'écran concerné
 *   de l'espace pro (adresses /admin/ uniquement).
 */
const OFFLINE_CACHE = "df-hors-ligne-v1"
const OFFLINE_URL = "/hors-ligne.html"

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener("fetch", (event) => {
  // Seules les ouvertures de page sont surveillées : en cas d'échec réseau, page
  // hors connexion. La réponse du réseau n'est jamais mise en cache.
  if (event.request.mode !== "navigate") return
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(OFFLINE_URL).then((r) => r || new Response("Pas de réseau", { status: 503 })),
    ),
  )
})

function safeAdminUrl(url) {
  return typeof url === "string" && /^\/admin(\/|$)/.test(url) && !url.startsWith("//") ? url : "/admin"
}

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = {}
  }
  const title = typeof data.title === "string" ? data.title : "DetailFlow"
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      // Fichier statique : mêmes chemins que BRAND_ASSETS.icon192 (lib/brand.ts).
      icon: "/brand/icon-192-v2.png",
      badge: "/brand/icon-192-v2.png",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      data: { url: safeAdminUrl(data.url) },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(safeAdminUrl(event.notification.data && event.notification.data.url), self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((list) => {
      const client = list.find((c) => new URL(c.url).pathname.startsWith("/admin"))
      if (client && "navigate" in client) {
        return client
          .navigate(target)
          .then((c) => (c || client).focus())
          .catch(() => self.clients.openWindow(target))
      }
      return self.clients.openWindow(target)
    }),
  )
})
