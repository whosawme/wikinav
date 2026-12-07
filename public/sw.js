/* WikiNav service worker
 * - App shell (HTML): network-first, so new releases show up immediately.
 * - Hashed build assets: cache-first (their URLs change every release).
 * - Wikipedia API: stale-while-revalidate, so trails you've read work offline.
 */
const VERSION = 'v3';
const SHELL = `wikinav-shell-${VERSION}`;
const ASSETS = `wikinav-assets-${VERSION}`;
const WIKI = `wikinav-wiki-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.json', '/favicon-64.png', '/pwa-192x192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, ASSETS, WIKI].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const networkFirst = async (request) => {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request)) || (await cache.match('/'));
  }
};

const cacheFirst = async (request, name) => {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
};

const staleWhileRevalidate = async (request) => {
  const cache = await caches.open(WIKI);
  const hit = await cache.match(request);
  const fresh = fetch(request).then((res) => { if (res.ok) cache.put(request, res.clone()); return res; }).catch(() => null);
  return hit || (await fresh) || new Response(JSON.stringify({ error: { info: 'Offline' } }), { headers: { 'Content-Type': 'application/json' } });
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.hostname.endsWith('wikipedia.org') && (url.pathname.startsWith('/w/api.php') || url.pathname.startsWith('/api/rest_v1/'))) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(svg|png|jpg|webp|woff2?)$/.test(url.pathname)) {
    event.respondWith(cacheFirst(request, ASSETS));
  }
});
