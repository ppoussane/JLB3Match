/*
 * Tarkib's service worker: lets the installed game start without a connection.
 * - Built files under assets/ have hashed names and never change: cached on first use.
 * - Uploaded images (/uploads/) never change either: cached on first use.
 * - The game page itself: from the network when online (so new versions arrive at once), the cached copy offline.
 * - Its scope is the game's own folder (/tarkib/ on the server), so the site's home page, Jaddeh and the admin
 *   panel are never touched, and neither is the API.
 */
// v3: the game moved from / to /tarkib/.
const CACHE = 'matchday-v3';
const BASE = new URL('./', self.location.href).pathname;
const SHELL = [BASE, `${BASE}manifest.webmanifest`, `${BASE}icons/icon-192.png`, `${BASE}icons/icon-512.png`];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Only this game's old caches: Jaddeh shares the site and keeps its own (road-atlas-...).
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('matchday-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected) cache.put(BASE, response.clone());
    return response;
  } catch {
    return (await cache.match(BASE)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  // Pages only come here from inside the scope; the game's pages fetch files from elsewhere on the site too.
  if (request.mode === 'navigate') event.respondWith(networkFirst(request));
  else if (p.startsWith(`${BASE}assets/`) || p.startsWith(`${BASE}icons/`) || p.startsWith('/uploads/')) event.respondWith(cacheFirst(request));
});
