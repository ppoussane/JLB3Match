/*
 * Road Atlas service worker: lets the installed game start without a connection.
 * - Built files under assets/ have hashed names and never change: cached on first use.
 * - The game page itself: from the network when online (so new versions arrive at once), the cached copy offline.
 * - Only Road Atlas's own files (this folder, /race/ on the server) are touched: never the API, Matchday or the
 *   admin panel. Progress is kept on the device anyway and synced when the connection is back.
 */
const CACHE = 'road-atlas-v1';
const BASE = new URL('./', self.location.href).pathname;
const SHELL = [BASE, `${BASE}manifest.webmanifest`, `${BASE}icons/icon-192.png`, `${BASE}icons/icon-512.png`];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Only this game's old caches: Matchday shares the site and keeps its own.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('road-atlas-') && k !== CACHE).map((k) => caches.delete(k))))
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
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  const p = url.pathname.slice(BASE.length);
  if (request.mode === 'navigate') event.respondWith(networkFirst(request));
  else if (p.startsWith('assets/') || p.startsWith('icons/')) event.respondWith(cacheFirst(request));
});
