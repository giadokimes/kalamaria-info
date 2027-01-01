// Runtime smoke test: loads the built app in jsdom against a local static server,
// drives the primary flows (nav, health/pharmacies, transit, search) and asserts
// rendered content + absence of uncaught runtime errors.
import { JSDOM, VirtualConsole } from 'jsdom';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const testDir = resolve(root, '.test');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

let html = readFileSync(join(root, 'web/index.html'), 'utf8');
html = html.replace(/<link rel="preconnect"[^>]*>/g, '').replace(/<link href="https:\/\/fonts[^>]*>/g, '');
html = html.replace('<script type="module" src="/src/main.ts"></script>', '<script src="/app.iife.js"></script>');

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); return; }
  if (p === '/app.iife.js' || p === '/style.css') {
    const f = join(testDir, p.slice(1));
    if (existsSync(f)) { res.writeHead(200, { 'Content-Type': MIME[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' }); res.end(readFileSync(f)); return; }
  }
  const f = join(root, p);
  if (existsSync(f) && !f.includes('..')) { res.writeHead(200, { 'Content-Type': MIME[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' }); res.end(readFileSync(f)); return; }
  res.writeHead(404); res.end('not found');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => { if (!/Could not load|css|font/i.test(String(e.message))) errors.push('jsdomError: ' + e.message); });
vc.on('error', (m) => errors.push('console.error: ' + m));

const dom = new JSDOM(html, { url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc });
const { window } = dom;
window.scrollTo = () => {};
window.addEventListener('error', (e) => errors.push('window.onerror: ' + e.message));
// fetch polyfill bridging to Node fetch (same-origin works; cross-origin worker fails -> fallback path).
window.fetch = (input, init) => fetch(new URL(typeof input === 'string' ? input : input.url, base).href, init);
window.AbortController = AbortController;

const $ = (s) => window.document.querySelector(s);
const $$ = (s) => Array.from(window.document.querySelectorAll(s));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 9000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(120); } return false; }
const results = [];
function check(name, ok) { results.push([name, !!ok]); }

// boot
check('hero renders', await until(() => $('#view-now .hero')));
check('clock ticks', await until(() => $('.hc-time') && $('.hc-time').textContent !== '--:--'));
check('next-bus hero (live or GTFS schedule)', await until(() => $('#view-now .hero-bus')));
check('hero shows a real countdown (not empty)', await until(() => { const n = $('#view-now .hb-num'); return n && /^(Τώρα|\d+)$/.test(n.textContent.trim()); }, 12000));
check('quick actions present', $$('#view-now .qa').length >= 4);
// Dedupe: το επόμενο λεωφορείο εμφανίζεται ΜΙΑ φορά (hero), όχι και σε κάρτα.
check('now: next-bus shown once (hero only)', await until(() => $$('#view-now .hero-bus').length === 1 && $$('#view-now .card .hb-num').length === 0));
check('now: no duplicate metro/weather/traffic cards', await until(() => {
  const hs = $$('#view-now .card-head h3').map((h) => h.textContent);
  return hs.length > 0 && !hs.some((t) => /Καιρός|Κίνηση στους δρόμους|Επόμενα λεωφορεία|Μετρό Θεσσαλονίκης/.test(t));
}));
// Regression: τα overlays δεν πρέπει να καλύπτουν την οθόνη κατά τη φόρτωση.
check('overlays truly hidden on load (computed display)', (() => {
  const m = window.getComputedStyle($('#modal-overlay')).display;
  const s = window.getComputedStyle($('#search-overlay')).display;
  const t = window.getComputedStyle($('#toast')).display;
  return m === 'none' && s === 'none' && t === 'none';
})());
check('cards render', await until(() => $$('#view-now .card').length >= 3));

// briefing (φωνητική ενημέρωση): κουμπί + σημείωση + ρυθμίσεις
check('briefing card with speak button', await until(() => $('#view-now #btn-briefing-speak')));
check('briefing note present (voice availability or hint)', await until(() => { const n = $('#briefing-note'); return n && n.textContent.trim().length > 0; }));
$('#view-now [data-action="briefing-settings"]').click();
check('briefing settings modal opens with all fields', await until(() => !$('#modal-overlay').hidden && $('#set-name') && $('#set-dest') && $('#set-voice') && $('#work-address-input') && $('#btn-save-work')));
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('settings modal closes on Escape', await until(() => $('#modal-overlay').hidden));

// health / pharmacies (the reported bug): must never be empty
$('#bottom-nav [data-view="health"]').click();
check('health view active', await until(() => $('#view-health').classList.contains('active')));
check('pharmacy duty-state OR duty list shown', await until(() => $('#view-health .state-block.warn') || $$('#view-health .list-item').length > 0));
check('pharmacy directory populated', await until(() => $$('#view-health .dir-list .list-item').length >= 10));
check('directory does not repeat duty pharmacies', await until(() => {
  const duty = $$('#view-health .tag.good').map((t) => t.closest('.list-item').querySelector('.li-title').textContent);
  if (!duty.length) return true;
  const dir = $$('#view-health .dir-list .li-title').map((x) => x.textContent);
  return duty.every((n) => !dir.includes(n));
}));
check('emergency phones reachable', await until(() => { $('#view-health [data-health="emergency"]').click(); return $$('#view-health .em-card').length >= 4; }));
$('#view-health [data-health="hospitals"]').click();
check('hospitals roster date honesty line', await until(() => /Πρόγραμμα εφημεριών για|ημερομηνία του προγράμματος εφημεριών είναι άγνωστη/.test($('#view-health').textContent)));

// transit
$('#bottom-nav [data-view="transit"]').click();
check('transit view active', await until(() => $('#view-transit').classList.contains('active')));
check('stop chips populated', await until(() => $$('#view-transit .stop-chip').length >= 3));
check('arrivals or explicit state', await until(() => $$('#view-transit .arr-row').length > 0 || $('#view-transit .state-block')));
check('line pills present', await until(() => $$('#view-transit .line-pill').length >= 1));
// Regression: η επιλεγμένη στάση δεν αλλάζει μόνη της σε ανανέωση/τηλεματική.
const chips0 = $$('#view-transit .stop-chip');
if (chips0.length > 1) {
  chips0[1].click();
  await until(() => { const a = $('#view-transit .stop-chip.active'); return a && a.dataset.code === chips0[1].dataset.code; });
  const codeSel = chips0[1].dataset.code;
  $('#view-transit [data-retry]').click();
  check('selected stop survives refresh (sticky)', await until(() => { const a = $('#view-transit .stop-chip.active'); return a && a.dataset.code === codeSel; }, 15000));
  check('selected stop still listed after live merge', await until(() => $$('#view-transit .stop-chip').some((c) => c.dataset.code === codeSel)));
}
check('voice dead-end offers cloud-voice settings', await until(() => $('#view-transit .voice-note [data-action="briefing-settings"]') || $('#view-transit [data-voice="1"]:not([disabled])')));
if (!$('#view-transit .line-pill')) {
}

// line modal: pick a line that exists in the static OSETH index
const indexDisplays = JSON.parse(readFileSync(join(root, 'data/oseth_lines_index.json'), 'utf8')).lines.map((l) => l.display);
let pills = $$('#view-transit .line-pill');
let indexedPill = pills.find((p) => indexDisplays.includes(p.dataset.line));
if (!indexedPill) {
  // Η τρέχουσα στάση μπορεί να έχει μόνο μη-ευρετηριασμένες γραμμές· βρες στάση με ευρετηριασμένη.
  $$('#view-transit .stop-chip')[0].click();
  await until(() => $$('#view-transit .line-pill').some((p) => indexDisplays.includes(p.dataset.line)));
  pills = $$('#view-transit .line-pill');
  indexedPill = pills.find((p) => indexDisplays.includes(p.dataset.line));
}
if (indexedPill) {
  // Ο scheduler 30s μπορεί να κάνει re-render μεταξύ query και click· πάτα φρέσκο κόμβο.
  const line = indexedPill.dataset.line;
  await until(() => { const p = $$('#view-transit .line-pill').find((x) => x.dataset.line === line); if (p) p.click(); return !$('#modal-overlay').hidden; }, 6000);
}
check('line modal opens with timetable/route', await until(() => !$('#modal-overlay').hidden && ($('#modal-body .time-chip') || $('#modal-body .seq-list li'))));
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('modal closes on Escape', await until(() => $('#modal-overlay').hidden));
// non-indexed line must give an explanatory modal, not a dead end
const plainPill = pills.find((p) => !indexDisplays.includes(p.dataset.line));
if (plainPill) {
  const pl = plainPill.dataset.line;
  await until(() => { const p = $$('#view-transit .line-pill').find((x) => x.dataset.line === pl); if (p) p.click(); return !$('#modal-overlay').hidden; }, 6000);
  check('non-indexed line shows explanatory modal', await until(() => !$('#modal-overlay').hidden && $('#modal-body .state-block')));
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await until(() => $('#modal-overlay').hidden);
}

// search
$('#btn-search').click();
check('search overlay opens', await until(() => !$('#search-overlay').hidden));
const inp = $('#search-input'); inp.value = 'ΑΡΓΟΝΑΥΤΩΝ'; inp.dispatchEvent(new window.Event('input', { bubbles: true }));
check('search finds stop', await until(() => $$('#search-results .sr-item').length >= 1));
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('search closes on Escape', await until(() => $('#search-overlay').hidden));

// city
$('#bottom-nav [data-view="city"]').click();
check('city view active', await until(() => $('#view-city').classList.contains('active')));
check('city cards render', await until(() => $$('#view-city .card').length >= 3));
// flights SKG: κάρτα με tabs και ρητή κατάσταση όταν δεν υπάρχουν δεδομένα
check('flights card with arrivals/departures tabs', await until(() => $('#view-city [data-airport-tab="arrivals"]') && $('#view-city [data-airport-tab="departures"]')));
check('flights rows or explicit empty state', await until(() => $$('#view-city .list-item').length > 0 || /Δεν υπάρχουν δεδομένα πτήσεων/.test($('#view-city').textContent)));
$('#view-city [data-airport-tab="departures"]').click();
check('flights tab switches to departures', await until(() => $('#view-city [data-airport-tab="departures"]').classList.contains('active')));
// Περιφερειακός: όταν υπάρχει κίνηση, και τα δύο ρεύματα φαίνονται στη λίστα δρόμων
check('ring road both directions in road list (when traffic loaded)', await until(() => {
  const t = $('#view-city').textContent;
  return /Περιφερειακός προς Δυτικά/.test(t) && /Περιφερειακός προς Ανατολικά/.test(t);
}, 4000) || !/Ομαλή ροή|Μέτρια κίνηση|Αυξημένη κίνηση/.test($('#view-city').textContent));

// a11y toggles
$('#btn-textsize').click();
check('large-text mode applies', window.document.documentElement.classList.contains('text-large'));
$('#btn-contrast').click();
check('high-contrast mode applies', window.document.documentElement.classList.contains('high-contrast'));

const runtimeErrors = errors.filter((e) => !/fetch|network|Failed to fetch|workers\.dev|AbortError/i.test(e));
check('no uncaught runtime errors', runtimeErrors.length === 0);

console.log('\n=== SMOKE RESULTS ===');
let fail = 0;
for (const [n, ok] of results) { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n); if (!ok) fail++; }
if (runtimeErrors.length) { console.log('\nRuntime errors:'); runtimeErrors.slice(0, 10).forEach((e) => console.log(' -', e)); }
console.log(`\n${results.length - fail}/${results.length} passed`);
server.close();
window.close();
process.exit(fail ? 1 : 0);
