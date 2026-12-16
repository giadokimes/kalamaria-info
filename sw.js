// Καλαμαριά-info service worker
// Strategy: stale-while-revalidate for the app's own files (instant start, updates itself on the next open),
// offline fallback to index.html, API calls always go to the network.
// Bump CACHE_NAME when you change the list below.
const CACHE_NAME = 'kalamaria-info-v26';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './geo.js',
  './metro.js',
  './geo/kalamaria-geo.json',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // one missing file must not break the whole install
      .then((cache) => Promise.all(ASSETS_TO_CACHE.map((u) => cache.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;     // other sites (API worker, maps) go straight to the network
  if (url.pathname.includes('/api/')) return;
  if (url.pathname.endsWith('/notices.json')) return;   // announcements: always fresh from the network

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { event.waitUntil(network); return cached; }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    })
  );
});
