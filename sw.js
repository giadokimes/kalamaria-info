/* Καλαμαριά-info — service worker v40
 *
 * Στρατηγική ανά είδος αιτήματος:
 *  - navigations / HTML / JS / CSS  -> network-first (νέα έκδοση φαίνεται ΑΜΕΣΩΣ)
 *  - data indexes + notices.json    -> network-first (ο producer ενημερώνει, η app βλέπει)
 *  - data/lines/*, data/timetable/* -> stale-while-revalidate (shards, γρήγορο άνοιγμα)
 *  - εικόνες                        -> cache-first
 *  - /api/*                         -> δεν παρεμβάλλεται ποτέ (πάντα δίκτυο)
 *
 * Διορθώσεις από v30:
 *  1. Το CACHE_NAME αλλάζει σε κάθε παράδοση — αλλιώς η πρώτη φόρτωση έδειχνε την παλιά app.
 *  2. Το data/ δεν σερβίρεται πια μπαγιάτικο.
 *  3. Precache ΟΛΩΝ των modules (js/*) και του lines-modal.js.
 *  4. Δεν γίνεται clients.claim(): οι ανοιχτές καρτέλες μένουν στον παλιό controller,
 *     οι νέες πλοηγήσεις παίρνουν τον νέο. Κρατιούνται 2 γενιές cache ώστε μια
 *     ανοιχτή παλιά καρτέλα να μη ζητήσει αρχείο που σβήστηκε.
 *  5. Το logo-512 (265 KB) ΔΕΝ precache-άρεται· φορτώνει μόνο όταν χρειαστεί.
 */

const VERSION = 'v40';
const CACHE_PREFIX = 'kalamaria-info-';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const KEEP_GENERATIONS = 2;
const NET_TIMEOUT = 3500;

const SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './geo.js',
  './metro.js',
  './lines-modal.js',
  './js/core.js',
  './js/transit.js',
  './js/city.js',
  './js/services.js',
  './js/boot.js',
  './geo/kalamaria-geo.json',
  './icon-192.png',
  './icon-512.png',
  './logo-kalamaria.png'
];

const NETWORK_FIRST = [
  '/notices.json',
  '/data/freshness.json',
  '/data/stop_lines.json',
  '/data/oseth_stops.json',
  '/data/oseth_lines_index.json',
  '/data/timetable_index.json',
  '/data/service_calendar.json',
  '/data/gtfs_report.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(
      SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => null))
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const mine = keys.filter((k) => k.indexOf(CACHE_PREFIX) === 0);
    const num = (k) => { const m = /v(\d+)$/.exec(k); return m ? parseInt(m[1], 10) : 0; };
    mine.sort((a, b) => num(b) - num(a));
    await Promise.all(mine.slice(KEEP_GENERATIONS).map((k) => caches.delete(k)));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function timedFetch(request, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal, cache: 'no-cache' })
    .finally(() => clearTimeout(t));
}

function offline() {
  return new Response('Offline', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await timedFetch(request, NET_TIMEOUT);
    if (res && res.ok) {
      cache.put(request, res.clone()).catch(() => {});
      return res;
    }
    throw new Error('bad response');
  } catch (e) {
    const hit = await cache.match(request);
    if (hit) return hit;
    if (fallbackUrl) {
      const fb = await cache.match(fallbackUrl);
      if (fb) return fb;
    }
    return offline();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (hit) return hit;
  const res = await network;
  return res || offline();
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    return offline();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') >= 0) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, './index.html'));
    return;
  }

  const path = url.pathname;

  if (NETWORK_FIRST.some((p) => path.endsWith(p))) {
    event.respondWith(networkFirst(req, null));
    return;
  }

  if (path.indexOf('/data/lines/') >= 0 || path.indexOf('/data/timetable/') >= 0) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  if (path.endsWith('.png') || path.endsWith('.jpg') || path.endsWith('.svg') || path.endsWith('.webp')) {
    event.respondWith(cacheFirst(req));
    return;
  }

  event.respondWith(networkFirst(req, null));
});
