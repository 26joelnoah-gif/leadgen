// v181: service worker van ReachConnect.
// Doel: snel opstarten op de telefoon en de app op het beginscherm kunnen zetten.
// Regels:
// - /assets/* heeft een hash in de naam en verandert nooit: eerst uit de cache.
// - Pagina's (navigatie): eerst het netwerk, alleen zonder netwerk de laatste index.html.
//   Zo krijg je na een deploy altijd de nieuwe versie.
// - Supabase, version.json en alles van een ander domein: nooit cachen.
const CACHE = 'rc-v181'
const ASSETS = 'rc-assets'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const namen = await caches.keys()
    await Promise.all(namen.filter(n => n !== CACHE && n !== ASSETS).map(n => caches.delete(n)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/version.json' || url.pathname === '/sw.js') return

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS)
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) {
        await cache.put(req, res.clone())
        // oude bestanden van vorige deploys opruimen (oudste eerst)
        const keys = await cache.keys()
        if (keys.length > 200) await Promise.all(keys.slice(0, keys.length - 200).map(k => cache.delete(k)))
      }
      return res
    })())
    return
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok) {
          const cache = await caches.open(CACHE)
          cache.put('/index.html', res.clone())
        }
        return res
      } catch (err) {
        const cache = await caches.open(CACHE)
        const hit = await cache.match('/index.html')
        if (hit) return hit
        throw err
      }
    })())
  }
})
