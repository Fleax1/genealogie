// Ne garde qu'une page, celle qui dit que la connexion manque. Aucune donnée d'arbre ne reste sur l'appareil.
const CACHE = 'hors-ligne-1'
const PAGE = '/hors-ligne.html'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))).then(() => self.clients.claim()))
})
// Seule l'ouverture d'une page est concernée. L'API, les images et les téléchargements passent sans détour.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname.startsWith('/api/')) return
  event.respondWith(fetch(event.request).catch(() => caches.match(PAGE)))
})
