/**
 * Καλαμαριά-info — Frontend v2.3
 *
 * - Παλέτα: επιστροφή στην αρχική (το style.css ορίζει τα χρώματα).
 *   Κόκκινο Δήμου ΜΟΝΟ στην κορυφή, στο πλακάκι λογότυπου και στη μπάρα ΕΚΤΑΚΤΟ.
 * - Και οι δύο πυλώνες «Ιερά Μητρόπολη»: συγχώνευση των στάσεων ΟΣΕΘ με τις live στάσεις.
 *   Ο πυλώνας χωρίς ζωντανή κάλυψη δηλώνεται ρητά, δεν εξαφανίζεται.
 * - Νέα: δεν μένει ποτέ άδεια οθόνη. Αν η πηγή του worker σιωπά, γίνεται
 *   απευθείας ανάγνωση του Google News feed. Τα άρθρα φαίνονται πάντα με ημερομηνία.
 * - Ώρα: 24ωρη μορφή παντού.
 *
 * ΑΜΕΤΑΒΛΗΤΑ: κανένα endpoint/παράμετρος live δεν αλλάζει.
 * Το lines-modal.js μένει ανεξάρτητο (.line-badge / .sl-chip clickable).
 */

const API_BASE = 'https://kalamaria-api.sinoriakos.workers.dev';
const LOGO_SMALL = 'logo-kalamaria.png';
const LOGO_LARGE = 'logo-kalamaria-512.png';
const OSETH_URL = 'https://oseth.com.gr/';
const KALAMARIA_URL = 'https://kalamaria.gr';
const GNEWS_RSS = 'https://news.google.com/rss/search?q=site:kalamaria.gr&hl=el&gl=GR&ceid=GR:el';
const APP_VERSION = '2.3';

window.__now = { traffic: null, weather: null };
window.__osethStops = null;

/* ------------------------------------------------------------------ utils */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
function decodeEntities(s) {
  const t = document.createElement('textarea');
  t.innerHTML = String(s ?? '');
  return t.value;
}
function txt(s) { return esc(decodeEntities(s)); }
function safeUrl(u) {
  try {
    const x = new URL(u, location.href);
    return (x.protocol === 'https:' || x.protocol === 'http:') ? esc(x.href) : '#';
  } catch (e) { return '#'; }
}
function safeTel(p) { return esc(String(p ?? '').replace(/[^0-9+]/g, '')); }
function normGr(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function $(s) { return document.querySelector(s); }
function $$(s) { return document.querySelectorAll(s); }
function pad2(n) { return String(n).padStart(2, '0'); }
function hhmm(d) {
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function hhmmAthens(d) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(d);
  const g = t => (p.find(x => x.type === t) || {}).value;
  return pad2(parseInt(g('hour'), 10) % 24) + ':' + g('minute');
}

function athensParts() {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Athens', weekday: 'short', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  const g = t => (p.find(x => x.type === t) || {}).value;
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = parseInt(g('hour'), 10) % 24;
  const minute = parseInt(g('minute'), 10);
  return { day: days[g('weekday')], minutes: hour * 60 + minute, hour: hour, minute: minute };
}
function athensNow() { const a = athensParts(); return { day: a.day, minutes: a.minutes }; }
function formatTime(d) {
  if (!d) return '—';
  try { return hhmmAthens(new Date(d)); } catch (e) { return '—'; }
}
function formatWhen(d) {
  if (!d) return '';
  const x = new Date(d);
  if (isNaN(x)) return '';
  const same = x.toDateString() === new Date().toDateString();
  return same ? hhmmAthens(x)
    : x.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + hhmmAthens(x);
}
function ensureStamp(parentSel, id) {
  let el = document.getElementById(id);
  if (el) return el;
  const parent = document.querySelector(parentSel);
  if (!parent) return null;
  el = document.createElement('span');
  el.id = id;
  el.className = 'timestamp';
  parent.appendChild(el);
  return el;
}
function setStamp(id, dateLike, opts = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  const d = new Date(dateLike);
  if (!dateLike || isNaN(d)) { el.textContent = '—'; el.classList.remove('stale'); return; }
  el.textContent = (opts.stale ? 'παλαιό · ' : '') + (opts.fetch ? 'λήψη ' : 'ενημ. ') + hhmmAthens(d);
  el.classList.toggle('stale', !!opts.stale);
}
function getDistance(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 9999;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function distText(km) {
  if (km === 9999) return 'άγνωστη απόστ.';
  return km < 1 ? Math.round(km * 1000) + ' μ.' : km.toFixed(1) + ' χλμ.';
}
function shortName(s, n) {
  const t = String(s || '');
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

let userLat = 40.5816;
let userLng = 22.9517;
let deferredPrompt = null;
let workLocation = null;
try { workLocation = JSON.parse(localStorage.getItem('workLocation')) || null; } catch (e) { workLocation = null; }

/* --------------------------------------------------------- design layer */

function injectAppStyles() {
  if (document.getElementById('app-styles-23')) return;
  const s = document.createElement('style');
  s.id = 'app-styles-23';
  s.textContent = `
/* Η αρχική παλέτα του style.css ισχύει κανονικά. Δεν ορίζονται :root μεταβλητές εδώ. */

/* Κορυφή: το μόνο κόκκινο πεδίο της εφαρμογής */
.app-header{background:linear-gradient(135deg,#4A0004 0%,#6E0006 45%,#A10009 100%)!important;
  border-bottom:1px solid rgba(232,181,74,.45)}
.app-header::after{background:linear-gradient(90deg,transparent,#E8B54A,#F0C9A0,#E8B54A,transparent)}
.app-header h1,.app-header .app-title{color:#FFF6F6}
.app-header .app-subtitle,.app-header small{color:#EBC7C9}
.ka-has-logo .header-left::before{display:none!important}
.ka-logo{position:relative;flex:0 0 auto;width:40px;height:40px;border-radius:11px;overflow:hidden;
  display:grid;place-items:center;background:transparent}
.ka-logo-img{display:none;width:100%;height:100%;object-fit:contain}
.ka-logo.has-img .ka-logo-img{display:block}
.ka-logo.has-img .ka-logo-mono{display:none}
.ka-logo-mono{font-weight:900;font-size:1.3rem;line-height:1;color:#E8B54A}
.ka-logo:not(.has-img){background:rgba(255,255,255,.10);box-shadow:inset 0 0 0 1px rgba(232,181,74,.5)}

.ka-splash{position:fixed;inset:0;z-index:200;display:grid;place-items:center;
  background:linear-gradient(150deg,#041F26,#062A33 55%,#0E6BA8);opacity:0;transition:opacity .3s ease}
.ka-splash.in{opacity:1}
.ka-splash.out{opacity:0;pointer-events:none}
.ka-splash-in{display:grid;justify-items:center;gap:12px;text-align:center;padding:24px;
  transform:translateY(8px) scale(.98);transition:transform .45s cubic-bezier(.2,.8,.25,1)}
.ka-splash.in .ka-splash-in{transform:none}
.ka-splash-in img{width:128px;height:128px;object-fit:contain}
.ka-splash-in b{color:#F1FAF6;font-size:1.2rem;font-weight:900}
.ka-splash-in span{color:#9FC4C0;font-size:.66rem;letter-spacing:.26em;text-transform:uppercase}

.ka-brand{display:flex;gap:14px;align-items:center;padding:14px;border-radius:16px;
  background:var(--grad-card,linear-gradient(160deg,#FFFFFF,#F2F7F5));
  border:1px solid var(--line,rgba(11,60,73,.14));box-shadow:var(--shadow-1,0 4px 14px rgba(4,31,38,.10));margin:0 0 14px}
.ka-brand img{width:72px;height:72px;object-fit:contain;flex:0 0 auto}
.ka-brand .kb-t b{display:block;font-size:1rem;font-weight:900;color:var(--t-strong,#10262B)}
.ka-brand .kb-t span{display:block;font-size:.7rem;color:var(--t-muted,#5E7A80);margin-top:3px;line-height:1.45}
.ka-brand .kb-t em{display:inline-block;font-style:normal;font-size:.6rem;font-weight:800;letter-spacing:.1em;
  color:var(--brass-text,#9A6B12);background:var(--brass-100,#FAEFD5);border-radius:99px;padding:3px 9px;margin-top:7px}

.main-content,main,.tab-content{padding-bottom:112px}
.timestamp{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:right}
.timestamp.stale{color:var(--bad-text,#C0392B);font-weight:700}
.card-title-row{flex-wrap:wrap}

/* Έντονη ειδοποίηση */
.ka-critical{display:flex;gap:12px;align-items:flex-start;padding:14px;border-radius:16px;margin:0 0 14px;
  background:linear-gradient(150deg,#8A0008,#4A0004);color:#FFF6F6;
  border:1px solid rgba(232,181,74,.5);box-shadow:0 6px 22px rgba(74,0,4,.3)}
.ka-critical .kc-ico{flex:0 0 auto;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;
  background:rgba(232,181,74,.16);border:1px solid rgba(232,181,74,.45)}
.ka-critical .kc-ico svg{stroke:#E8B54A}
.ka-critical .kc-body{min-width:0;flex:1}
.ka-critical .kc-tag{font-size:.6rem;font-weight:900;letter-spacing:.14em;color:#E8B54A}
.ka-critical .kc-title{font-size:.92rem;font-weight:700;line-height:1.35;margin:3px 0 4px}
.ka-critical .kc-title a{color:inherit;text-decoration:none;border-bottom:1px solid rgba(232,181,74,.5)}
.ka-critical .kc-meta{font-size:.68rem;color:#EBC7C9;font-family:var(--mono,monospace)}
.ka-critical.warn{background:linear-gradient(150deg,#8A5A0D,#4A3206)}

/* Λεωφορεία */
.stop-chips{display:flex;gap:6px;margin:0 0 12px;overflow-x:auto;padding-bottom:5px;
  scrollbar-width:thin;-webkit-overflow-scrolling:touch}
.stop-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;
  border:1px solid var(--line,rgba(11,60,73,.14));
  background:var(--surface-2,#E8F1EE);color:var(--t-body,#33555C);border-radius:999px;padding:7px 12px;
  font-size:.74rem;font-weight:700;cursor:pointer;white-space:nowrap;
  transition:transform .12s ease,background .16s ease}
.stop-chip .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:158px}
.stop-chip:active{transform:scale(.96)}
.stop-chip.active{background:var(--grad-sea,linear-gradient(135deg,#062A33,#0E6BA8));
  color:#F1FAF6;border-color:transparent}
.stop-chip .dir{font-size:.62rem;opacity:.85;font-weight:600}
.stop-chip .warn{width:7px;height:7px;border-radius:50%;background:var(--warn-text,#C77E12);display:inline-block;flex:0 0 auto}
.stop-chip .nolive{width:7px;height:7px;border-radius:50%;border:1.5px solid currentColor;opacity:.6;display:inline-block;flex:0 0 auto}

.stop-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.stop-head .nm{font-size:1rem;font-weight:800;color:var(--t-strong,#10262B);line-height:1.25}
.stop-head .ds{font-family:var(--mono,monospace);font-size:.72rem;color:var(--accent-2,#0E6BA8);
  background:var(--aegean-100,#DCEBF7);padding:3px 9px;border-radius:999px;white-space:nowrap}
.stop-street{display:inline-block;font-size:.66rem;font-weight:800;color:var(--brass-text,#9A6B12);
  background:var(--brass-100,#FAEFD5);border-radius:999px;padding:3px 9px;margin-left:6px}
.opp-hint{font-size:.72rem;color:var(--t-muted,#5E7A80);margin:0 0 10px;line-height:1.5}
.opp-hint b{color:var(--t-body,#33555C)}
.pole-note{font-size:.72rem;line-height:1.5;margin:0 0 10px;padding:9px 11px;border-radius:11px;
  background:var(--brass-100,#FAEFD5);border:1px solid var(--brass-500,#C98A2B);color:var(--brass-text,#9A6B12)}

.arr-live-tag{display:inline-flex;align-items:center;gap:6px;font-size:.62rem;font-weight:800;
  letter-spacing:.09em;color:var(--good-text,#178A5B);margin:0 0 6px}
.arr-live-tag i{width:7px;height:7px;border-radius:50%;background:var(--good-text,#178A5B);
  animation:ka-pulse 1.7s ease-in-out infinite}
@keyframes ka-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.3);opacity:.7}}
.arr-row{display:flex;align-items:center;gap:10px;padding:11px 2px;
  border-bottom:1px solid var(--line,rgba(11,60,73,.14))}
.arr-row:last-child{border-bottom:0}
.arr-dest{font-size:.8rem;color:var(--t-body,#33555C);display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.arr-min{margin-left:auto;font-weight:800;font-size:1.08rem;color:var(--t-strong,#10262B);
  font-variant-numeric:tabular-nums;white-space:nowrap}
.cmp{font-size:.6rem;font-weight:800;padding:2px 7px;border-radius:999px;white-space:nowrap}
.cmp.W{background:var(--info-100,#DCEBF7);color:var(--info-text,#0E6BA8)}
.cmp.E{background:var(--ok-100,#DCF2E6);color:var(--good-text,#178A5B)}

.arr-state{display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:12px;
  font-size:.84rem;line-height:1.5;margin:4px 0 10px}
.arr-state b{display:block;margin-bottom:3px}
.arr-state.err{background:var(--danger-100,#FBE3DF);border:1px solid var(--bad-text,#C0392B);color:var(--bad-text,#C0392B)}
.arr-state.none{background:var(--surface-2,#E8F1EE);border:1px solid var(--line,rgba(11,60,73,.14));color:var(--t-body,#33555C)}
.arr-retry{margin-top:9px;min-height:36px;padding:6px 15px;border-radius:999px;border:1px solid currentColor;
  background:transparent;color:inherit;font-weight:800;font-size:.76rem;cursor:pointer}
.arr-retry:active{transform:scale(.96)}

.dir-groups{display:grid;gap:6px;margin:12px 0 0}
.dir-group{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:11px;
  border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE)}
.dir-group.W{border-left:3px solid var(--aegean-600,#0E6BA8)}
.dir-group.E{border-left:3px solid var(--ok-600,#178A5B)}
.dir-group.C{border-left:3px solid var(--brass-500,#C98A2B)}
.dir-group.U{border-left:3px solid var(--t-muted,#5E7A80)}
.dg-label{font-size:.64rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
.dir-group.W .dg-label{color:var(--info-text,#0E6BA8)}
.dir-group.E .dg-label{color:var(--good-text,#178A5B)}
.dir-group.C .dg-label{color:var(--brass-text,#9A6B12)}
.dir-group.U .dg-label{color:var(--t-muted,#5E7A80)}
.dg-lines{display:flex;flex-wrap:wrap;gap:5px}

.sl-chip{display:inline-flex;align-items:center;gap:6px;background:var(--surface,#fff);
  border:1px solid var(--line,rgba(11,60,73,.14));border-radius:999px;padding:3px 10px 3px 3px;
  font-size:.7rem;color:var(--t-body,#33555C);cursor:pointer}
.sl-chip:hover{border-color:var(--brass-500,#C98A2B)}
.sl-chip b{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;
  border-radius:7px;background:var(--grad-brass,linear-gradient(135deg,#E8B54A,#C98A2B));color:#041F26;font-size:.7rem}
.line-badge{display:inline-grid;place-items:center;min-width:32px;height:28px;padding:0 8px;
  border-radius:9px;background:var(--grad-brass,linear-gradient(135deg,#E8B54A,#C98A2B));
  color:#041F26;font-weight:800;font-size:.8rem;cursor:pointer}

/* Πτήσεις */
.fl-legend{display:flex;flex-wrap:wrap;gap:8px 12px;margin:0 0 10px;font-size:.66rem;color:var(--t-muted,#5E7A80)}
.fl-legend span{display:inline-flex;align-items:center;gap:5px}
.status-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}
.status-dot.scheduled{background:#8AA0B8}
.status-dot.boarding{background:#E8B54A}
.status-dot.departed{background:#1273B8}
.status-dot.arrived{background:#178A5B}
.status-dot.delayed{background:#C77E12}
.status-dot.cancelled{background:#C0392B}
.status-dot.lastcall{background:#C2417E}
.status-dot.unknown{background:#9AA5B1}

/* Banner κίνησης */
.board-card{border-left:3px solid var(--brass-500,#C98A2B)}
.board-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.board-head h3{margin:0;font-size:.9rem;font-weight:800;color:var(--t-strong,#10262B);display:flex;align-items:center;gap:8px;min-width:0}
.board-head h3 span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.board-head .refresh-btn{flex:0 0 auto}
.board-sub{font-size:.64rem;letter-spacing:.05em;text-transform:uppercase;color:var(--t-muted,#5E7A80)}
.board-item{display:flex;gap:10px;align-items:flex-start;padding:10px 2px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}
.board-item:last-child{border-bottom:0}
.board-ico{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2,#E8F1EE)}
.board-ico.road{background:var(--danger-100,#FBE3DF)}
.board-ico.road svg{stroke:var(--bad-text,#C0392B)}
.board-ico.transit{background:var(--info-100,#DCEBF7)}
.board-ico.transit svg{stroke:var(--info-text,#0E6BA8)}
.board-body{min-width:0;flex:1}
.board-kind{font-size:.6rem;letter-spacing:.1em;text-transform:uppercase;font-weight:800;color:var(--info-text,#0E6BA8)}
.board-kind.road{color:var(--bad-text,#C0392B)}
.board-title{font-size:.85rem;font-weight:600;color:var(--t-strong,#10262B);line-height:1.35;margin:2px 0}
.board-title a{color:inherit;text-decoration:none}
.board-meta{font-size:.66rem;color:var(--t-muted,#5E7A80);font-family:var(--mono,monospace)}
.board-clear{display:flex;gap:10px;align-items:center;padding:6px 2px;font-size:.82rem;color:var(--good-text,#178A5B);font-weight:600}
.board-more{margin-top:8px;width:100%;min-height:38px;border:1px solid var(--line-strong,rgba(11,60,73,.26));
  border-radius:10px;background:var(--surface-2,#E8F1EE);color:var(--t-body,#33555C);font-weight:700;font-size:.78rem;cursor:pointer}
.board-hidden{display:none}

/* Νέα */
.news-stale{background:var(--warn-100,#FBEED3);border:1px solid var(--warn-text,#C77E12);color:var(--warn-text,#C77E12);
  border-radius:12px;padding:11px 13px;font-size:.8rem;margin:0 0 12px;line-height:1.5}
.news-stale a{color:inherit;font-weight:800}
.news-src{font-size:.66rem;color:var(--t-muted,#5E7A80);margin:0 0 10px;letter-spacing:.04em}
.news-links{display:grid;gap:8px;margin-top:12px}
.news-link{display:flex;align-items:center;gap:10px;padding:12px;border-radius:12px;
  border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface,#fff);
  color:var(--t-body,#33555C);text-decoration:none}
.news-link:hover{background:var(--surface-2,#E8F1EE)}
.news-link b{display:block;font-size:.85rem;color:var(--t-strong,#10262B)}
.news-link small{display:block;font-size:.68rem;color:var(--t-muted,#5E7A80);margin-top:2px}
.news-link .nl-ico{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2,#E8F1EE)}
.news-link .nl-ico svg{stroke:var(--t-body,#33555C)}

/* Scrollbars στη γλώσσα της εφαρμογής */
.modal-body,.stop-chips,.rail{scrollbar-width:thin;
  scrollbar-color:var(--sea-600,#0F5B4F) var(--surface-2,#E8F1EE)}
.modal-body::-webkit-scrollbar,.stop-chips::-webkit-scrollbar{width:9px;height:7px}
.modal-body::-webkit-scrollbar-track,.stop-chips::-webkit-scrollbar-track{
  background:var(--surface-2,#E8F1EE);border-radius:99px}
.modal-body::-webkit-scrollbar-thumb,.stop-chips::-webkit-scrollbar-thumb{
  background:var(--grad-sea,linear-gradient(180deg,#0F5B4F,#0E6BA8));border-radius:99px}
.modal-body::-webkit-scrollbar-thumb:hover,.stop-chips::-webkit-scrollbar-thumb:hover{
  background:var(--brass-500,#C98A2B)}

@media (prefers-reduced-motion:reduce){
  .arr-live-tag i{animation:none}
  .stop-chip,.arr-retry,.ka-splash,.ka-splash-in{transition:none}
}
`;
  document.head.appendChild(s);
}

/* ------------------------------------------------------------- brand */

function makeLogoImg(src, cls, alt) {
  const img = document.createElement('img');
  img.className = cls;
  img.src = src;
  img.alt = alt || '';
  img.decoding = 'async';
  return img;
}
function installHeaderLogo() {
  const left = document.querySelector('.header-left');
  if (!left || document.getElementById('ka-logo')) return;
  const wrap = document.createElement('span');
  wrap.id = 'ka-logo';
  wrap.className = 'ka-logo';
  const img = makeLogoImg(LOGO_SMALL, 'ka-logo-img', 'Δήμος Καλαμαριάς');
  img.addEventListener('load', () => wrap.classList.add('has-img'));
  img.addEventListener('error', () => wrap.classList.remove('has-img'));
  const mono = document.createElement('span');
  mono.className = 'ka-logo-mono';
  mono.setAttribute('aria-hidden', 'true');
  mono.textContent = 'Κ';
  wrap.appendChild(img);
  wrap.appendChild(mono);
  left.insertBefore(wrap, left.firstChild);
  document.body.classList.add('ka-has-logo');
}
function installIcons() {
  const add = (rel, href, sizes) => {
    if (document.querySelector('link[rel="' + rel + '"][data-ka="1"]')) return;
    const l = document.createElement('link');
    l.rel = rel; l.href = href; l.setAttribute('data-ka', '1');
    if (sizes) l.sizes = sizes;
    document.head.appendChild(l);
  };
  add('icon', LOGO_SMALL);
  add('apple-touch-icon', LOGO_LARGE, '512x512');
}
function installBrandCard() {
  const more = document.getElementById('view-more');
  if (!more || document.getElementById('ka-brand')) return;
  const box = document.createElement('div');
  box.id = 'ka-brand';
  box.className = 'ka-brand';
  const img = makeLogoImg(LOGO_LARGE, '', 'Έμβλημα Δήμου Καλαμαριάς');
  img.addEventListener('error', () => { img.style.display = 'none'; });
  const t = document.createElement('div');
  t.className = 'kb-t';
  t.innerHTML = '<b>Καλαμαριά-info</b>' +
    '<span>Οδηγός πόλης για την Καλαμαριά. Μετρό, λεωφορεία, κίνηση, εφημερίες, πτήσεις.</span>' +
    '<em>ΕΚΔΟΣΗ ' + esc(APP_VERSION) + '</em>';
  box.appendChild(img);
  box.appendChild(t);
  more.insertBefore(box, more.firstChild);
}
function showSplash() {
  let seen = false;
  try { seen = sessionStorage.getItem('ka_splash') === '1'; } catch (e) { seen = false; }
  if (seen) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try { sessionStorage.setItem('ka_splash', '1'); } catch (e) { /* ιδιωτική λειτουργία */ }
  const el = document.createElement('div');
  el.className = 'ka-splash';
  const inner = document.createElement('div');
  inner.className = 'ka-splash-in';
  const img = makeLogoImg(LOGO_LARGE, '', '');
  img.addEventListener('error', () => { img.style.display = 'none'; });
  const b = document.createElement('b'); b.textContent = 'Καλαμαριά-info';
  const sp = document.createElement('span'); sp.textContent = 'Για την Καλαμαριά';
  inner.appendChild(img); inner.appendChild(b); inner.appendChild(sp);
  el.appendChild(inner);
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  let done = false;
  const kill = () => {
    if (done) return;
    done = true;
    el.classList.add('out');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 400);
  };
  el.addEventListener('click', kill);
  setTimeout(kill, 900);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 1600);
}

/* --------------------------------------------------- destinations / POI */

const POI = {
  'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ': { name: 'ΚΤΕΛ Μακεδονίας (Γιαννιτσών 244)', lat: 40.6544298, lon: 22.9023247 },
  'ΑΕΡΟΔΡΟΜΙΟ': { name: 'Αεροδρόμιο Θεσσαλονίκης (SKG)', lat: 40.5197, lon: 22.9709 },
  'ΚΕΝΤΡΟ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΑΡΙΣΤΟΤΕΛΟΥΣ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΔΙΚΑΣΤΗΡΙΑ': { name: 'Δικαστήρια Θεσσαλονίκης', lat: 40.6384, lon: 22.9350 },
  'ΧΑΝΘ': { name: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515 }
};
function normQ(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-ZΑ-Ω0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
function resolveDestination(q) {
  const n = normQ(q);
  if (!n) return null;
  if (n === 'ΚΤΕΛ') return POI['ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ'];
  if (POI[n]) return POI[n];
  for (const k of Object.keys(POI)) if (n.includes(k)) return POI[k];
  return null;
}

/* -------------------------------------------- lines, directions, streets */

const EAST_TERMS = ['ΧΑΛΚΙΔΙΚΗΣ', 'ΙΚΕΑ', 'ΑΕΡΟΔΡΟΜΙΟ', 'ΓΕΡΜΑΝΙΚΗ', 'ΚΡΗΝΗΣ', 'ΚΑΛΑΜΑΡΙΑ',
  'ΦΟΙΝΙΚΑΣ', 'ΜΟΥΣΧΟΥΝΤΗ', 'ΔΙΚΑΣΤΩΝ', 'ΚΗΦΙΣΙΑ'];
const WEST_TERMS = ['ΒΕΝΙΖΕΛΟΥ', 'ΠΛΑΤΕΙΑ ΕΛΕΥΘΕΡΙΑΣ', 'ΜΑΚΕΔΟΝΙΑ', 'Κ.Τ.Ε.Λ', 'Ν.Σ.ΣΤΑΘΜΟΣ',
  'ΝΕΟΣ ΣΙΔΗΡΟΔΡΟΜΙΚΟΣ', 'ΣΙΝΤΡΙΒΑΝΙ', 'ΠΑΝΕΠΙΣΤΗΜΙΟ', 'ΔΙΚΑΣΤΗΡΙΑ', 'ΑΓ. ΙΩΑΝΝΗΣ'];

const STOP_STREETS = {
  'ιερα μητροπολη ν κρηνησ και καλαμαριασ': { E: 'Χηλής', W: 'Κερασούντος' }
};
function streetKey(s) { return normGr(s).replace(/\./g, '').replace(/\s+/g, ' ').trim(); }
function streetOf(stop, dir) {
  const m = STOP_STREETS[streetKey(stop.stopName || '')];
  if (!m) return '';
  if (dir === 'E') return m.E;
  if (dir === 'W') return m.W;
  return '';
}
function streetsPair(stop) {
  const m = STOP_STREETS[streetKey(stop.stopName || '')];
  return m ? (m.E + ' (ανατολικά) · ' + m.W + ' (κέντρο)') : '';
}
function compassOf(toward) {
  const t = normGr(toward);
  if (!t) return '?';
  if (EAST_TERMS.some(k => t.includes(normGr(k)))) return 'E';
  if (WEST_TERMS.some(k => t.includes(normGr(k)))) return 'W';
  return '?';
}
function dirShort(c) {
  if (c === 'E') return '→ Ανατολικά';
  if (c === 'W') return '→ Κέντρο';
  if (c === 'C') return '↻ κυκλική';
  if (c === 'B') return '↔ και οι δύο';
  return '—';
}
function dirGroupLabel(c) {
  if (c === 'E') return 'Προς Ανατολικά · ΙΚΕΑ / Αεροδρόμιο';
  if (c === 'W') return 'Προς Κέντρο';
  if (c === 'C') return 'Κυκλικές διαδρομές';
  return 'Χωρίς καταγεγραμμένη κατεύθυνση';
}
function shortToward(t) {
  return String(t || '').replace(/^Τ\.Σ\.\s*/, 'ΤΣ ').replace(/^ΣΤΑΘΜΟΣ\s*/, 'ΣΤ. ').slice(0, 30);
}
function linesByDirection(stop) {
  const map = new Map();
  (stop.lines || []).forEach(l => {
    if (!l || !l.line) return;
    const cur = map.get(l.line) || { line: l.line, dirs: new Set(), toward: null, circular: false };
    if (l.circular) cur.circular = true;
    else {
      const c = compassOf(l.toward);
      if (c !== '?') { cur.dirs.add(c); if (!cur.toward) cur.toward = l.toward; }
      else if (!cur.toward && l.toward) cur.toward = l.toward;
    }
    map.set(l.line, cur);
  });
  const groups = { W: [], E: [], C: [], U: [] };
  map.forEach(info => {
    if (info.dirs.size === 1) groups[[...info.dirs][0]].push(info);
    else if (info.dirs.size > 1) {
      groups.W.push(Object.assign({}, info));
      groups.E.push(Object.assign({}, info));
    } else if (info.circular) groups.C.push(info);
    else groups.U.push(info);
  });
  return groups;
}
function stopDirection(stop) {
  const g = linesByDirection(stop);
  const hasW = g.W.length > 0, hasE = g.E.length > 0;
  if (hasW && hasE) return 'B';
  if (hasW) return 'W';
  if (hasE) return 'E';
  if (g.C.length) return 'C';
  return '?';
}
function pickToward(stop, lineCode) {
  const cands = (stop.lines || []).filter(l => l.line === lineCode && !l.circular);
  if (!cands.length) {
    const any = (stop.lines || []).find(l => l.line === lineCode);
    return any ? any.toward : null;
  }
  const sd = stopDirection(stop);
  if (sd === 'E' || sd === 'W') {
    const m = cands.find(l => compassOf(l.toward) === sd);
    if (m) return m.toward;
  }
  return cands[0].toward;
}

/* ---------------------------------------------- ΟΣΕΘ: και οι δύο πυλώνες */

async function loadOsethStops() {
  if (window.__osethStops) return window.__osethStops;
  try {
    const r = await fetch('data/oseth_stops.json', { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    window.__osethStops = Array.isArray(d.stops) ? d.stops : [];
  } catch (e) {
    window.__osethStops = [];
  }
  return window.__osethStops;
}
function mergePoles(stops, oseth, lat, lng) {
  const seen = new Set(stops.map(s => String(s.stop_code || '')).filter(Boolean));
  const extra = [];
  for (const st of oseth) {
    if (!st || st.lat == null || st.lon == null) continue;
    const code = String(st.stop_code || st.stop_id || '');
    if (!code || seen.has(code)) continue;
    const d = getDistance(lat, lng, st.lat, st.lon);
    if (d > 0.45) continue;
    seen.add(code);
    extra.push({
      stopName: st.stop_name,
      stopCode: st.oasth_stop_id || code,
      stop_code: code,
      in_kalamaria: !!st.in_kalamaria,
      distance: Math.round(d * 1000),
      lat: st.lat, lng: st.lon,
      lines: [], arrivals: [],
      arrivals_status: st.oasth_stop_id ? 'empty' : 'nocoverage',
      arrivals_note: ''
    });
  }
  return stops.concat(extra).sort((a, b) => a.distance - b.distance).slice(0, 8);
}

/* ------------------------------------------------------------ weather */

function setGreeting() {
  const h = athensParts().hour;
  let t = 'Καλημέρα!';
  if (h >= 12 && h < 17) t = 'Καλό μεσημέρι!';
  else if (h >= 17 && h < 21) t = 'Καλό απόγευμα!';
  else if (h >= 21 || h < 5) t = 'Καλό βράδυ!';
  const el = $('#greeting-text');
  if (el) el.textContent = t;
}
function weatherCodeToIcon(code) {
  const sun = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#EAB308" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
  const cloud = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>';
  const rain = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6M8 14v6M12 16v6"/></svg>';
  if (code === 0) return { icon: sun, text: 'Αίθριος' };
  if (code <= 3) return { icon: cloud.replace('#6B7280', '#EAB308'), text: 'Μερικώς συννεφιασμένο' };
  if (code <= 48) return { icon: cloud, text: 'Ομίχλη' };
  if (code <= 67) return { icon: rain, text: 'Βροχή' };
  if (code <= 77) return { icon: rain.replace('#3B82F6', '#E5E7EB'), text: 'Χιόνι' };
  if (code <= 82) return { icon: rain, text: 'Μπόρες' };
  if (code <= 86) return { icon: rain.replace('#3B82F6', '#E5E7EB'), text: 'Χιονοπτώσεις' };
  if (code <= 99) return { icon: rain.replace('#3B82F6', '#EAB308'), text: 'Καταιγίδα' };
  return { icon: cloud, text: '—' };
}
async function loadWeather() {
  try {
    const res = await fetch(API_BASE + '/api/weather');
    const d = await res.json();
    const c = d.current;
    if (!c) throw new Error('no current');
    const w = weatherCodeToIcon(c.weather_code);
    $('#weather-temp').textContent = Math.round(c.temperature_2m) + '°';
    $('#weather-icon').innerHTML = w.icon;
    $('#weather-text').textContent = w.text;
    $('#weather-humidity').textContent = c.relative_humidity_2m ?? '--';
    $('#weather-wind').textContent = Math.round(c.wind_speed_10m ?? 0);
    ensureStamp('#weather-card .weather-meta', 'weather-updated');
    setStamp('weather-updated', c.time, {});
    window.__now.weather = { temp: Math.round(c.temperature_2m) + '°', text: w.text };
  } catch (e) {
    const el = $('#weather-text');
    if (el) el.textContent = 'Μη διαθέσιμο';
    window.__now.weather = null;
  }
  renderNow();
}

/* ------------------------------------------------------------ traffic */

function ratioLevel(d) {
  const ff = Number(d.freeFlowSpeed) || 0;
  const r = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio);
  if (!isFinite(r)) return 'medium';
  if (r >= 0.8) return 'low';
  if (r >= 0.5) return 'medium';
  return 'high';
}
function trafficLevelClass(l) {
  if (!l) return 'medium';
  const x = l.toLowerCase();
  if (/ελεύθερ|καλ|good|low|ομαλ/.test(x)) return 'good';
  if (/υψηλ|έντον|heavy|bad|αυξημ/.test(x)) return 'bad';
  return 'medium';
}
function setRoad(id, d, lvl) {
  const el = document.getElementById(id);
  if (!el || !d || d.currentSpeed == null) return;
  el.textContent = Math.round(d.currentSpeed) + ' χλμ/ώ';
  el.className = 'road-speed ' + ({ low: 'good', medium: 'medium', high: 'bad' }[lvl || ratioLevel(d)] || 'medium');
}
async function loadTrafficHome() {
  try {
    const [tr, rr] = await Promise.all([
      fetch(API_BASE + '/api/traffic').catch(() => null),
      fetch(API_BASE + '/api/routes?lat=' + userLat + '&lng=' + userLng).catch(() => null)
    ]);
    let levelText = 'Μη διαθέσιμο', avg = 0, g = 0, y = 0, r = 0, tot = 0;
    let uSum = 0, uN = 0, upd = null, stale = false;
    if (tr && tr.ok) {
      const t = await tr.json();
      upd = t.updatedAt || t.checkedAt || null;
      stale = !!upd && (Date.now() - Date.parse(upd) > 30 * 60 * 1000);
      if (t.summary && Array.isArray(t.summary.details)) {
        const ds = t.summary.details;
        let hc = 0, mc = 0;
        ds.forEach(d => {
          const lv = ratioLevel(d);
          tot++;
          if (lv === 'low') g++;
          else if (lv === 'medium') { y++; mc++; }
          else { r++; hc++; }
          if ((Number(d.freeFlowSpeed) || 0) < 70) { uSum += Number(d.currentSpeed) || 0; uN++; }
          const n = (d.name || '').toLowerCase();
          if (n.includes('πασσαλίδη')) setRoad('speed-passalidi', d, lv);
          else if (n.includes('αντιστάσεως')) setRoad('speed-antistaseos', d, lv);
          else if (n.includes('ανδριανουπόλεως')) setRoad('speed-andrianoupoleos', d, lv);
          else if (n.includes('όλγας')) setRoad('speed-olgass', d, lv);
          else if (n.includes('γεωργικής')) setRoad('speed-georgikis', d, lv);
        });
        avg = uN ? Math.round(uSum / uN)
          : (tot ? Math.round(ds.reduce((s, d) => s + (Number(d.currentSpeed) || 0), 0) / tot) : 0);
        const ov = hc >= 2 ? 'high' : (hc === 1 || mc >= 2 ? 'medium' : 'low');
        levelText = ov === 'high' ? 'Αυξημένη κίνηση' : ov === 'medium' ? 'Μέτρια κίνηση' : 'Ομαλή ροή';
        if (stale) levelText = 'Παλαιά δεδομένα κίνησης';
      }
    }
    const le = $('#traffic-level-text');
    if (le) {
      le.textContent = levelText;
      le.className = 'level-text ' + (stale ? 'medium' : trafficLevelClass(levelText));
    }
    const av = $('#traffic-avg-speed');
    if (av) av.textContent = tot ? avg : '—';
    const gp = tot ? Math.round(g / tot * 100) : 0;
    const yp = tot ? Math.round(y / tot * 100) : 0;
    const rp = tot ? Math.round(r / tot * 100) : 0;
    const setW = (id, v) => { const e = document.getElementById(id); if (e) e.style.width = v + '%'; };
    const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v + '%'; };
    setW('bar-green', gp); setW('bar-yellow', yp); setW('bar-orange', rp);
    setT('label-green', gp); setT('label-yellow', yp); setT('label-orange', rp);
    ensureStamp('.traffic-status-card .card-title-row', 'traffic-updated');
    setStamp('traffic-updated', upd, { stale });
    const ac = $('#main-alert-card');
    if (ac) ac.hidden = true;
    window.__now.traffic = tot ? { text: levelText, tone: stale ? 'medium' : trafficLevelClass(levelText) } : null;
    if (rr && rr.ok) {
      const rd = await rr.json();
      if (rd.success && Array.isArray(rd.routes)) {
        const c = rd.routes.find(x => /αριστοτέλ|χάνθ|κέντρο|aristotel/i.test(x.name));
        const a = rd.routes.find(x => /αεροδρόμ|airport|skg/i.test(x.name));
        if (c && !c.error) {
          $('#time-center').textContent = c.time_min + ' λεπτά';
          const t = $('#tag-center');
          t.textContent = c.time_min > 18 ? 'Αυξημένη' : 'Μέτρια';
          t.className = 'tag ' + (c.time_min > 18 ? 'tag-high' : 'tag-medium');
        }
        if (a && !a.error) {
          $('#time-airport').textContent = a.time_min + ' λεπτά';
          const t = $('#tag-airport');
          t.textContent = a.time_min > 25 ? 'Αυξημένη' : 'Μέτρια';
          t.className = 'tag ' + (a.time_min > 25 ? 'tag-high' : 'tag-medium');
        }
      }
    }
  } catch (e) { console.error('Traffic home error', e); }
  renderNow();
}

/* ---------------------------------------------------------- bus card */

function busStateBlock(kind, title, detail) {
  return '<div class="arr-state ' + kind + '"><div><b>' + esc(title) + '</b>' + esc(detail) +
    '<br><button class="arr-retry" data-bus-retry="1">Ανανέωση</button></div></div>';
}
function bindBusRetry(container) {
  container.querySelectorAll('[data-bus-retry]').forEach(b => {
    b.addEventListener('click', () => loadOasthLive());
  });
}
function lineChip(info) {
  const label = info.toward ? shortToward(info.toward) : '';
  return '<span class="sl-chip"><b>' + esc(info.line) + '</b>' + esc(label) + '</span>';
}
function renderBusCard() {
  const data = window.__oasth;
  const c = $('#oasth-live-content');
  if (!c) return;
  if (!data || !Array.isArray(data.stops) || !data.stops.length) {
    c.innerHTML = busStateBlock('err', 'Δεν φορτώθηκαν οι στάσεις',
      (data && data.error) || 'Δεν ήταν δυνατή η λήψη από τον ΟΑΣΘ.');
    bindBusRetry(c);
    return;
  }
  const stops = data.stops;
  const sel = Math.min(Math.max(window.__busSel || 0, 0), stops.length - 1);
  const stop = stops[sel];
  const dir = stopDirection(stop);
  const groups = linesByDirection(stop);
  const street = streetOf(stop, dir);

  const twins = stops.filter((s, i) => i !== sel &&
    streetKey(s.stopName) === streetKey(stop.stopName) &&
    getDistance(stop.lat, stop.lng, s.lat, s.lng) < 0.25);
  const twin = twins[0] || null;

  let opp = null;
  if (!twin && (dir === 'E' || dir === 'W')) {
    opp = stops.find((s, i) => {
      if (i === sel) return false;
      const sd = stopDirection(s);
      if (sd === '?' || sd === 'B' || sd === 'C' || sd === dir) return false;
      return getDistance(stop.lat, stop.lng, s.lat, s.lng) < 0.15;
    });
  }

  const chips = stops.map((s, i) => {
    let mark = '';
    if (s.arrivals_status === 'error') mark = '<span class="warn" title="αποτυχία λήψης"></span>';
    else if (s.arrivals_status === 'nocoverage') mark = '<span class="nolive" title="χωρίς ζωντανή κάλυψη"></span>';
    return '<button class="stop-chip' + (i === sel ? ' active' : '') + '" data-stop="' + i + '" title="' + esc(s.stopName) + '">' +
      '<span class="nm">' + esc(shortName(s.stopName, 24)) + '</span>' + mark +
      '<span class="dir">' + Math.round(s.distance) + 'μ</span></button>';
  }).join('');

  const status = stop.arrivals_status || ((stop.arrivals || []).length ? 'live' : 'empty');
  let body;
  if (status === 'error') {
    body = busStateBlock('err', 'Δεν φορτώθηκαν οι αφίξεις', 'Δοκίμασε ξανά σε λίγο.');
  } else if (status === 'nocoverage') {
    body = '<div class="arr-state none"><div><b>Χωρίς ζωντανή ενημέρωση</b>' +
      'Αυτός ο πυλώνας δεν αποδίδει ζωντανές αφίξεις. Δοκίμασε τον απέναντι πυλώνα.</div></div>';
  } else if (status === 'empty') {
    body = busStateBlock('none', 'Δεν υπάρχουν ζωντανές αφίξεις αυτή τη στιγμή',
      'Δεν δηλώνεται όχημα σε προσέγγιση για τη στάση.');
  } else {
    const arr = (stop.arrivals || []).slice().sort((a, b) => a.minutes - b.minutes);
    body = '<div class="arr-live-tag"><i></i>ΖΩΝΤΑΝΕΣ ΑΦΙΞΕΙΣ</div>' + arr.map(a => {
      const toward = a.toward || pickToward(stop, a.line);
      const cc = compassOf(toward);
      const chip = (cc === 'E' || cc === 'W') ? '<span class="cmp ' + cc + '">' + esc(dirShort(cc)) + '</span>' : '';
      return '<div class="arr-row"><span class="line-badge">' + esc(a.line || '?') + '</span>' +
        '<div class="arr-dest">' + esc(toward || 'Προορισμός άγνωστος') + chip + '</div>' +
        '<span class="arr-min">' + a.minutes + '′</span></div>';
    }).join('');
  }

  const pair = streetsPair(stop);
  let poleNote = '';
  if (twin && pair) {
    const gap = Math.round(getDistance(stop.lat, stop.lng, twin.lat, twin.lng) * 1000);
    poleNote = '<p class="pole-note"><b>Δύο πυλώνες, ~' + gap + ' μ μεταξύ τους.</b><br>' + esc(pair) + '</p>';
  }

  const order = ['W', 'E', 'C', 'U'];
  const activeGroups = order.filter(k => groups[k].length);
  const dirHtml = activeGroups.length
    ? '<div class="dir-groups">' + activeGroups.map(k =>
      '<div class="dir-group ' + k + '"><span class="dg-label">' + esc(dirGroupLabel(k)) + '</span>' +
      '<span class="dg-lines">' + groups[k].map(lineChip).join('') + '</span></div>').join('') + '</div>'
    : '';

  const twinHint = twin
    ? '<p class="opp-hint">Άλλος πυλώνας ίδιας στάσης: <b>' + esc(twin.stopName) + '</b> · ' +
      Math.round(twin.distance) + ' μ' +
      (twin.arrivals_status === 'nocoverage' ? ' (χωρίς ζωντανή κάλυψη)' : ' (με ζωντανές αφίξεις)') + '</p>'
    : (opp ? '<p class="opp-hint">Απέναντι στάση: <b>' + esc(opp.stopName) + '</b></p>' : '');

  c.innerHTML =
    '<div class="stop-chips">' + chips + '</div>' +
    '<div class="stop-head"><span class="nm">' + esc(stop.stopName) +
    (street ? '<span class="stop-street">' + esc(street) + '</span>' : '') + '</span>' +
    '<span class="ds">' + Math.round(stop.distance) + ' μ</span></div>' +
    poleNote + twinHint + body + dirHtml;

  c.querySelectorAll('.stop-chip').forEach(b => {
    b.addEventListener('click', () => { window.__busSel = +b.dataset.stop; renderBusCard(); });
  });
  bindBusRetry(c);
}
async function loadOasthLive() {
  const c = $('#oasth-live-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση αφίξεων...</p>';
  try {
    const { lat, lng } = await getLocation();
    const [res, oseth] = await Promise.all([
      fetch(API_BASE + '/api/oasth/live?lat=' + lat + '&lng=' + lng, { cache: 'no-store' }),
      loadOsethStops()
    ]);
    const d = await res.json();
    if (Array.isArray(d.stops)) d.stops = mergePoles(d.stops, oseth, lat, lng);
    window.__oasth = d;
    if (window.__busSel == null) window.__busSel = 0;
    renderBusCard();
    setStamp('oasth-updated', d.updatedAt || new Date().toISOString(), { fetch: !d.updatedAt });
  } catch (e) {
    c.innerHTML = busStateBlock('err', 'Σφάλμα σύνδεσης', 'Δεν ήταν δυνατή η λήψη αφίξεων.');
    bindBusRetry(c);
  }
}

/* -------------------------------------------------------------- news */

const NEWS_LINKS = [
  ['kalamaria.gr', 'Επίσημος ιστότοπος Δήμου Καλαμαριάς', KALAMARIA_URL],
  ['ΟΣΕΘ', 'Αλλαγές δικτύου λεωφορείων & Μετρό', OSETH_URL]
];
const ICO_LINK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
function newsLinksHtml() {
  return '<div class="news-links">' + NEWS_LINKS.map(l =>
    '<a class="news-link" href="' + safeUrl(l[2]) + '" target="_blank" rel="noopener">' +
    '<span class="nl-ico">' + ICO_LINK + '</span><span><b>' + esc(l[0]) + '</b><small>' + esc(l[1]) + '</small></span></a>'
  ).join('') + '</div>';
}
function parseRssXml(xmlText) {
  const out = [];
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const nodes = doc.querySelectorAll('item');
    nodes.forEach(n => {
      const g = t => { const e = n.querySelector(t); return e ? (e.textContent || '').trim() : ''; };
      const title = g('title'), link = g('link'), pub = g('pubDate');
      if (!title || !link) return;
      const d = pub ? new Date(pub) : null;
      out.push({
        title: title.replace(/\s*-\s*(Δήμος Καλαμαριάς|kalamaria\.gr)\s*$/i, ''),
        link: link,
        date: d && !isNaN(d) ? d.toISOString() : null
      });
    });
  } catch (e) { /* άκυρο XML */ }
  return out;
}
async function fetchGoogleNews() {
  const prox = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(GNEWS_RSS);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(prox, { signal: ctrl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const xml = await r.text();
    return parseRssXml(xml);
  } finally {
    clearTimeout(timer);
  }
}
function renderNewsItems(items, source, newest) {
  const stale = newest !== null && (Date.now() - newest > 48 * 3600 * 1000);
  let html = '';
  if (stale) {
    html += '<div class="news-stale">Η ροή δεν έχει φρέσκα άρθρα' +
      ' (τελευταία δημοσίευση ' + new Date(newest).toLocaleDateString('el-GR') + ').' +
      ' <a href="' + KALAMARIA_URL + '" target="_blank" rel="noopener">Δες τα νέα στο kalamaria.gr</a></div>';
  }
  if (source) html += '<p class="news-src">Πηγή: ' + esc(source) + '</p>';
  html += items.slice(0, 12).map(i =>
    '<article class="news-card"><a href="' + safeUrl(i.link) + '" target="_blank" rel="noopener">' +
    '<h3 class="news-title">' + txt(i.title) + '</h3>' +
    '<div class="news-meta">' + (i.date ? new Date(i.date).toLocaleDateString('el-GR') : '') + '</div></a></article>'
  ).join('');
  html += newsLinksHtml();
  return html;
}
async function loadNews() {
  const c = $('#news-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση νέων...</p>';
  let items = [], source = '', newest = null;
  try {
    const res = await fetch(API_BASE + '/api/news', { cache: 'no-store' });
    const d = await res.json();
    items = Array.isArray(d.items) ? d.items : [];
    source = d.source || 'kalamaria.gr';
  } catch (e) { /* προχωράμε στο fallback */ }

  const dates = items.map(i => i.date ? Date.parse(i.date) : NaN).filter(t => !isNaN(t));
  newest = dates.length ? Math.max(...dates) : null;
  const tooOld = newest === null || (Date.now() - newest > 48 * 3600 * 1000);

  if (!items.length || tooOld) {
    try {
      const g = await fetchGoogleNews();
      if (g.length) {
        const gd = g.map(i => i.date ? Date.parse(i.date) : NaN).filter(t => !isNaN(t));
        const gNewest = gd.length ? Math.max(...gd) : null;
        if (!items.length || (gNewest && (!newest || gNewest > newest))) {
          items = g; source = 'kalamaria.gr (Google News)'; newest = gNewest;
        }
      }
    } catch (e) { /* το fallback δεν είναι διαθέσιμο */ }
  }

  if (!items.length) {
    c.innerHTML = '<div class="news-stale">Δεν βρέθηκαν άρθρα αυτή τη στιγμή.' +
      ' <a href="' + KALAMARIA_URL + '" target="_blank" rel="noopener">Άνοιγμα kalamaria.gr</a></div>' +
      newsLinksHtml();
    return;
  }
  c.innerHTML = renderNewsItems(items, source, newest);
}

/* ------------------------------------------------------------ health */

function isOpenNow(hoursString) {
  if (!hoursString) return true;
  const cur = athensNow().minutes;
  const ranges = String(hoursString).split(',').map(r => r.trim()).filter(Boolean);
  let parsedAny = false;
  for (const r of ranges) {
    const m = r.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    parsedAny = true;
    const open = (+m[1]) * 60 + (+m[2]);
    let close = (+m[3]) * 60 + (+m[4]);
    if (close === 0) close = 1440;
    if (close <= open) { if (cur >= open || cur < close) return true; }
    else if (cur >= open && cur < close) return true;
  }
  return parsedAny ? false : true;
}
const PHONE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
function mapLink(lat, lon) {
  if (lat == null || lon == null) return '';
  return '<a href="https://www.google.com/maps/dir/?api=1&destination=' + Number(lat) + ',' + Number(lon) +
    '" target="_blank" rel="noopener" style="display:inline-block;margin-top:6px;font-size:.75rem;color:var(--link,#0E6BA8);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>';
}
function distanceBadge(km) {
  if (km === 9999) return '';
  return '<span style="background:var(--aegean-100,#DCEBF7);color:var(--info-text,#0E6BA8);padding:4px 10px;border-radius:12px;font-size:.75rem;font-weight:600;white-space:nowrap;">' +
    esc(distText(km)) + '</span>';
}
async function loadHealth(type = 'pharmacies') {
  const c = $('#health-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση...</p>';
  try {
    if (type === 'pharmacies') {
      const res = await fetch(API_BASE + '/api/health');
      const d = await res.json();
      let list = (d.pharmacies || [])
        .filter(p => p && p.name && !/Φαρμακεία|Διημερεύοντα|Εφημερεύοντα/i.test(String(p.hours || '')))
        .filter(p => isOpenNow(p.hours));
      list.forEach(p => { p.distance = getDistance(userLat, userLng, p.lat, p.lon); });
      list.sort((a, b) => a.distance - b.distance);
      list = list.slice(0, 10);
      if (!list.length) { c.innerHTML = '<div class="empty-state">Δεν βρέθηκαν ανοιχτά εφημερεύοντα φαρμακεία.</div>'; return; }
      c.innerHTML = list.map(p =>
        '<div class="list-item"><div class="list-item-main"><div class="list-item-title">' + esc(p.name) + '</div>' +
        '<div class="list-item-sub">' + esc(p.address || '') + '<br>' + esc(p.hours || '') + '<br>' + mapLink(p.lat, p.lon) + '</div></div>' +
        '<div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">' +
        (p.distance === 9999 ? '<span class="list-item-sub">άγνωστη απόστ.</span>' : distanceBadge(p.distance)) +
        (p.phone ? '<a href="tel:' + safeTel(p.phone) + '" aria-label="Κλήση" style="color:var(--link,#0E6BA8);">' + PHONE_SVG + '</a>' : '') +
        '</div></div>').join('');
    } else {
      const res = await fetch(API_BASE + '/api/hospitals');
      const d = await res.json();
      const list = d.hospitals || [];
      list.forEach(h => { h.distance = getDistance(userLat, userLng, h.lat, h.lon); });
      list.sort((a, b) => a.distance - b.distance);
      c.innerHTML = '<p class="list-item-sub" style="margin:0 0 12px">Τμήματα που εφημερεύουν σήμερα. Επιβεβαιώστε τηλεφωνικά. Σε έκτακτη ανάγκη καλέστε 166 ή 112.</p>' +
        list.map(h =>
          '<div class="list-item"><div class="list-item-main"><div class="list-item-title">' + esc(h.name) + '</div>' +
          '<div class="list-item-sub">' + esc(h.address || '') + '<br>' + esc((h.specialties || []).join(' · ')) + '<br>' +
          mapLink(h.lat, h.lon) + '</div></div>' +
          '<div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">' +
          distanceBadge(h.distance) +
          (h.phone ? '<a href="tel:' + safeTel(h.phone) + '" aria-label="Κλήση" style="color:var(--link,#0E6BA8);">' + PHONE_SVG + '</a>' : '') +
          '</div></div>').join('');
    }
  } catch (e) { c.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης.</div>'; }
}
function initHealthTabs() {
  $$('.tab-mini[data-health]').forEach(b => b.addEventListener('click', () => {
    $$('.tab-mini[data-health]').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    loadHealth(b.dataset.health);
  }));
}

/* ----------------------------------------------------------- flights */

function validFlightTime(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m || +m[1] < 2000) return null;
  return m[4] + ':' + m[5];
}
function flightStatus(f, type, nowMin) {
  const raw = decodeEntities(String(f.status || '')).replace(/\s+/g, ' ').trim();
  const sched = validFlightTime(f.sched);
  const past = sched ? ((+sched.slice(0, 2)) * 60 + (+sched.slice(3, 5))) <= nowMin : false;
  if (/ακυρ|cancel/i.test(raw)) return { label: 'Ακυρώθηκε', cls: 'cancelled' };
  if (/καθυστ|delay/i.test(raw)) return { label: raw || 'Καθυστέρηση', cls: 'delayed' };
  if (/τελευταία|last call/i.test(raw)) return { label: raw, cls: 'lastcall' };
  if (/επιβιβ|boarding|gate open/i.test(raw)) return { label: raw || 'Επιβίβαση', cls: 'boarding' };
  if (/αφιξ|προσγει|landed|arrived/i.test(raw)) return { label: raw || 'Προσγειώθηκε', cls: 'arrived' };
  if (/αναχωρ|departed|en route|εν πτή/i.test(raw)) return { label: raw || 'Αναχώρησε', cls: 'departed' };
  if (raw) return { label: raw, cls: 'unknown' };
  if (type === 'arrivals') return past ? { label: 'Προσγειώθηκε', cls: 'arrived' } : { label: 'Προγραμματισμένη', cls: 'scheduled' };
  return past ? { label: 'Αναχώρησε', cls: 'departed' } : { label: 'Προγραμματισμένη', cls: 'scheduled' };
}
const FL_LEGEND = [
  ['scheduled', 'Προγραμματισμένη'], ['boarding', 'Επιβίβαση'], ['departed', 'Αναχώρησε'],
  ['arrived', 'Προσγειώθηκε'], ['delayed', 'Καθυστέρηση'], ['cancelled', 'Ακυρώθηκε']
];
async function loadAirport(type = 'arrivals') {
  const c = $('#airport-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση πτήσεων...</p>';
  try {
    const res = await fetch(API_BASE + '/api/airport', { cache: 'no-store' });
    const d = await res.json();
    const list = type === 'arrivals' ? (d.arrivals || []) : (d.departures || []);
    if (!list.length) { c.innerHTML = '<div class="empty-state">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</div>'; return; }
    const nowMin = athensNow().minutes;
    const legend = '<div class="fl-legend">' +
      FL_LEGEND.map(x => '<span><i class="status-dot ' + x[0] + '"></i>' + x[1] + '</span>').join('') + '</div>';
    c.innerHTML = legend + list.slice(0, 12).map(f => {
      const no = f.fnr || f.flight || '—';
      const dest = f.apname || '—';
      const sched = validFlightTime(f.sched);
      const esti = validFlightTime(f.esti);
      const time = esti || sched || '—';
      const sub = (esti && sched && esti !== sched) ? 'προγρ. ' + sched : '';
      const st = flightStatus(f, type, nowMin);
      return '<div class="list-item"><div class="list-item-main">' +
        '<div class="list-item-title">' + esc(f.alname || f.al || '') + ' ' + esc(no) + ' · ' + esc(dest) + '</div>' +
        '<div class="list-item-sub"><span class="status-dot ' + st.cls + '"></span>' + esc(st.label) +
        (sub ? ' · ' + esc(sub) : '') + '</div></div>' +
        '<div class="list-item-right">' + esc(time) + '</div></div>';
    }).join('');
    ensureStamp('#view-airport .card', 'airport-updated');
    const age = d.updatedAt ? Date.now() - Date.parse(d.updatedAt) : Infinity;
    setStamp('airport-updated', d.updatedAt, { stale: age > 30 * 60 * 1000 });
  } catch (e) { c.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης πτήσεων.</div>'; }
}
function initFlightTabs() {
  $$('.tab-mini[data-flight]').forEach(b => b.addEventListener('click', () => {
    $$('.tab-mini[data-flight]').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    loadAirport(b.dataset.flight);
  }));
}

/* ------------------------------------------------------------ routes */

function showRouteResult(ct, r, label) {
  ct.innerHTML = '<div style="text-align:center;padding:10px 0">' +
    '<div style="font-size:2rem;font-weight:700;color:var(--primary,#0F5B4F)">' + r.time_min + ' λεπτά</div>' +
    '<div style="color:var(--text-muted,#5E7A80);margin-top:4px">' + r.distance_km + ' χλμ</div>' +
    '<div style="margin-top:12px;font-size:.9rem">' + esc(label) + '</div></div>';
}
function initRoutes() {
  const kc = document.querySelector('.dest-chip[data-name="ΚΤΕΛ"]');
  if (kc) { kc.dataset.name = 'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ'; kc.textContent = 'ΚΤΕΛ Μακεδονίας'; }
  const extra = document.querySelector('.dest-chip[data-name="ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ"]');
  if (extra) extra.remove();
  const btn = $('#btn-calc-route');
  if (btn) btn.addEventListener('click', async () => {
    const to = $('#route-to').value.trim();
    if (!to) return;
    const rc = $('#route-result-card');
    const ct = $('#route-result-content');
    rc.hidden = false;
    ct.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
    try {
      let dest = resolveDestination(to);
      let label = dest ? dest.name : to;
      if (!dest) {
        const gr = await fetch(API_BASE + '/api/geocode?q=' + encodeURIComponent(to) +
          '&lat=' + userLat + '&lon=' + userLng + '&radius=15000');
        const g = await gr.json();
        if (!g.success) { ct.innerHTML = '<div class="empty-state">Δεν βρέθηκε η διεύθυνση.</div>'; return; }
        const far = getDistance(userLat, userLng, g.lat, g.lon);
        if (far > 60) {
          ct.innerHTML = '<div class="empty-state">Το αποτέλεσμα («' + esc(g.address || to) +
            '») απέχει ~' + Math.round(far) + ' χλμ. Δοκίμασε πιο συγκεκριμένη διεύθυνση ή γρήγορο προορισμό.</div>';
          return;
        }
        dest = { lat: g.lat, lon: g.lon };
        label = g.address || to;
      }
      const rr = await fetch(API_BASE + '/api/route-single?startLat=' + userLat + '&startLng=' + userLng +
        '&endLat=' + dest.lat + '&endLng=' + dest.lon);
      const r = await rr.json();
      if (!r.success) { ct.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού διαδρομής.</div>'; return; }
      showRouteResult(ct, r, label);
    } catch (e) { ct.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; }
  });
  $$('.dest-chip').forEach(chip => chip.addEventListener('click', () => {
    const lat = parseFloat(chip.dataset.lat);
    const lng = parseFloat(chip.dataset.lng);
    const ct = $('#route-result-content');
    $('#route-result-card').hidden = false;
    if (isFinite(lat) && isFinite(lng)) {
      ct.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
      fetch(API_BASE + '/api/route-single?startLat=' + userLat + '&startLng=' + userLng +
        '&endLat=' + lat + '&endLng=' + lng)
        .then(r => r.json())
        .then(r => {
          if (!r.success) { ct.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού.</div>'; return; }
          showRouteResult(ct, r, chip.textContent);
        })
        .catch(() => { ct.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; });
    } else {
      $('#route-to').value = chip.dataset.name;
      $('#btn-calc-route').click();
    }
  }));
}
async function saveWorkAddress() {
  const input = document.getElementById('work-address-input').value;
  const st = document.getElementById('work-address-status');
  if (!input) return;
  st.innerText = 'Αναζήτηση...';
  st.style.color = 'var(--text-muted,#5E7A80)';
  try {
    const res = await fetch(API_BASE + '/api/geocode?q=' + encodeURIComponent(input) +
      '&lat=' + userLat + '&lon=' + userLng + '&radius=15000');
    const d = await res.json();
    if (d.success) {
      workLocation = { lat: d.lat, lon: d.lon, address: d.address };
      localStorage.setItem('workLocation', JSON.stringify(workLocation));
      st.innerText = 'Αποθηκεύτηκε!';
      st.style.color = 'var(--green,#178A5B)';
      document.getElementById('work-address-input').value = d.address;
      document.getElementById('work-route-card').hidden = false;
      fetchWorkRoute();
    } else { st.innerText = 'Δεν βρέθηκε. Δοκιμάστε ξανά.'; st.style.color = 'var(--red,#C0392B)'; }
  } catch (e) { st.innerText = 'Σφάλμα δικτύου.'; st.style.color = 'var(--red,#C0392B)'; }
}
async function fetchWorkRoute() {
  const ct = document.getElementById('work-route-content');
  const card = document.getElementById('work-route-card');
  if (!workLocation) { if (card) card.hidden = true; return; }
  if (card) card.hidden = false;
  try {
    const res = await fetch(API_BASE + '/api/route-single?startLat=' + userLat + '&startLng=' + userLng +
      '&endLat=' + workLocation.lat + '&endLng=' + workLocation.lon);
    const d = await res.json();
    if (d.success) {
      ct.innerHTML = '<div style="font-size:2rem;font-weight:700;color:var(--primary,#0F5B4F);">' + d.time_min + ' λεπτά</div>' +
        '<div style="font-size:.9rem;color:var(--text-muted,#5E7A80);margin-top:4px;">' + esc(d.distance_km) + ' χλμ • ' +
        esc(String(workLocation.address || '').split(',')[0]) + '</div>';
    } else ct.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>';
  } catch (e) { ct.innerHTML = '<p class="helper-text">Σφάλμα.</p>'; }
}

/* ----------------------------------------------------- notifications */

function closeNotifications(e) {
  if (e) e.stopPropagation();
  const m = document.getElementById('notifications-modal');
  if (m) m.classList.add('hidden');
}
function notifHtml() {
  const alerts = window.__alerts || [];
  const incidents = window.__incidents || [];
  const board = window.__boardItems || [];
  let html = '';
  if (alerts.length) {
    html += '<h3 class="section-title" style="margin-top:0">Σημαντικές ανακοινώσεις</h3><ul class="eq-list" style="margin-bottom:18px">';
    alerts.forEach(a => {
      html += '<li><div class="eq-info"><strong>' + txt(a.title) + '</strong><br><small>' +
        esc(a.source || '') + (a.published_at ? ' · ' + esc(formatWhen(a.published_at)) : '') + '</small>' +
        (a.url ? '<br><a class="inline-link" href="' + safeUrl(a.url) + '" target="_blank" rel="noopener">Άνοιγμα</a>' : '') +
        '</div></li>';
    });
    html += '</ul>';
  }
  if (incidents.length) {
    html += '<h3 class="section-title">Τροχαία στην περιοχή</h3><ul class="eq-list" style="margin-bottom:18px">';
    incidents.forEach(i => {
      html += '<li><div class="eq-info"><strong>' + txt(i.title) + '</strong><br><small>' +
        esc(formatWhen(i.published_at)) + '</small>' +
        (i.url ? '<br><a class="inline-link" href="' + safeUrl(i.url) + '" target="_blank" rel="noopener">Άνοιγμα</a>' : '') +
        '</div></li>';
    });
    html += '</ul>';
  }
  if (board.length) {
    html += '<h3 class="section-title">Κίνηση &amp; Μεταφορές</h3><ul class="eq-list">';
    board.forEach(t => {
      html += '<li><div class="eq-info"><strong>' + txt(t.title) + '</strong><br><small>' +
        esc(t.kind === 'transit' ? 'ΜΜΜ' : 'Οδική κυκλοφορία') + ' · ' + esc(formatWhen(t.when)) + '</small>' +
        (t.url ? '<br><a class="inline-link" href="' + safeUrl(t.url) + '" target="_blank" rel="noopener">Άνοιγμα</a>' : '') +
        '</div></li>';
    });
    html += '</ul>';
  }
  return html || '<div class="empty-state">Δεν υπάρχουν ενεργές ειδοποιήσεις.</div>';
}
function syncBadge() {
  const n = (window.__alerts || []).length + (window.__incidents || []).length + (window.__boardItems || []).length;
  const badge = $('#notif-badge');
  if (badge) badge.hidden = n === 0;
}
async function openNotifications() {
  const modal = document.getElementById('notifications-modal');
  const ct = document.getElementById('notifications-content');
  if (!modal || !ct) return;
  modal.classList.remove('hidden');
  ct.innerHTML = notifHtml();
  await loadNotices();
  ct.innerHTML = notifHtml();
}

/* ------------------------------------------------------- «Τώρα» card */

function renderNow() {
  const M = window.KalamariaMetro;
  const list = $('#now-list');
  if (!M || !list) return;
  const a = athensParts();
  const t = { day: a.day, minutes: a.minutes };
  const slot = M.slot(t.minutes);
  const slotLabel = { morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Βράδυ' }[slot];
  const rows = [];
  const d = M.describe(M.status(t.day, t.minutes));
  rows.push({ k: 'Μετρό', v: d.headline + ', ' + d.short, tone: d.tone });
  if (window.__now.traffic) rows.push({ k: 'Κίνηση', v: window.__now.traffic.text, tone: window.__now.traffic.tone });
  if (window.__now.weather) rows.push({ k: 'Καιρός', v: window.__now.weather.temp + ' · ' + window.__now.weather.text, tone: '' });
  if (slot === 'night') rows.push({ k: 'Εφημερίες', v: 'Φαρμακεία και νοσοκομεία που εφημερεύουν απόψε', tone: '' });
  if (window.__userInside === false) rows.push({ k: 'Θέση', v: 'Βρίσκεσαι εκτός Καλαμαριάς', tone: '' });
  list.innerHTML = rows.map(r =>
    '<li><span class="k">' + esc(r.k) + '</span><span class="v ' + esc(r.tone || '') + '">' + esc(r.v) + '</span></li>').join('');
  const lb = $('#now-label');
  if (lb) lb.textContent = slotLabel + ' · ' + pad2(a.hour) + ':' + pad2(a.minute);
  const acts = {
    night: [['Εφημερεύοντα φαρμακεία', 'health', ''], ['Νοσοκομεία', 'health', 'hospitals'], ['Έκτακτη ανάγκη', '', 'emergency']],
    morning: [['Μετρό', 'metro', ''], ['Λεωφορεία', 'transit', '']],
    noon: [['Φαρμακείο τώρα', 'health', ''], ['Λεωφορεία', 'transit', '']],
    evening: [['Φαρμακείο τώρα', 'health', ''], ['Μετρό', 'metro', '']]
  }[slot];
  const ac = $('#now-actions');
  if (ac) ac.innerHTML = acts.map((x, i) => {
    const cls = 'now-action' + (i === 0 ? '' : ' secondary');
    if (x[2] === 'emergency') return '<button class="' + cls + '" data-action="emergency">' + esc(x[0]) + '</button>';
    return '<button class="' + cls + '" data-view="' + esc(x[1]) + '"' +
      (x[2] ? ' data-health="' + esc(x[2]) + '"' : '') + '>' + esc(x[0]) + '</button>';
  }).join('');
}
function renderMetroView() {
  const M = window.KalamariaMetro;
  if (!M) return;
  const t = athensNow();
  const d = M.describe(M.status(t.day, t.minutes));
  const se = $('#metro-status');
  if (se) se.innerHTML = '<div class="metro-status ' + esc(d.tone) + '"><strong>' + esc(d.headline) +
    '</strong><span>' + esc(d.detail) + '</span></div>';
  const he = $('#metro-hours');
  if (he) he.innerHTML = M.HOURS_TABLE.map(r =>
    '<div class="metro-row"><span>' + esc(r[0]) + '</span><strong>' + esc(r[1]) + '</strong></div>').join('') +
    '<p class="helper-text">Οι ώρες αφορούν την πρώτη και την τελευταία αναχώρηση από τους τερματικούς σταθμούς. Σε ενδιάμεσους σταθμούς οι ώρες διαφέρουν λίγα λεπτά.</p>';
  const st = $('#metro-stations');
  if (st) st.innerHTML = M.STATIONS.map(n =>
    '<a class="metro-station" href="' + esc(M.mapsUrl(n)) + '" target="_blank" rel="noopener">' +
    '<span class="metro-dot"></span><span class="metro-name">' + esc(n) + '</span><small>Οδηγίες περπατήματος</small></a>').join('');
  const ie = $('#metro-info');
  if (ie) ie.innerHTML =
    '<p>Συχνότητα (ενδεικτικά): περίπου κάθε ' + esc(M.HEADWAY_MAIN) + ' λεπτά στο κεντρικό τμήμα και κάθε ' +
    esc(M.HEADWAY_KALAMARIA) + ' λεπτά προς την Καλαμαριά.</p>' +
    '<p><a class="inline-link" href="' + esc(M.OFFICIAL_URL) + '" target="_blank" rel="noopener">Επίσημη ενημέρωση Μετρό Θεσσαλονίκης</a></p>';
}

/* ------------------------- banner κίνησης + έντονη ειδοποίηση ------------------------- */

const ICO_ROAD = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
const ICO_TRANSIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/><circle cx="9" cy="14" r=".8"/><circle cx="15" cy="14" r=".8"/></svg>';
const ICO_OK = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>';
const ICO_ALERT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v5M12 17.5v.5"/></svg>';
const ICO_REFRESH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';

const BOARD_BAD = ['ναοσ', 'ναου', 'ναων', 'εκκλησια', 'εκκλησιασ', 'κωνσταντινουπολ', 'τραμπ',
  'αποφυλακι', 'κρατουμεν', 'κουβα', 'βραβει', 'συναυλια', 'υπερπανσελην', 'εκθεση', 'βιβλι',
  'τροφιμ', 'αιμοδοσι', 'γιορτιν', 'εξοδοι', 'ποδοσφαιρ', 'μπασκετ', 'ολυμπιακ', 'παοκ', 'αεκ', 'σεισμ'];
function boardRelevant(it) {
  const t = normGr(it.title || '');
  return !BOARD_BAD.some(b => t.includes(b));
}
function ensureCriticalSlot() {
  let slot = document.getElementById('critical-slot');
  if (slot) return slot;
  const home = document.getElementById('view-home');
  if (!home) return null;
  slot = document.createElement('div');
  slot.id = 'critical-slot';
  home.insertBefore(slot, home.firstChild);
  return slot;
}
function renderCritical() {
  const slot = ensureCriticalSlot();
  if (!slot) return;
  const items = window.__alerts || [];
  if (!items.length) { slot.innerHTML = ''; slot.hidden = true; return; }
  slot.hidden = false;
  slot.innerHTML = items.slice(0, 2).map(a => {
    const lvl = a.level === 'warning' ? ' warn' : '';
    const tag = a.level === 'warning' ? 'ΠΡΟΣΟΧΗ' : 'ΕΚΤΑΚΤΟ';
    const title = a.url
      ? '<a href="' + safeUrl(a.url) + '" target="_blank" rel="noopener">' + txt(a.title) + '</a>'
      : txt(a.title);
    return '<div class="ka-critical' + lvl + '"><span class="kc-ico">' + ICO_ALERT + '</span>' +
      '<div class="kc-body"><div class="kc-tag">' + tag + '</div>' +
      '<div class="kc-title">' + title + '</div>' +
      '<div class="kc-meta">' + esc(a.source || '') +
      (a.published_at ? ' · ' + esc(formatWhen(a.published_at)) : '') + '</div></div></div>';
  }).join('');
}
async function loadNotices() {
  const now = Date.now();
  let manual = [], criticalManual = [];
  try {
    const res = await fetch('notices.json', { cache: 'no-store' });
    if (res.ok) {
      const items = (await res.json()).notices || [];
      const live = items.filter(n => n && n.text &&
        (!n.from || now >= Date.parse(n.from)) && (!n.to || now <= Date.parse(n.to)));
      criticalManual = live.filter(n => n.level === 'critical');
      manual = live.filter(n => n.category === 'traffic' || n.category === 'transit');
    }
  } catch (e) { /* χωρίς χειροκίνητες σημειώσεις */ }

  let board = { road: [], transit: [], updatedAt: null };
  try {
    const res = await fetch(API_BASE + '/api/traffic/board', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      if (d.success) board = { road: d.road || [], transit: d.transit || [], updatedAt: d.updatedAt || null };
    }
  } catch (e) { /* κενό board */ }

  let alerts = [];
  try {
    const res = await fetch(API_BASE + '/api/alerts', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      alerts = (d.alerts || []).filter(boardRelevant);
    }
  } catch (e) { /* καμία ανακοίνωση */ }

  let incidents = [];
  try {
    const res = await fetch(API_BASE + '/api/traffic/incidents', { cache: 'no-store' });
    if (res.ok) { const d = await res.json(); incidents = d.incidents || []; }
  } catch (e) { /* κανένα τροχαίο */ }

  window.__alerts = criticalManual.map(n => ({
    title: n.text, url: n.url || null, published_at: n.from || null,
    source: n.source || 'Επίσημη ανακοίνωση', level: 'critical'
  })).concat(alerts);
  window.__incidents = incidents;
  window.__board = { manual, board };

  renderCritical();
  renderNotices();
  syncBadge();
}
function renderNotices() {
  const { manual = [], board = { road: [], transit: [] } } = window.__board || {};
  const items = [];
  manual.forEach(n => items.push({
    kind: n.category === 'transit' ? 'transit' : 'road',
    title: n.text, url: null, when: n.from || null, source: n.source || 'Επίσημη ανακοίνωση'
  }));
  (board.transit || []).filter(boardRelevant).forEach(t =>
    items.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  (board.road || []).filter(boardRelevant).forEach(t =>
    items.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  items.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));
  window.__boardItems = items;

  const LIMIT = 3;
  const head = '<div class="board-head"><h3>' + ICO_ROAD + '<span>Κίνηση &amp; Μεταφορές</span></h3>' +
    '<button class="refresh-btn" data-action="board-refresh" aria-label="Ανανέωση">' + ICO_REFRESH + '</button></div>';
  let body;
  if (!items.length) {
    body = '<div class="board-clear">' + ICO_OK + ' Ομαλή ροή — κανένα ενεργό συμβάν.</div>';
  } else {
    body = items.map((it, i) =>
      '<div class="board-item' + (i >= LIMIT ? ' board-hidden' : '') + '">' +
      '<span class="board-ico ' + it.kind + '">' + (it.kind === 'transit' ? ICO_TRANSIT : ICO_ROAD) + '</span>' +
      '<div class="board-body"><div class="board-kind ' + it.kind + '">' +
      (it.kind === 'transit' ? 'ΜΜΜ' : 'Οδική κυκλοφορία') + '</div>' +
      '<div class="board-title">' + (it.url
        ? '<a href="' + safeUrl(it.url) + '" target="_blank" rel="noopener">' + txt(it.title) + '</a>'
        : txt(it.title)) + '</div>' +
      '<div class="board-meta">' + esc(it.source) + (it.when ? ' · ' + esc(formatWhen(it.when)) : '') + '</div>' +
      '</div></div>').join('');
    if (items.length > LIMIT) body += '<button class="board-more" data-action="board-more">Περισσότερα (' + (items.length - LIMIT) + ')</button>';
  }
  const stamp = board.updatedAt
    ? '<div class="board-sub" style="margin-top:8px">Ενημέρωση ' + esc(formatWhen(board.updatedAt)) + '</div>' : '';
  const html = '<section class="card board-card">' + head + body + stamp + '</section>';
  $$('.notice-slot').forEach(el => { el.innerHTML = html; el.hidden = false; });
}

/* -------------------------------------------------- navigation / init */

function showView(v, opts = {}) {
  $$('.tab-content').forEach(t => t.classList.remove('active'));
  $$('.nav-item').forEach(n => n.classList.remove('active'));
  const target = $('#view-' + v);
  if (target) target.classList.add('active');
  const nav = $('.nav-item[data-view="' + v + '"]');
  if (nav) nav.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'auto' });
  if (v === 'transit') loadOasthLive();
  if (v === 'news') loadNews();
  if (v === 'health') {
    const tab = opts.health === 'hospitals' ? 'hospitals' : 'pharmacies';
    $$('.tab-mini[data-health]').forEach(b => b.classList.toggle('active', b.dataset.health === tab));
    loadHealth(tab);
  }
  if (v === 'metro') renderMetroView();
  if (v === 'home') renderNow();
  if (v === 'airport') loadAirport('arrivals');
}
function initNavigation() {
  $$('.nav-item, .qa-btn, .menu-item[data-view]').forEach(b => b.addEventListener('click', e => {
    const v = b.dataset.view;
    if (v) { e.preventDefault(); showView(v, { health: b.dataset.health }); }
  }));
}
async function getLocation(opts = {}) {
  if (window.KalamariaGeo) {
    const r = await window.KalamariaGeo.detect({ address: !!opts.address });
    userLat = r.lat;
    userLng = r.lng;
    window.__userInside = r.inside;
    if (r.address) {
      const el = document.getElementById('user-address');
      if (el) el.textContent = r.address;
    }
    return r;
  }
  return new Promise(resolve => {
    if (!navigator.geolocation) { resolve({ lat: userLat, lng: userLng }); return; }
    navigator.geolocation.getCurrentPosition(
      p => { userLat = p.coords.latitude; userLng = p.coords.longitude; resolve({ lat: userLat, lng: userLng }); },
      () => resolve({ lat: userLat, lng: userLng }),
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }
    );
  });
}
function initQuickActions() {
  document.addEventListener('click', e => {
    if (e.target.closest('[data-action="emergency"]')) {
      const s = $('#emergency-sheet');
      if (!s) return;
      s.hidden = !s.hidden;
      if (!s.hidden) s.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (e.target.closest('[data-action="board-refresh"]')) { loadNotices(); return; }
    const more = e.target.closest('[data-action="board-more"]');
    if (more) {
      $$('.board-item.board-hidden').forEach(x => x.classList.remove('board-hidden'));
      more.remove();
      return;
    }
    const n = e.target.closest('.now-action[data-view]');
    if (n) showView(n.dataset.view, { health: n.dataset.health });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { setGreeting(); renderNow(); loadNotices(); }
  });
  setInterval(() => { setGreeting(); renderNow(); }, 60000);
  setInterval(loadNotices, 300000);
}
function initPWA() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    const b = $('#btn-install');
    if (!b) return;
    b.hidden = false;
    b.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      b.hidden = true;
    });
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  injectAppStyles();
  installHeaderLogo();
  installIcons();
  installBrandCard();
  showSplash();
  setGreeting();
  initNavigation();
  initHealthTabs();
  initFlightTabs();
  initRoutes();
  initPWA();
  initQuickActions();
  renderNow();
  loadNotices();
  $$('.qa-btn[data-view="transit"], .qa-btn[data-view="metro"]').forEach(b => b.remove());
  if (workLocation) {
    const card = document.getElementById('work-route-card');
    if (card) card.hidden = false;
    const inp = document.getElementById('work-address-input');
    if (inp) inp.value = workLocation.address || '';
  }
  const rt = $('#btn-refresh-traffic');
  if (rt) rt.addEventListener('click', loadTrafficHome);
  const ro = $('#btn-refresh-oasth');
  if (ro) ro.addEventListener('click', loadOasthLive);
  const ar = $('#btn-alert-route');
  if (ar) ar.addEventListener('click', () => showView('routes'));
  const nb = $('#btn-notifications');
  if (nb) nb.addEventListener('click', openNotifications);
  try { await getLocation({ address: false }); } catch (e) { /* προεπιλεγμένο κέντρο */ }
  loadWeather();
  loadTrafficHome();
  fetchWorkRoute();
});