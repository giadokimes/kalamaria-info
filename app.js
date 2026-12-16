/**
 * Καλαμαριά-info — Frontend
 * Version 1.18
 *
 * ΑΜΕΤΑΒΛΗΤΑ (κόκκινη γραμμή):
 *  - Κανένα endpoint, παράμετρος, secret ή ροή live δεδομένων δεν αλλάζει.
 *  - Οι αφίξεις έρχονται από /api/oasth/live με τους εσωτερικούς κωδικούς του worker.
 *  - Το lines-modal.js μένει ανεξάρτητο· τα .line-badge / .sl-chip παραμένουν clickable.
 *
 * Τι διορθώνει αυτή η έκδοση:
 *  - Κατεύθυνση ΑΝΑ ΓΡΑΜΜΗ αντί για ένα ασαφές «και οι δύο» στη στάση.
 *    Οι κυκλικές γραμμές δεν βγάζουν ψεύτικο προορισμό· σημειώνονται «κυκλική».
 *  - Το στατικό ωράριο καλύπτει όλες τις γραμμές της στάσης, με αντιστοίχιση
 *    παλιών κωδικών (6 -> 06A/06B, 7 -> 07T) και ρητή ένδειξη όταν λείπει.
 *  - «Δεν αναφέρονται οχήματα» αντί για τον ισχυρισμό «δεν υπάρχει δρομολόγιο».
 *  - Σωστή στοίχιση/αναγνωσιμότητα των ωραρίων, χρόνοι ως pills.
 */

const API_BASE = 'https://kalamaria-api.sinoriakos.workers.dev';
const DATA_BASE = 'data/';
const OSETH_URL = 'https://oseth.com.gr/';
const KALAMARIA_URL = 'https://kalamaria.gr';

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

function athensParts() {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Athens', weekday: 'short', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  const g = t => (p.find(x => x.type === t) || {}).value;
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = parseInt(g('hour'), 10) % 24;
  const minute = parseInt(g('minute'), 10);
  return {
    day: days[g('weekday')],
    minutes: hour * 60 + minute,
    ymd: g('year') + g('month') + g('day'),
    hhmm: String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0')
  };
}
function athensNow() { const a = athensParts(); return { day: a.day, minutes: a.minutes }; }

function shiftYmd(ymd, deltaDays) {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
function weekdayOfYmd(ymd) {
  return new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
}
function formatTime(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return '—'; }
}
function formatWhen(d) {
  if (!d) return '';
  const x = new Date(d);
  if (isNaN(x)) return '';
  const same = x.toDateString() === new Date().toDateString();
  const time = x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  return same ? time : x.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + time;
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
  const hhmm = d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  el.textContent = (opts.stale ? 'παλαιό · ' : '') + (opts.fetch ? 'λήψη ' : 'ενημ. ') + hhmm;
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

let userLat = 40.5816;
let userLng = 22.9517;
let deferredPrompt = null;
let workLocation = null;
try { workLocation = JSON.parse(localStorage.getItem('workLocation')) || null; } catch (e) { workLocation = null; }

/* --------------------------------------------------------- design layer */

function injectAppStyles() {
  if (document.getElementById('app-styles-118')) return;
  const s = document.createElement('style');
  s.id = 'app-styles-118';
  s.textContent = `
:root{
  --ka-sea:#0F5B4F; --ka-sea-deep:#062A33; --ka-brass:#C98A2B; --ka-brass-lt:#E8B54A;
  --ka-aegean:#0E6BA8; --ka-ok:#178A5B; --ka-warn:#C77E12; --ka-bad:#C0392B;
  --ka-ink:var(--t-strong,#10262B); --ka-body:var(--t-body,#33555C); --ka-mut:var(--t-muted,#5E7A80);
  --ka-surf:var(--surface,#fff); --ka-surf2:var(--surface-2,#E8F1EE);
  --ka-line:var(--line,rgba(11,60,73,.14)); --ka-line2:var(--line-strong,rgba(11,60,73,.26));
}
.timestamp{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:right}
.timestamp.stale{color:var(--ka-bad);font-weight:700}
.card-title-row{flex-wrap:wrap}

.now-card .timestamp{background:rgba(4,31,38,.62);border-color:rgba(255,255,255,.34);color:#EAF6F2}
.now-list li{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.26)}
.now-list .k{color:#D8F0E8}
.now-list .v{color:#F6FCFA}
.now-list .v.good{color:#9FF0C0}
.now-list .v.medium{color:#FFD98A}
.now-list .v.bad{color:#FFB0A3}

.stop-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
.stop-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--ka-line);
  background:var(--ka-surf2);color:var(--ka-body);border-radius:999px;padding:7px 12px;
  font-size:.74rem;font-weight:700;cursor:pointer;transition:transform .14s ease,box-shadow .14s ease}
.stop-chip:hover{box-shadow:0 2px 10px rgba(4,31,38,.14)}
.stop-chip:active{transform:scale(.96)}
.stop-chip.active{background:linear-gradient(135deg,var(--ka-sea-deep),var(--ka-aegean));
  color:#F1FAF6;border-color:transparent}
.stop-chip .dir{font-size:.62rem;opacity:.88;font-weight:600}
.stop-chip .warn{width:7px;height:7px;border-radius:50%;background:var(--ka-warn);display:inline-block}

.stop-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.stop-head .nm{font-size:1.05rem;font-weight:800;color:var(--ka-ink);line-height:1.25}
.stop-head .ds{font-family:var(--mono,monospace);font-size:.74rem;color:var(--ka-aegean);
  background:var(--aegean-100,#DCEBF7);padding:3px 9px;border-radius:999px;white-space:nowrap}
.opp-hint{font-size:.72rem;color:var(--ka-mut);margin:0 0 10px;line-height:1.45}
.opp-hint b{color:var(--ka-body)}

.dir-groups{display:grid;gap:7px;margin:0 0 12px}
.dir-group{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:12px;
  border:1px solid var(--ka-line);background:var(--ka-surf2)}
.dir-group.W{border-left:3px solid var(--ka-aegean)}
.dir-group.E{border-left:3px solid var(--ka-ok)}
.dir-group.C{border-left:3px solid var(--ka-brass)}
.dir-group.U{border-left:3px solid var(--ka-mut)}
.dg-label{font-size:.66rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;white-space:nowrap}
.dir-group.W .dg-label{color:var(--ka-aegean)}
.dir-group.E .dg-label{color:var(--ka-ok)}
.dir-group.C .dg-label{color:var(--ka-warn)}
.dir-group.U .dg-label{color:var(--ka-mut)}
.dg-lines{display:flex;flex-wrap:wrap;gap:5px}

.arr-live-tag{display:inline-flex;align-items:center;gap:6px;font-size:.62rem;font-weight:800;
  letter-spacing:.09em;color:var(--ka-ok);margin:0 0 6px}
.arr-live-tag i{width:7px;height:7px;border-radius:50%;background:var(--ka-ok);
  box-shadow:0 0 8px rgba(23,138,91,.65);animation:ka-pulse 1.7s ease-in-out infinite}
@keyframes ka-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.35);opacity:.75}}

.arr-row{display:flex;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid var(--ka-line)}
.arr-row:last-child{border-bottom:0}
.arr-dest{font-size:.75rem;color:var(--ka-body);display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.arr-min{margin-left:auto;font-weight:800;font-size:1.02rem;color:var(--ka-ink);
  font-variant-numeric:tabular-nums;white-space:nowrap}
.cmp{font-size:.6rem;font-weight:800;padding:2px 7px;border-radius:999px;white-space:nowrap}
.cmp.W{background:var(--info-100,#DCEBF7);color:var(--ka-aegean)}
.cmp.E{background:var(--ok-100,#DCF2E6);color:var(--ka-ok)}
.cmp.C{background:var(--warn-100,#FBEED3);color:var(--ka-warn)}

.arr-state{display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:12px;
  font-size:.82rem;line-height:1.5;margin:4px 0 10px}
.arr-state b{display:block;margin-bottom:3px}
.arr-state.err{background:var(--danger-100,#FBE3DF);border:1px solid var(--ka-bad);color:#8f2b20}
.arr-state.none{background:var(--ka-surf2);border:1px solid var(--ka-line);color:var(--ka-body)}
.arr-state small{opacity:.85}
.arr-retry{margin-top:9px;min-height:36px;padding:6px 15px;border-radius:999px;border:1px solid currentColor;
  background:transparent;color:inherit;font-weight:800;font-size:.76rem;cursor:pointer}
.arr-retry:active{transform:scale(.96)}

.sl-chip{display:inline-flex;align-items:center;gap:6px;background:var(--ka-surf);
  border:1px solid var(--ka-line);border-radius:999px;padding:3px 10px 3px 3px;
  font-size:.7rem;color:var(--ka-body);cursor:pointer}
.sl-chip:hover{border-color:var(--ka-brass)}
.sl-chip b{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;
  border-radius:7px;background:linear-gradient(135deg,var(--ka-brass-lt),var(--ka-brass));
  color:#041F26;font-size:.7rem}
.line-badge{display:inline-grid;place-items:center;min-width:30px;height:26px;padding:0 8px;
  border-radius:9px;background:linear-gradient(135deg,var(--ka-brass-lt),var(--ka-brass));
  color:#041F26;font-weight:800;font-size:.78rem;cursor:pointer}

.sched-box{margin-top:12px;border:1px solid var(--ka-line2);border-radius:14px;overflow:hidden;background:var(--ka-surf)}
.sched-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  padding:9px 12px;background:var(--warn-100,#FBEED3);border-bottom:1px solid var(--ka-line)}
.sched-tag{font-size:.6rem;font-weight:800;letter-spacing:.09em;color:var(--ka-warn)}
.sched-head small{font-size:.64rem;color:var(--ka-warn);opacity:.9}
.sched-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--ka-line)}
.sched-row:last-of-type{border-bottom:0}
.sched-dest{font-size:.72rem;color:var(--ka-body);min-width:0;flex:1;line-height:1.35}
.sched-times{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end}
.tp{font-size:.74rem;font-weight:800;font-variant-numeric:tabular-nums;padding:3px 9px;border-radius:999px;
  background:var(--ka-surf2);color:var(--ka-ink);border:1px solid var(--ka-line);white-space:nowrap}
.tp.soon{background:var(--ok-100,#DCF2E6);color:var(--ka-ok);border-color:transparent}
.sched-none{font-size:.7rem;color:var(--ka-mut);font-style:italic}
.sched-note{font-size:.66rem;color:var(--ka-mut);margin:0;padding:9px 12px;line-height:1.5;background:var(--ka-surf2)}
.sched-note a{color:var(--ka-body);font-weight:700}

.fl-legend{display:flex;flex-wrap:wrap;gap:8px 12px;margin:0 0 10px;font-size:.66rem;color:var(--ka-mut)}
.fl-legend span{display:inline-flex;align-items:center;gap:5px}
.status-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}
.status-dot.scheduled{background:#8AA0B8}
.status-dot.boarding{background:#E8B54A;box-shadow:0 0 8px rgba(232,181,74,.6)}
.status-dot.departed{background:#1273B8;box-shadow:0 0 8px rgba(18,115,184,.6)}
.status-dot.arrived{background:#178A5B;box-shadow:0 0 8px rgba(23,138,91,.6)}
.status-dot.delayed{background:#C77E12;box-shadow:0 0 8px rgba(199,126,18,.6)}
.status-dot.cancelled{background:#C0392B;box-shadow:0 0 8px rgba(192,57,43,.6)}
.status-dot.lastcall{background:#C2417E;box-shadow:0 0 8px rgba(194,65,126,.6)}
.status-dot.unknown{background:#9AA5B1}

.board-card{border-left:4px solid var(--ka-brass)}
.board-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap}
.board-head h3{margin:0;font-size:.95rem;font-weight:800;color:var(--ka-ink);display:flex;align-items:center;gap:8px}
.board-sub{font-size:.66rem;letter-spacing:.07em;text-transform:uppercase;color:var(--ka-mut)}
.board-item{display:flex;gap:10px;align-items:flex-start;padding:10px 2px;border-bottom:1px solid var(--ka-line)}
.board-item:last-child{border-bottom:0}
.board-ico{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--ka-surf2)}
.board-ico.road{background:var(--danger-100,#FBE3DF)}
.board-ico.road svg{stroke:var(--ka-bad)}
.board-ico.transit{background:var(--info-100,#DCEBF7)}
.board-ico.transit svg{stroke:var(--ka-aegean)}
.board-body{min-width:0;flex:1}
.board-kind{font-size:.6rem;letter-spacing:.1em;text-transform:uppercase;font-weight:800;color:var(--ka-aegean)}
.board-kind.road{color:var(--ka-bad)}
.board-title{font-size:.85rem;font-weight:600;color:var(--ka-ink);line-height:1.35;margin:2px 0}
.board-title a{color:inherit;text-decoration:none}
.board-title a:hover{color:var(--ka-aegean)}
.board-meta{font-size:.66rem;color:var(--ka-mut);font-family:var(--mono,monospace)}
.board-clear{display:flex;gap:10px;align-items:center;padding:6px 2px;font-size:.82rem;color:var(--ka-ok);font-weight:600}
.board-more{margin-top:8px;width:100%;min-height:38px;border:1px solid var(--ka-line2);border-radius:10px;
  background:var(--ka-surf2);color:var(--ka-body);font-weight:700;font-size:.78rem;cursor:pointer}
.board-hidden{display:none}

.news-stale{background:var(--warn-100,#FBEED3);border:1px solid var(--ka-warn);color:#8a5a0d;
  border-radius:12px;padding:11px 13px;font-size:.8rem;margin:0 0 12px;line-height:1.5}
.news-stale a{color:#8a5a0d;font-weight:800}

.modal-body{scrollbar-width:thin;scrollbar-color:var(--ka-sea) var(--ka-surf2)}
.modal-body::-webkit-scrollbar{width:9px}
.modal-body::-webkit-scrollbar-track{background:var(--ka-surf2);border-radius:999px}
.modal-body::-webkit-scrollbar-thumb{background:linear-gradient(180deg,var(--ka-sea),var(--ka-aegean));border-radius:999px}

@media (prefers-reduced-motion:reduce){
  .arr-live-tag i{animation:none}
  .stop-chip,.arr-retry{transition:none}
}
`;
  document.head.appendChild(s);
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

/* -------------------------------------------- lines, directions, aliases */

const EAST_TERMS = ['ΧΑΛΚΙΔΙΚΗΣ', 'ΙΚΕΑ', 'ΑΕΡΟΔΡΟΜΙΟ', 'ΓΕΡΜΑΝΙΚΗ', 'ΚΡΗΝΗΣ', 'ΚΑΛΑΜΑΡΙΑ',
  'ΦΟΙΝΙΚΑΣ', 'ΜΟΥΣΧΟΥΝΤΗ', 'ΔΙΚΑΣΤΩΝ', 'ΚΗΦΙΣΙΑ'];
const WEST_TERMS = ['ΒΕΝΙΖΕΛΟΥ', 'ΠΛΑΤΕΙΑ ΕΛΕΥΘΕΡΙΑΣ', 'ΜΑΚΕΔΟΝΙΑ', 'Κ.Τ.Ε.Λ', 'Ν.Σ.ΣΤΑΘΜΟΣ',
  'ΝΕΟΣ ΣΙΔΗΡΟΔΡΟΜΙΚΟΣ', 'ΣΙΝΤΡΙΒΑΝΙ', 'ΠΑΝΕΠΙΣΤΗΜΙΟ', 'ΔΙΚΑΣΤΗΡΙΑ', 'ΑΓ. ΙΩΑΝΝΗΣ'];

// Παλιοί κωδικοί ΟΑΣΘ -> υποψήφιοι κωδικοί ΟΣΕΘ (μετά την Απόφ. 47/2026).
const LINE_ALIASES = {
  '6': ['6A', '6B'],
  '7': ['7T'],
  '4': ['4A', '4B', '4E', '4M'],
  '5': ['5', '5A', '5B'],
  '33': ['33', '33A', '33B'],
  '39': ['39', '39A', '39B', '39Σ'],
  '1N': ['1N', '01N'],
  '1X': ['1X', '01X'],
  '2K': ['2K'], '3K': ['3K'], '45Y': ['45Y']
};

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

/** Ομαδοποιεί τις γραμμές μιας στάσης ανά πραγματική κατεύθυνση. */
function linesByDirection(stop) {
  const map = new Map();
  (stop.lines || []).forEach(l => {
    if (!l || !l.line) return;
    const cur = map.get(l.line) || { line: l.line, dirs: new Set(), toward: null, circular: false };
    if (l.circular) {
      cur.circular = true;
    } else {
      const c = compassOf(l.toward);
      if (c !== '?') {
        cur.dirs.add(c);
        if (!cur.toward) cur.toward = l.toward;
      } else if (!cur.toward && l.toward) {
        cur.toward = l.toward;
      }
    }
    map.set(l.line, cur);
  });

  const groups = { W: [], E: [], C: [], U: [] };
  map.forEach(info => {
    if (info.dirs.size === 1) {
      const d = [...info.dirs][0];
      groups[d].push(info);
    } else if (info.dirs.size > 1) {
      // Η ίδια γραμμή εξυπηρετεί και τις δύο ροές από αυτό το σημείο.
      groups.W.push(Object.assign({}, info, { forced: 'W' }));
      groups.E.push(Object.assign({}, info, { forced: 'E' }));
    } else if (info.circular) {
      groups.C.push(info);
    } else {
      groups.U.push(info);
    }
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

/* ------------------------------------- static GTFS timetable (fallback) */

const staticCache = {};
async function loadStaticJson(path) {
  if (staticCache[path] !== undefined) return staticCache[path];
  try {
    const r = await fetch(DATA_BASE + path, { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    staticCache[path] = await r.json();
  } catch (e) {
    staticCache[path] = null;
  }
  return staticCache[path];
}
function serviceActive(cal, sid, ymd) {
  const s = cal && cal.services && cal.services[sid];
  if (!s) return false;
  if ((s.removed_dates || []).includes(ymd)) return false;
  if ((s.added_dates || []).includes(ymd)) return true;
  const w = s.weekly;
  if (!w || !s.start_date || !s.end_date) return false;
  if (ymd < s.start_date || ymd > s.end_date) return false;
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  return String(w[names[weekdayOfYmd(ymd)]]) === '1';
}
function gtfsSeconds(t) {
  const m = String(t || '').trim().match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (m[3] ? +m[3] : 0);
}

/** Επόμενες αναχωρήσεις ανά γραμμή για τη συγκεκριμένη στάση. */
async function scheduleForStop(stop) {
  const lines = [...new Set((stop.lines || []).map(l => l.line).filter(Boolean))];
  if (!stop.stop_code || !lines.length) return [];
  const [idx, cal] = await Promise.all([
    loadStaticJson('timetable_index.json'),
    loadStaticJson('service_calendar.json')
  ]);
  if (!idx || !cal || !Array.isArray(idx.lines)) return [];

  const a = athensParts();
  const nowSec = a.minutes * 60;
  const today = a.ymd;
  const yesterday = shiftYmd(today, -1);
  const rows = [];

  for (const line of lines.slice(0, 8)) {
    const candidates = [line].concat(LINE_ALIASES[line] || []);
    const metas = idx.lines.filter(m => candidates.includes(m.match_key));
    const times = [];
    let display = line;
    let dest = null;

    for (const meta of metas) {
      const file = String(meta.file || '').replace(/^data\//, '');
      const data = await loadStaticJson(file);
      if (!data || !Array.isArray(data.entries)) continue;
      const entries = data.entries.filter(e => String(e.stop_code) === String(stop.stop_code));
      if (!entries.length) continue;
      if (!dest) {
        const t = pickToward(stop, line);
        dest = t || null;
      }
      display = meta.display || display;
      for (const e of entries) {
        for (const sid of Object.keys(e.by_service || {})) {
          for (const t of e.by_service[sid]) {
            const sec = gtfsSeconds(t);
            if (sec == null) continue;
            if (sec >= 86400) {
              if (serviceActive(cal, sid, yesterday)) {
                const rel = sec - 86400 - nowSec;
                if (rel >= -60 && rel <= 6 * 3600) times.push(rel);
              }
              if (serviceActive(cal, sid, today)) {
                const rel = sec - nowSec;
                if (rel >= -60 && rel <= 6 * 3600) times.push(rel);
              }
            } else if (serviceActive(cal, sid, today)) {
              const rel = sec - nowSec;
              if (rel >= -60 && rel <= 6 * 3600) times.push(rel);
            }
          }
        }
      }
    }

    times.sort((x, y) => x - y);
    const uniq = [];
    const seen = new Set();
    for (const t of times) {
      const k = Math.round(t / 60);
      if (seen.has(k)) continue;
      seen.add(k);
      uniq.push(t);
      if (uniq.length === 3) break;
    }
    rows.push({ line, display, dest, times: uniq, found: metas.length > 0 });
  }
  return rows;
}

function renderSchedule(rows) {
  if (!rows || !rows.length) return '';
  const body = rows.map(r => {
    const times = r.times.length
      ? '<div class="sched-times">' + r.times.map(t =>
          '<span class="tp' + (t <= 120 ? ' soon' : '') + '">' +
          (t <= 60 ? 'τώρα' : Math.round(t / 60) + '′') + '</span>').join('') + '</div>'
      : '<span class="sched-none">' + (r.found ? 'κανένα δρομολόγιο τις επόμενες ώρες' : 'χωρίς διαθέσιμο ωράριο') + '</span>';
    const dest = r.dest ? esc(shortToward(r.dest)) : 'προορισμός άγνωστος';
    return '<div class="sched-row"><span class="line-badge">' + esc(r.display) + '</span>' +
      '<span class="sched-dest">' + dest + '</span>' + times + '</div>';
  }).join('');

  return '<div class="sched-box">' +
    '<div class="sched-head"><span class="sched-tag">ΚΑΤΑ ΠΡΟΓΡΑΜΜΑ · ΟΧΙ ΖΩΝΤΑΝΑ</span>' +
    '<small>επόμενες αναχωρήσεις</small></div>' + body +
    '<p class="sched-note">Στατικό ωράριο από το επίσημο GTFS του ΟΣΕΘ, για τη σημερινή ημέρα. ' +
    'Δεν αντικαθιστά τις ζωντανές αφίξεις. <a href="' + OSETH_URL + '" target="_blank" rel="noopener">Επίσημη ενημέρωση</a>.</p>' +
    '</div>';
}

/* ------------------------------------------------------------ weather */

function setGreeting() {
  const h = Math.floor(athensNow().minutes / 60);
  let t = 'Καλημέρα!';
  if (h >= 12 && h < 17) t = 'Καλό μεσημέρι!';
  else if (h >= 17 && h < 22) t = 'Καλό απόγευμα!';
  else if (h >= 22 || h < 5) t = 'Καλό βράδυ!';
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
  } catch (e) {
    const el = $('#weather-text');
    if (el) el.textContent = 'Μη διαθέσιμο';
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
  } catch (e) {
    console.error('Traffic home error', e);
  }
  renderNow();
}

/* ---------------------------------------------------------- bus card */

function busErrorBlock(title, detail, note) {
  return '<div class="arr-state err"><div><b>' + esc(title) + '</b>' + esc(detail) +
    (note ? '<br><small>' + esc(note) + '</small>' : '') +
    '<br><button class="arr-retry" data-bus-retry="1">Δοκίμασε ξανά</button></div></div>';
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
    c.innerHTML = busErrorBlock('Δεν φορτώθηκαν οι στάσεις',
      (data && data.error) || 'Δεν ήταν δυνατή η λήψη από τον ΟΑΣΘ.', '');
    bindBusRetry(c);
    return;
  }

  const stops = data.stops;
  const sel = Math.min(Math.max(window.__busSel || 0, 0), stops.length - 1);
  const stop = stops[sel];
  const dir = stopDirection(stop);
  const groups = linesByDirection(stop);

  let opp = null;
  if (dir === 'E' || dir === 'W') {
    opp = stops.find((s, i) => {
      if (i === sel) return false;
      const sd = stopDirection(s);
      if (sd === '?' || sd === 'B' || sd === 'C' || sd === dir) return false;
      return getDistance(stop.lat, stop.lng, s.lat, s.lng) < 0.15;
    });
  }

  const chips = stops.map((s, i) => {
    const warn = s.arrivals_status === 'error' ? '<span class="warn" title="αποτυχία λήψης"></span>' : '';
    return '<button class="stop-chip' + (i === sel ? ' active' : '') + '" data-stop="' + i + '">' +
      esc(s.stopName) + warn +
      '<span class="dir">' + esc(dirShort(stopDirection(s))) + ' · ' + Math.round(s.distance) + 'μ</span></button>';
  }).join('');

  const order = ['W', 'E', 'C', 'U'];
  const activeGroups = order.filter(k => groups[k].length);
  let dirHtml = '';
  if (activeGroups.length) {
    dirHtml = '<div class="dir-groups">' + activeGroups.map(k =>
      '<div class="dir-group ' + k + '"><span class="dg-label">' + esc(dirGroupLabel(k)) + '</span>' +
      '<span class="dg-lines">' + groups[k].map(lineChip).join('') + '</span></div>'
    ).join('') + '</div>';
  }

  const status = stop.arrivals_status || ((stop.arrivals || []).length ? 'live' : 'empty');
  let body = '';

  if (status === 'error') {
    body = busErrorBlock('Δεν φορτώθηκαν οι αφίξεις αυτής της στάσης',
      'Η υπηρεσία ΟΑΣΘ δεν απάντησε σωστά. Αυτό δεν σημαίνει ότι δεν υπάρχουν λεωφορεία.',
      stop.arrivals_note || '');
  } else if (status === 'empty') {
    body = '<div class="arr-state none"><div><b>Δεν αναφέρονται οχήματα τώρα</b>' +
      'Ο ΟΑΣΘ απάντησε κανονικά, αλλά δεν δηλώνει όχημα σε προσέγγιση. ' +
      'Δες παρακάτω τις αναχωρήσεις κατά πρόγραμμα.</div></div>';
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

  c.innerHTML =
    '<div class="stop-chips">' + chips + '</div>' +
    '<div class="stop-head"><span class="nm">' + esc(stop.stopName) + '</span>' +
    '<span class="ds">' + Math.round(stop.distance) + ' μ μακριά</span></div>' +
    (opp ? '<p class="opp-hint">Απέναντι στάση, αντίθετη κατεύθυνση: <b>' + esc(opp.stopName) + '</b></p>' : '') +
    dirHtml + body + '<div id="bus-sched"></div>';

  c.querySelectorAll('.stop-chip').forEach(b => {
    b.addEventListener('click', () => { window.__busSel = +b.dataset.stop; renderBusCard(); });
  });
  bindBusRetry(c);

  const token = (window.__schedToken = (window.__schedToken || 0) + 1);
  scheduleForStop(stop).then(rows => {
    if (token !== window.__schedToken) return;
    const box = document.getElementById('bus-sched');
    if (box && rows && rows.length) box.innerHTML = renderSchedule(rows);
  }).catch(() => {});
}

async function loadOasthLive() {
  const c = $('#oasth-live-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση αφίξεων...</p>';
  try {
    const { lat, lng } = await getLocation();
    const res = await fetch(API_BASE + '/api/oasth/live?lat=' + lat + '&lng=' + lng, { cache: 'no-store' });
    const d = await res.json();
    window.__oasth = d;
    if (window.__busSel == null) window.__busSel = 0;
    renderBusCard();
    setStamp('oasth-updated', d.updatedAt || new Date().toISOString(), { fetch: !d.updatedAt });
  } catch (e) {
    c.innerHTML = busErrorBlock('Σφάλμα σύνδεσης', 'Δεν ήταν δυνατή η λήψη αφίξεων από τον ΟΑΣΘ.', '');
    bindBusRetry(c);
  }
}

/* -------------------------------------------------------------- news */

async function loadNews() {
  const c = $('#news-content');
  if (!c) return;
  c.innerHTML = '<p class="loading-text">Φόρτωση νέων...</p>';
  try {
    const res = await fetch(API_BASE + '/api/news', { cache: 'no-store' });
    const d = await res.json();
    const items = d.items || [];
    const dates = items.map(i => i.date ? Date.parse(i.date) : NaN).filter(t => !isNaN(t));
    const newest = dates.length ? Math.max(...dates) : null;
    const stale = newest !== null && (Date.now() - newest > 48 * 3600 * 1000);
    if (stale || !items.length) {
      c.innerHTML = '<div class="news-stale">Τα νέα του Δήμου δεν ανανεώνονται αυτή τη στιγμή' +
        (newest ? ' (τελευταία δημοσίευση ' + new Date(newest).toLocaleDateString('el-GR') + ')' : '') +
        '. <a href="' + KALAMARIA_URL + '" target="_blank" rel="noopener">Δες τα νέα στο kalamaria.gr</a></div>';
      return;
    }
    c.innerHTML = items.slice(0, 10).map(i =>
      '<article class="news-card"><a href="' + safeUrl(i.link) + '" target="_blank" rel="noopener">' +
      '<h3 class="news-title">' + txt(i.title) + '</h3>' +
      '<div class="news-meta">' + (i.date ? new Date(i.date).toLocaleDateString('el-GR') : '') + '</div></a></article>'
    ).join('');
  } catch (e) {
    c.innerHTML = '<div class="news-stale">Σφάλμα φόρτωσης νέων. <a href="' + KALAMARIA_URL +
      '" target="_blank" rel="noopener">kalamaria.gr</a></div>';
  }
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
    '" target="_blank" rel="noopener" style="display:inline-block;margin-top:6px;font-size:.75rem;color:var(--primary);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>';
}
function distanceBadge(km) {
  if (km === 9999) return '';
  return '<span style="background:#E0F2FE;color:#0369A1;padding:4px 10px;border-radius:12px;font-size:.75rem;font-weight:600;white-space:nowrap;">' +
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
      if (!list.length) {
        c.innerHTML = '<div class="empty-state">Δεν βρέθηκαν ανοιχτά εφημερεύοντα φαρμακεία.</div>';
        return;
      }
      c.innerHTML = list.map(p =>
        '<div class="list-item"><div class="list-item-main"><div class="list-item-title">' + esc(p.name) + '</div>' +
        '<div class="list-item-sub">' + esc(p.address || '') + '<br>' + esc(p.hours || '') + '<br>' + mapLink(p.lat, p.lon) + '</div></div>' +
        '<div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">' +
        (p.distance === 9999 ? '<span class="list-item-sub">άγνωστη απόστ.</span>' : distanceBadge(p.distance)) +
        (p.phone ? '<a href="tel:' + safeTel(p.phone) + '" aria-label="Κλήση" style="color:var(--primary);">' + PHONE_SVG + '</a>' : '') +
        '</div></div>'
      ).join('');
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
          (h.phone ? '<a href="tel:' + safeTel(h.phone) + '" aria-label="Κλήση" style="color:var(--primary);">' + PHONE_SVG + '</a>' : '') +
          '</div></div>'
        ).join('');
    }
  } catch (e) {
    c.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης.</div>';
  }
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
    if (!list.length) {
      c.innerHTML = '<div class="empty-state">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</div>';
      return;
    }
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
  } catch (e) {
    c.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης πτήσεων.</div>';
  }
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
    '<div style="font-size:2rem;font-weight:700;color:var(--primary)">' + r.time_min + ' λεπτά</div>' +
    '<div style="color:var(--text-muted);margin-top:4px">' + r.distance_km + ' χλμ</div>' +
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
    } catch (e) {
      ct.innerHTML = '<div class="empty-state">Σφάλμα.</div>';
    }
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
  st.style.color = 'var(--text-muted)';
  try {
    const res = await fetch(API_BASE + '/api/geocode?q=' + encodeURIComponent(input) +
      '&lat=' + userLat + '&lon=' + userLng + '&radius=15000');
    const d = await res.json();
    if (d.success) {
      workLocation = { lat: d.lat, lon: d.lon, address: d.address };
      localStorage.setItem('workLocation', JSON.stringify(workLocation));
      st.innerText = 'Αποθηκεύτηκε!';
      st.style.color = 'var(--green)';
      document.getElementById('work-address-input').value = d.address;
      document.getElementById('work-route-card').hidden = false;
      fetchWorkRoute();
    } else {
      st.innerText = 'Δεν βρέθηκε. Δοκιμάστε ξανά.';
      st.style.color = 'var(--red)';
    }
  } catch (e) {
    st.innerText = 'Σφάλμα δικτύου.';
    st.style.color = 'var(--red)';
  }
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
      ct.innerHTML = '<div style="font-size:2rem;font-weight:700;color:var(--primary);">' + d.time_min + ' λεπτά</div>' +
        '<div style="font-size:.9rem;color:var(--text-muted);margin-top:4px;">' + esc(d.distance_km) + ' χλμ • ' +
        esc(String(workLocation.address || '').split(',')[0]) + '</div>';
    } else {
      ct.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>';
    }
  } catch (e) {
    ct.innerHTML = '<p class="helper-text">Σφάλμα.</p>';
  }
}

/* ----------------------------------------------------- notifications */

function closeNotifications(e) {
  if (e) e.stopPropagation();
  const m = document.getElementById('notifications-modal');
  if (m) m.classList.add('hidden');
}
async function openNotifications() {
  const modal = document.getElementById('notifications-modal');
  const ct = document.getElementById('notifications-content');
  if (!modal || !ct) return;
  modal.classList.remove('hidden');
  ct.innerHTML = '<p class="loading-text">Φόρτωση ειδοποιήσεων...</p>';
  try {
    const [ir, ar, er] = await Promise.all([
      fetch(API_BASE + '/api/traffic/incidents').catch(() => null),
      fetch(API_BASE + '/api/alerts').catch(() => null),
      fetch(API_BASE + '/api/earthquakes').catch(() => null)
    ]);
    let html = '';
    if (ar && ar.ok) {
      const d = await ar.json();
      if (d.alerts && d.alerts.length) {
        html += '<h3 class="section-title" style="margin-top:0">Έκτακτα Δελτία</h3><ul class="eq-list" style="margin-bottom:20px">';
        d.alerts.forEach(a => { html += '<li><div class="eq-info"><strong>' + txt(a.title) + '</strong></div></li>'; });
        html += '</ul>';
      }
    }
    if (ir && ir.ok) {
      const d = await ir.json();
      if (d.incidents && d.incidents.length) {
        html += '<h3 class="section-title">Τροχαία</h3><ul class="eq-list" style="margin-bottom:20px">';
        d.incidents.forEach(i => {
          html += '<li><div class="eq-info"><strong>' + txt(i.title) + '</strong><br><small>' +
            formatTime(i.published_at) + '</small></div></li>';
        });
        html += '</ul>';
      }
    }
    if (er && er.ok) {
      const d = await er.json();
      if (d.features && d.features.length) {
        html += '<h3 class="section-title">Πρόσφατοι Σεισμοί</h3><ul class="eq-list">';
        d.features.forEach(f => {
          const m = f.properties.mag || 0;
          const p = f.properties.place || 'Άγνωστη περιοχή';
          const t = new Date(f.properties.time).toLocaleString('el-GR',
            { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
          html += '<li><div class="eq-info"><strong>' + esc(p) + '</strong><br><small>' + esc(t) +
            (f.properties.distance_km != null ? ' · ~' + Number(f.properties.distance_km) + ' χλμ από την Καλαμαριά' : '') +
            '</small></div><div class="eq-mag ' + (m >= 5 ? 'high' : 'warn') + '">' + m.toFixed(1) + ' R</div></li>';
        });
        html += '</ul>';
      }
    }
    ct.innerHTML = html || '<div class="empty-state">Δεν υπάρχουν πρόσφατες ειδοποιήσεις.</div>';
  } catch (e) {
    ct.innerHTML = '<div class="empty-state">Σφάλμα κατά τη φόρτωση.</div>';
  }
}

/* ------------------------------------------------------- «Τώρα» card */

function renderNow() {
  const M = window.KalamariaMetro;
  const list = $('#now-list');
  if (!M || !list) return;
  const t = athensNow();
  const slot = M.slot(t.minutes);
  const slotLabel = { morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Νύχτα' }[slot];
  const rows = [];

  const d = M.describe(M.status(t.day, t.minutes));
  rows.push({ k: 'Μετρό', v: d.headline + ', ' + d.short, tone: d.tone });

  const te = $('#traffic-level-text');
  const tr = te ? te.textContent.trim() : '';
  if (tr && tr !== '—' && tr !== 'Μη διαθέσιμο') {
    const tone = ((te.className || '').match(/good|medium|bad/) || [])[0] || '';
    rows.push({ k: 'Κίνηση', v: tr, tone });
  }
  const temp = ($('#weather-temp') ? $('#weather-temp').textContent : '').trim();
  const wt = ($('#weather-text') ? $('#weather-text').textContent : '').trim();
  if (temp && !temp.startsWith('--') && wt && !/Φόρτωση|Μη διαθέσιμο/.test(wt)) {
    rows.push({ k: 'Καιρός', v: temp + ' · ' + wt, tone: '' });
  }
  if (slot === 'night') rows.push({ k: 'Εφημερίες', v: 'Φαρμακεία και νοσοκομεία που εφημερεύουν απόψε', tone: '' });
  if (window.__userInside === false) rows.push({ k: 'Θέση', v: 'Βρίσκεσαι εκτός Καλαμαριάς', tone: '' });

  list.innerHTML = rows.map(r =>
    '<li><span class="k">' + esc(r.k) + '</span><span class="v ' + esc(r.tone || '') + '">' + esc(r.v) + '</span></li>'
  ).join('');

  const lb = $('#now-label');
  if (lb) lb.textContent = slotLabel + ' · ' + M.fmt(t.minutes);

  const acts = {
    night: [['Εφημερεύοντα φαρμακεία', 'health', ''], ['Νοσοκομεία', 'health', 'hospitals'], ['Έκτακτη ανάγκη', '', 'emergency']],
    morning: [['Μετρό', 'metro', ''], ['Λεωφορεία', 'transit', '']],
    noon: [['Φαρμακείο τώρα', 'health', ''], ['Λεωφορεία', 'transit', '']],
    evening: [['Φαρμακείο τώρα', 'health', ''], ['Μετρό', 'metro', '']]
  }[slot];

  const ac = $('#now-actions');
  if (ac) ac.innerHTML = acts.map((a, i) => {
    const cls = 'now-action' + (i === 0 ? '' : ' secondary');
    if (a[2] === 'emergency') return '<button class="' + cls + '" data-action="emergency">' + esc(a[0]) + '</button>';
    return '<button class="' + cls + '" data-view="' + esc(a[1]) + '"' +
      (a[2] ? ' data-health="' + esc(a[2]) + '"' : '') + '>' + esc(a[0]) + '</button>';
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

/* ------------------------------------------- banner: κίνηση & ΜΜΜ */

const ICO_ROAD = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
const ICO_TRANSIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/><circle cx="9" cy="14" r=".8"/><circle cx="15" cy="14" r=".8"/></svg>';
const ICO_OK = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>';
const ICO_REFRESH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';

async function loadNotices() {
  const now = Date.now();
  let manual = [];
  try {
    const res = await fetch('notices.json', { cache: 'no-store' });
    if (res.ok) {
      const items = (await res.json()).notices || [];
      manual = items.filter(n => n && n.text &&
        (n.category === 'traffic' || n.category === 'transit') &&
        (!n.from || now >= Date.parse(n.from)) &&
        (!n.to || now <= Date.parse(n.to)));
    }
  } catch (e) { /* χωρίς χειροκίνητες σημειώσεις */ }

  let board = { road: [], transit: [], updatedAt: null };
  try {
    const res = await fetch(API_BASE + '/api/traffic/board', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      if (d.success) board = { road: d.road || [], transit: d.transit || [], updatedAt: d.updatedAt || null };
    }
  } catch (e) { /* κρατάμε κενό board */ }

  window.__board = { manual, board };
  renderNotices();
}

function renderNotices() {
  const { manual = [], board = { road: [], transit: [] } } = window.__board || {};
  const items = [];
  manual.forEach(n => items.push({
    kind: n.category === 'transit' ? 'transit' : 'road',
    title: n.text, url: null, when: n.from || null, source: n.source || 'Επίσημη ανακοίνωση'
  }));
  (board.transit || []).forEach(t => items.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  (board.road || []).forEach(t => items.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  items.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));

  const LIMIT = 4;
  const head = '<div class="board-head"><h3>' + ICO_ROAD + ' Κίνηση &amp; Μεταφορές — Θεσσαλονίκη</h3>' +
    '<button class="refresh-btn" data-action="board-refresh" aria-label="Ανανέωση">' + ICO_REFRESH + '</button></div>';

  let body;
  if (!items.length) {
    body = '<div class="board-clear">' + ICO_OK + ' Δεν υπάρχουν ενεργά συμβάντα κίνησης ή μεταφορών αυτή τη στιγμή.</div>';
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
      '</div></div>'
    ).join('');
    if (items.length > LIMIT) {
      body += '<button class="board-more" data-action="board-more">Περισσότερα (' + (items.length - LIMIT) + ')</button>';
    }
  }

  const stamp = board.updatedAt
    ? '<div class="board-sub" style="margin-top:8px">Ενημέρωση: ' + esc(formatWhen(board.updatedAt)) +
      ' · μόνο ό,τι επηρεάζει κυκλοφορία &amp; ΜΜΜ</div>'
    : '';

  const html = '<section class="card board-card">' + head + body + stamp + '</section>';
  $$('.notice-slot').forEach(el => { el.innerHTML = html; el.hidden = false; });

  const badge = $('#notif-badge');
  if (badge) badge.hidden = items.length === 0;
}

/* -------------------------------------------------- navigation / init */

function showView(v, opts = {}) {
  $$('.tab-content').forEach(t => t.classList.remove('active'));
  $$('.nav-item').forEach(n => n.classList.remove('active'));
  const target = $('#view-' + v);
  if (target) target.classList.add('active');
  const nav = $('.nav-item[data-view="' + v + '"]');
  if (nav) nav.classList.add('active');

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