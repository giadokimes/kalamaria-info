/* Καλαμαριά Σήμερα v4 — service worker.
 * Shell: network-first. Data indexes: network-first + cache fallback.
 * GTFS shards & catalogs: stale-while-revalidate. Assets/images/fonts: cache-first.
 * Live API (cross-origin, CORS): stale-while-revalidate so last-good survives offline.
 */
const VERSION = 'kalamaria-info-pro-v1';
const SHELL = ['./', './index.html', './manifest.json', './logo-argo.svg', './icon-192.png', './upgrade.css'];
const NET_FIRST = ['/notices.json', '/hospitals.json', '/data/pharmacies.json', '/data/freshness.json', '/data/oseth_lines_index.json', '/data/service_calendar.json', '/data/timetable_index.json'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // Drop older caches of this same app (prefix kalamaria-info-) but leave other apps alone.
    await Promise.all(keys.filter((k) => k !== VERSION && k.indexOf('kalamaria-info-') === 0).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

function timed(req, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal, cache: 'no-cache' }).finally(() => clearTimeout(t));
}
async function netFirst(req, fallback) {
  const c = await caches.open(VERSION);
  try {
    const res = await timed(req, 3500);
    if (res && res.ok) { c.put(req, res.clone()).catch(() => {}); return res; }
    throw new Error('bad');
  } catch (e) {
    const hit = await c.match(req);
    if (hit) return hit;
    if (fallback) { const fb = await c.match(fallback); if (fb) return fb; }
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
  }
}
async function swr(req) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req);
  const net = fetch(req).then((res) => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => null);
  if (hit) return hit;
  const res = await net;
  return res || new Response('Offline', { status: 503 });
}
async function cacheFirst(req) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req);
  if (hit) return hit;
  try { const res = await fetch(req); if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()).catch(() => {}); return res; }
  catch (e) { return new Response('Offline', { status: 503 }); }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') { e.respondWith(netFirst(req, './index.html')); return; }

  if (url.origin === self.location.origin) {
    const p = url.pathname;
    if (NET_FIRST.some((x) => p.endsWith(x))) { e.respondWith(netFirst(req, null)); return; }
    if (p.indexOf('/data/lines/') >= 0 || p.indexOf('/data/timetable/') >= 0 || p.endsWith('oasth_staseis_kalamarias.json') || p.endsWith('oasth_grammes_kalamarias.json')) { e.respondWith(swr(req)); return; }
    if (p.indexOf('/assets/') >= 0 || /\.(png|jpg|svg|webp|woff2?)$/.test(p)) { e.respondWith(cacheFirst(req)); return; }
    e.respondWith(netFirst(req, null)); return;
  }

  // Cross-origin: live API + fonts -> stale-while-revalidate (last-good offline).
  if (url.hostname.endsWith('workers.dev') || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    e.respondWith(swr(req)); return;
  }
});
