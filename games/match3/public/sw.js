/*
 * Matchday service worker: lets the installed game start without a connection.
 * - Built files under /assets/ have hashed names and never change: cached on first use.
 * - Uploaded images (/uploads/) never change either: cached on first use.
 * - The game page itself: from the network when online (so new versions arrive at once), the cached copy offline.
 * - The API, the admin panel and Road Atlas (/race/, a separate game on the same server) are never touched.
 */
// v2: v1 also answered Road Atlas pages and could keep one of them as Matchday's page.
const CACHE = 'matchday-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Only Matchday's old caches: Road Atlas shares the site and keeps its own (road-atlas-...).
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('matchday-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) (await caches.open(CACHE)).put('/', response.clone());
    return response;
  } catch {
    return (await caches.match('/')) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/admin' || p.startsWith('/admin/') || p === '/race' || p.startsWith('/race/')) return;
  if (request.mode === 'navigate') event.respondWith(networkFirst(request));
  else if (p.startsWith('/assets/') || p.startsWith('/uploads/') || p.startsWith('/icons/')) event.respondWith(cacheFirst(request));
});
