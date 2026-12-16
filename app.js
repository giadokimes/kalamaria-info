/**
 * Καλαμαριά-info – Frontend
 * Version 1.15 – Citizen-first bus card, flight status colors, direction labels, honest news
 * 1.14 base: stop lines+toward, dark contrast, timestamps, board, POI chips.
 * 1.15: ONE bus card (nearest stop + soon arrivals + destination + direction); no stop codes,
 *       no dedomeno attribution, no vehicle-ID list; opposite-stop hint; flight status palette
 *       + legend; traffic stale threshold 30 min; stale news shows notice + official link only.
 */
const API_BASE = 'https://kalamaria-api.sinoriakos.workers.dev';

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function decodeEntities(s) { const t = document.createElement('textarea'); t.innerHTML = String(s ?? ''); return t.value; }
function txt(s) { return esc(decodeEntities(s)); }
function safeUrl(u) { try { const x = new URL(u, location.href); return (x.protocol === 'https:' || x.protocol === 'http:') ? esc(x.href) : '#'; } catch (e) { return '#'; } }
function safeTel(p) { return esc(String(p ?? '').replace(/[^0-9+]/g, '')); }
function normGr(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function athensNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t) => (parts.find(p => p.type === t) || {}).value;
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: dayMap[get('weekday')], minutes: (parseInt(get('hour'), 10) % 24) * 60 + parseInt(get('minute'), 10) };
}

let userLat = 40.5816, userLng = 22.9517, deferredPrompt = null;
let workLocation = JSON.parse(localStorage.getItem('workLocation')) || null;
function $(s) { return document.querySelector(s); }
function $$(s) { return document.querySelectorAll(s); }
function formatTime(d) { if (!d) return '—'; try { return new Date(d).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; } }
function formatWhen(d) { if (!d) return ''; const x = new Date(d); if (isNaN(x)) return ''; const same = x.toDateString() === new Date().toDateString(); return same ? x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }) : x.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); }
function ensureStamp(parentSel, id) { let el = document.getElementById(id); if (el) return el; const p = document.querySelector(parentSel); if (!p) return null; el = document.createElement('span'); el.id = id; el.className = 'timestamp'; p.appendChild(el); return el; }
function setStamp(id, d, o = {}) { const el = document.getElementById(id); if (!el) return; const x = new Date(d); if (!d || isNaN(x)) { el.textContent = '—'; el.classList.remove('stale'); return; } el.textContent = (o.stale ? 'παλαιό · ' : '') + (o.fetch ? 'λήψη ' : 'ενημ. ') + x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); el.classList.toggle('stale', !!o.stale); }

const POI = {
  'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ': { name: 'ΚΤΕΛ Μακεδονίας (Γιαννιτσών 244)', lat: 40.6544298, lon: 22.9023247 },
  'ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ': { name: 'ΚΤΕΛ Χαλκιδικής (Πυλαία)', lat: 40.5752970, lon: 22.9842925 },
  'ΑΕΡΟΔΡΟΜΙΟ': { name: 'Αεροδρόμιο Θεσσαλονίκης (SKG)', lat: 40.5197, lon: 22.9709 },
  'ΚΕΝΤΡΟ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΑΡΙΣΤΟΤΕΛΟΥΣ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΔΙΚΑΣΤΗΡΙΑ': { name: 'Δικαστήρια Θεσσαλονίκης', lat: 40.6384, lon: 22.9350 },
  'ΧΑΝΘ': { name: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515 }
};
function normQ(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-ZΑ-Ω0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function resolveDestination(q) { const n = normQ(q); if (!n) return null; if (n === 'ΚΤΕΛ') return POI['ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ']; if (POI[n]) return POI[n]; for (const k of Object.keys(POI)) if (n.includes(k)) return POI[k]; return null; }

// --- Direction (citizen-facing): West = toward Center, East = toward IKEA/Airport/Kalamaria termini ---
const EAST_TERMS = ['ΧΑΛΚΙΔΙΚΗΣ', 'ΙΚΕΑ', 'ΑΕΡΟΔΡΟΜΙΟ', 'ΓΕΡΜΑΝΙΚΗ', 'ΚΡΗΝΗΣ', 'ΚΑΛΑΜΑΡΙΑ', 'ΦΟΙΝΙΚΑΣ', 'ΜΟΥΣΧΟΥΝΤΗ', 'ΔΙΚΑΣΤΩΝ', 'ΚΗΦΙΣΙΑ'];
const WEST_TERMS = ['ΒΕΝΙΖΕΛΟΥ', 'ΠΛΑΤΕΙΑ ΕΛΕΥΘΕΡΙΑΣ', 'ΜΑΚΕΔΟΝΙΑ', 'Κ.Τ.Ε.Λ', 'Ν.Σ.ΣΤΑΘΜΟΣ', 'ΝΕΟΣ ΣΙΔΗΡΟΔΡΟΜΙΚΟΣ', 'ΣΙΝΤΡΙΒΑΝΙ', 'ΠΑΝΕΠΙΣΤΗΜΙΟ', 'ΔΙΚΑΣΤΗΡΙΑ', 'ΑΓ. ΙΩΑΝΝΗΣ'];
function compassOf(toward) { const t = normGr(toward); if (EAST_TERMS.some(k => t.includes(normGr(k)))) return 'E'; if (WEST_TERMS.some(k => t.includes(normGr(k)))) return 'W'; return '?'; }
function compassLabel(c) { return c === 'E' ? 'Ανατολικά · ΙΚΕΑ/Αεροδρόμιο' : c === 'W' ? 'Δυτικά · Κέντρο' : '—'; }
function compassShort(c) { return c === 'E' ? '→ Ανατολικά' : c === 'W' ? '→ Κέντρο' : ''; }
function stopDir(stop) { const cs = (stop.lines || []).map(l => compassOf(l.toward)).filter(c => c !== '?'); if (!cs.length) return '?'; const e = cs.filter(c => c === 'E').length, w = cs.filter(c => c === 'W').length; return e === w ? '?' : (e > w ? 'E' : 'W'); }
function haveDist(a, b) { if (a.lat == null || b.lat == null) return 9999; return getDistance(a.lat, a.lng, b.lat, b.lng); }

function injectPatchStyles() {
  if (document.getElementById('patch-styles-115')) return;
  const s = document.createElement('style'); s.id = 'patch-styles-115';
  s.textContent = [
    '.timestamp{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:right}',
    '.card-title-row{flex-wrap:wrap}',
    '.timestamp.stale{color:#B91C1C;font-weight:600}',
    '.news-stale{background:#FEF3C7;border:1px solid #F59E0B;color:#92400E;border-radius:12px;padding:10px 12px;font-size:.8rem;margin:0 0 12px;line-height:1.4}',
    '.news-stale a{color:#92400E;font-weight:700}',
    /* bus card */
    '.stop-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}',
    '.stop-chip{border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE);color:var(--t-body,#33555C);border-radius:999px;padding:6px 12px;font-size:.74rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px}',
    '.stop-chip.active{background:var(--grad-sea,linear-gradient(135deg,#062A33,#0E6BA8));color:#F1FAF6;border-color:transparent}',
    '.stop-chip .dir{font-size:.62rem;opacity:.85}',
    '.stop-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:4px}',
    '.stop-head .nm{font-size:1.05rem;font-weight:800;color:var(--t-strong,#10262B)}',
    '.stop-head .ds{font-family:var(--mono,monospace);font-size:.74rem;color:var(--accent-2,#0E6BA8);background:var(--aegean-100,#DCEBF7);padding:3px 9px;border-radius:999px}',
    '.dir-badge{display:inline-flex;align-items:center;gap:6px;font-size:.7rem;font-weight:800;letter-spacing:.04em;padding:4px 10px;border-radius:999px;margin:2px 0 10px}',
    '.dir-badge.W{background:var(--info-100,#DCEBF7);color:var(--info-text,#0E6BA8)}',
    '.dir-badge.E{background:var(--ok-100,#DCF2E6);color:var(--ok-600,#178A5B)}',
    '.opp-hint{font-size:.7rem;color:var(--t-muted,#5E7A80);margin:0 0 10px}',
    '.arr-row{display:flex;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
    '.arr-row:last-child{border-bottom:0}',
    '.arr-min{margin-left:auto;font-weight:800;font-size:1rem;color:var(--t-strong,#10262B);font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.arr-dest{font-size:.74rem;color:var(--t-body,#33555C);display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '.arr-dest .cmp{font-size:.62rem;font-weight:800;padding:2px 7px;border-radius:999px}',
    '.cmp.W{background:var(--info-100,#DCEBF7);color:var(--info-text,#0E6BA8)}',
    '.cmp.E{background:var(--ok-100,#DCF2E6);color:var(--ok-600,#178A5B)}',
    /* flights */
    '.fl-legend{display:flex;flex-wrap:wrap;gap:8px 12px;margin:0 0 10px;font-size:.66rem;color:var(--t-muted,#5E7A80)}',
    '.fl-legend span{display:inline-flex;align-items:center;gap:5px}',
    '.status-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}',
    '.status-dot.scheduled{background:#8AA0B8}',
    '.status-dot.boarding{background:#E8B54A;box-shadow:0 0 8px rgba(232,181,74,.6)}',
    '.status-dot.departed{background:#1273B8;box-shadow:0 0 8px rgba(18,115,184,.6)}',
    '.status-dot.arrived{background:#178A5B;box-shadow:0 0 8px rgba(23,138,91,.6)}',
    '.status-dot.delayed{background:#C77E12;box-shadow:0 0 8px rgba(199,126,18,.6)}',
    '.status-dot.cancelled{background:#C0392B;box-shadow:0 0 8px rgba(192,57,43,.6)}',
    '.status-dot.lastcall{background:#C2417E;box-shadow:0 0 8px rgba(194,65,126,.6)}',
    '.status-dot.unknown{background:#9AA5B1}',
    /* board */
    '.board-card{border-left:4px solid var(--brass-500,#C98A2B)}',
    '.board-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap}',
    '.board-head h3{margin:0;font-size:.95rem;font-weight:800;color:var(--t-strong,#10262B);display:flex;align-items:center;gap:8px}',
    '.board-sub{font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;color:var(--t-muted,#5E7A80)}',
    '.board-item{display:flex;gap:10px;align-items:flex-start;padding:10px 2px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
    '.board-item:last-child{border-bottom:0}',
    '.board-ico{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2,#E8F1EE)}',
    '.board-ico.road{background:var(--danger-100,#FBE3DF)} .board-ico.road svg{stroke:var(--bad-text,#C0392B)}',
    '.board-ico.transit{background:var(--info-100,#DCEBF7)} .board-ico.transit svg{stroke:var(--info-text,#0E6BA8)}',
    '.board-body{min-width:0;flex:1}',
    '.board-kind{font-size:.62rem;letter-spacing:.1em;text-transform:uppercase;font-weight:800;color:var(--accent-2,#0E6BA8)}',
    '.board-kind.road{color:var(--bad-text,#C0392B)}',
    '.board-title{font-size:.85rem;font-weight:600;color:var(--t-strong,#10262B);line-height:1.35;margin:2px 0}',
    '.board-title a{color:inherit;text-decoration:none}',
    '.board-meta{font-size:.68rem;color:var(--t-muted,#5E7A80);font-family:var(--mono,monospace)}',
    '.board-clear{display:flex;gap:10px;align-items:center;padding:6px 2px;font-size:.82rem;color:var(--good-text,#178A5B);font-weight:600}',
    '.board-more{margin-top:8px;width:100%;min-height:38px;border:1px solid var(--line-strong,rgba(11,60,73,.26));border-radius:10px;background:var(--surface-2,#E8F1EE);color:var(--t-body,#33555C);font-weight:700;font-size:.78rem;cursor:pointer}',
    '.board-hidden{display:none}',
    '.now-card .timestamp{background:rgba(4,31,38,.62);border-color:rgba(255,255,255,.34);color:#EAF6F2}',
    '.now-list li{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.26)}',
    '.now-list .k{color:#D8F0E8}',
    '.now-list .v{color:#F6FCFA}',
    '.now-list .v.good{color:#9FF0C0}.now-list .v.medium{color:#FFD98A}.now-list .v.bad{color:#FFB0A3}'
  ].join('\n');
  document.head.appendChild(s);
}

function setGreeting() { const h = Math.floor(athensNow().minutes / 60); let t = 'Καλημέρα!'; if (h >= 12 && h < 17) t = 'Καλό μεσημέρι!'; else if (h >= 17 && h < 22) t = 'Καλό απόγευμα!'; else if (h >= 22 || h < 5) t = 'Καλό βράδυ!'; const el = $('#greeting-text'); if (el) el.textContent = t; }
function weatherCodeToIcon(code) {
  const sun = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#EAB308" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m4.93 19.07 1.41-1.41"/><path d="m17.66 6.34 1.41-1.41"/></svg>`;
  const cloud = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`;
  const rain = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>`;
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
function trafficLevelClass(l) { if (!l) return 'medium'; const x = l.toLowerCase(); if (x.includes('ελεύθερ') || x.includes('καλ') || x.includes('good') || x.includes('low') || x.includes('ομαλ')) return 'good'; if (x.includes('υψηλ') || x.includes('έντον') || x.includes('heavy') || x.includes('bad') || x.includes('αυξημ')) return 'bad'; return 'medium'; }
function ratioLevel(d) { const ff = Number(d.freeFlowSpeed) || 0; const r = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio); if (!isFinite(r)) return 'medium'; if (r >= 0.8) return 'low'; if (r >= 0.5) return 'medium'; return 'high'; }

function showView(v, o = {}) {
  $$('.tab-content').forEach(t => t.classList.remove('active'));
  $$('.nav-item').forEach(n => n.classList.remove('active'));
  const tg = $(`#view-${v}`); if (tg) tg.classList.add('active');
  const nb = $(`.nav-item[data-view="${v}"]`); if (nb) nb.classList.add('active');
  if (v === 'transit') loadOasthLive();
  if (v === 'news') loadNews();
  if (v === 'health') { const tab = o.health === 'hospitals' ? 'hospitals' : 'pharmacies'; $$('.tab-mini[data-health]').forEach(b => b.classList.toggle('active', b.dataset.health === tab)); loadHealth(tab); }
  if (v === 'metro') renderMetroView();
  if (v === 'home') renderNow();
  if (v === 'airport') loadAirport('arrivals');
}
function initNavigation() { $$('.nav-item, .qa-btn, .menu-item[data-view]').forEach(b => b.addEventListener('click', e => { const v = b.dataset.view; if (v) { e.preventDefault(); showView(v, { health: b.dataset.health }); } })); }
async function getLocation(o = {}) {
  if (window.KalamariaGeo) { const r = await window.KalamariaGeo.detect({ address: !!o.address }); userLat = r.lat; userLng = r.lng; window.__userInside = r.inside; if (r.address) { const el = document.getElementById('user-address'); if (el) el.textContent = r.address; } return r; }
  return new Promise(res => { if (!navigator.geolocation) { res({ lat: userLat, lng: userLng }); return; } navigator.geolocation.getCurrentPosition(p => { userLat = p.coords.latitude; userLng = p.coords.longitude; res({ lat: userLat, lng: userLng }); }, () => res({ lat: userLat, lng: userLng }), { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }); });
}
function getDistance(a, b, c, d) { if (!a || !b || !c || !d) return 9999; const R = 6371, dLat = (c-a)*Math.PI/180, dLon = (d-b)*Math.PI/180; const x = Math.sin(dLat/2)**2 + Math.cos(a*Math.PI/180)*Math.cos(c*Math.PI/180)*Math.sin(dLon/2)**2; return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1-x)); }
function isOpenNow(h) { if (!h) return true; const cur = athensNow().minutes; const rs = String(h).split(',').map(r => r.trim()).filter(Boolean); let any = false; for (const r of rs) { const m = r.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/); if (!m) continue; any = true; const o = (+m[1])*60+(+m[2]); let c = (+m[3])*60+(+m[4]); if (c === 0) c = 1440; if (c <= o) { if (cur >= o || cur < c) return true; } else if (cur >= o && cur < c) return true; } return any ? false : true; }

async function loadWeather() {
  try { const res = await fetch(`${API_BASE}/api/weather`); const d = await res.json(); const c = d.current; if (!c) throw 0; const { icon, text } = weatherCodeToIcon(c.weather_code);
    $('#weather-temp').textContent = Math.round(c.temperature_2m) + '°'; $('#weather-icon').innerHTML = icon; $('#weather-text').textContent = text; $('#weather-humidity').textContent = c.relative_humidity_2m ?? '--'; $('#weather-wind').textContent = Math.round(c.speed_10m ?? c.wind_speed_10m ?? 0);
    ensureStamp('#weather-card .weather-meta', 'weather-updated'); setStamp('weather-updated', c.time, {});
  } catch (e) { $('#weather-text').textContent = 'Μη διαθέσιμο'; }
  renderNow();
}
async function loadTrafficHome() {
  try {
    const [tr, rr] = await Promise.all([fetch(`${API_BASE}/api/traffic`).catch(() => null), fetch(`${API_BASE}/api/routes?lat=${userLat}&lng=${userLng}`).catch(() => null)]);
    let levelText = 'Μη διαθέσιμο', avg = 0, g = 0, y = 0, r = 0, tot = 0, uSum = 0, uN = 0, upd = null, stale = false;
    if (tr && tr.ok) { const t = await tr.json(); upd = t.updatedAt || t.checkedAt || null; stale = !!upd && (Date.now() - Date.parse(upd) > 30*60*1000);
      if (t.summary) { const ds = t.summary.details; let hc = 0, mc = 0;
        ds.forEach(d => { const lv = ratioLevel(d); tot++; if (lv === 'low') g++; else if (lv === 'medium') { y++; mc++; } else { r++; hc++; } if ((Number(d.freeFlowSpeed)||0) < 70) { uSum += Number(d.currentSpeed)||0; uN++; }
          const n = (d.name||'').toLowerCase();
          if (n.includes('πασσαλίδη')) setRoad('speed-passalidi', d, lv); else if (n.includes('αντιστάσεως')) setRoad('speed-antistaseos', d, lv); else if (n.includes('ανδριανουπόλεως')) setRoad('speed-andrianoupoleos', d, lv); else if (n.includes('όλγας')) setRoad('speed-olgass', d, lv); else if (n.includes('γεωργικής')) setRoad('speed-georgikis', d, lv); });
        avg = uN ? Math.round(uSum/uN) : (tot ? Math.round(ds.reduce((s,d) => s+(Number(d.currentSpeed)||0), 0)/tot) : 0);
        const ov = hc >= 2 ? 'high' : (hc === 1 || mc >= 2 ? 'medium' : 'low');
        levelText = ov === 'high' ? 'Αυξημένη κίνηση' : ov === 'medium' ? 'Μέτρια κίνηση' : 'Ομαλή ροή';
        if (stale) levelText = 'Παλαιά δεδομένα κίνησης';
      } }
    const le = $('#traffic-level-text'); le.textContent = levelText; le.className = 'level-text ' + (stale ? 'medium' : trafficLevelClass(levelText));
    $('#traffic-avg-speed').textContent = tot ? avg : '—';
    const gp = tot ? Math.round(g/tot*100) : 0, yp = tot ? Math.round(y/tot*100) : 0, rp = tot ? Math.round(r/tot*100) : 0;
    $('#bar-green').style.width = gp+'%'; $('#bar-yellow').style.width = yp+'%'; $('#bar-orange').style.width = rp+'%';
    $('#label-green').textContent = gp+'%'; $('#label-yellow').textContent = yp+'%'; $('#label-orange').textContent = rp+'%';
    ensureStamp('.traffic-status-card .card-title-row', 'traffic-updated'); setStamp('traffic-updated', upd, { stale });
    const ac = $('#main-alert-card'); if (ac) ac.hidden = true;
    if (rr && rr.ok) { const rd = await rr.json(); if (rd.success && Array.isArray(rd.routes)) { const c = rd.routes.find(x => /αριστοτέλ|χάνθ|κέντρο|aristotel/i.test(x.name)); const a = rd.routes.find(x => /αεροδρόμ|airport|skg/i.test(x.name));
      if (c) { $('#time-center').textContent = c.time_min+' λεπτά'; const t = $('#tag-center'); t.textContent = c.time_min > 18 ? 'Αυξημένη' : 'Μέτρια'; t.className = 'tag ' + (c.time_min > 18 ? 'tag-high' : 'tag-medium'); }
      if (a) { $('#time-airport').textContent = a.time_min+' λεπτά'; const t = $('#tag-airport'); t.textContent = a.time_min > 25 ? 'Αυξημένη' : 'Μέτρια'; t.className = 'tag ' + (a.time_min > 25 ? 'tag-high' : 'tag-medium'); } } }
  } catch (e) { console.error('Traffic home error', e); }
  renderNow();
}
function setRoad(id, d, lv) { const el = document.getElementById(id); if (!el || !d || d.currentSpeed == null) return; el.textContent = Math.round(d.currentSpeed)+' χλμ/ώ'; el.className = 'road-speed ' + ({ low:'good', medium:'medium', high:'bad' }[lv || ratioLevel(d)] || 'medium'); }

// --- ONE citizen bus card ---
function renderBusCard() {
  const data = window.__oasth; const container = $('#oasth-live-content'); if (!container) return;
  if (!data || !data.success || !data.stops || !data.stops.length) { container.innerHTML = `<div class="empty-state">${esc((data && data.error) || 'Δεν βρέθηκαν κοντινές στάσεις.')}</div>`; return; }
  const stops = data.stops;
  const sel = Math.min(window.__busSel || 0, stops.length - 1);
  const stop = stops[sel];
  const dir = stopDir(stop);
  const opp = stops.find((s, i) => i !== sel && haveDist(s, stop) < 0.15 && stopDir(s) !== dir && stopDir(s) !== '?');
  const chips = stops.map((s, i) => `<button class="stop-chip${i === sel ? ' active' : ''}" data-stop="${i}">${esc(s.stopName)}<span class="dir">${compassShort(stopDir(s)) || ''} · ${Math.round(s.distance)}μ</span></button>`).join('');
  const arrivals = (stop.arrivals || []).slice().sort((a, b) => a.minutes - b.minutes);
  const rows = arrivals.length ? arrivals.map(a => {
    const c = compassOf(a.toward);
    return `<div class="arr-row"><span class="line-badge">${esc(a.line || '?')}</span><div class="arr-dest">${esc(a.toward || 'Προορισμός άγνωστος')}${c !== '?' ? `<span class="cmp ${c}">${compassShort(c)}</span>` : ''}</div><span class="arr-min">${a.minutes}′</span></div>`;
  }).join('') : '<div class="empty-state">Καμία άφιξη σε λίγο σε αυτή τη στάση.</div>';
  container.innerHTML = `
    <div class="stop-chips">${chips}</div>
    <div class="stop-head"><span class="nm">${esc(stop.stopName)}</span><span class="ds">${Math.round(stop.distance)} μ μακριά</span></div>
    ${dir !== '?' ? `<span class="dir-badge ${dir}">${compassLabel(dir)}</span>` : ''}
    ${opp ? `<p class="opp-hint">Απέναντι στάση (αντίθετη κατεύθυνση): ${esc(opp.stopName)}</p>` : ''}
    ${rows}`;
  container.querySelectorAll('.stop-chip').forEach(b => b.addEventListener('click', () => { window.__busSel = +b.dataset.stop; renderBusCard(); }));
}
async function loadOasthLive() {
  const container = $('#oasth-live-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση αφίξεων...</p>';
  try {
    const { lat, lng } = await getLocation();
    const res = await fetch(`${API_BASE}/api/oasth/live?lat=${lat}&lng=${lng}`); const data = await res.json();
    window.__oasth = data; window.__busSel = 0;
    renderBusCard();
    setStamp('oasth-updated', data.updatedAt || new Date().toISOString(), { fetch: !data.updatedAt });
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης αφίξεων.</div>'; }
}

async function loadNews() {
  const container = $('#news-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση νέων...</p>';
  try {
    const res = await fetch(`${API_BASE}/api/news`); const d = await res.json(); const items = d.items || [];
    const dates = items.map(i => i.date ? Date.parse(i.date) : NaN).filter(t => !isNaN(t));
    const newest = dates.length ? Math.max(...dates) : null;
    const stale = newest !== null && (Date.now() - newest > 48*3600*1000);
    if (stale || items.length === 0) {
      container.innerHTML = `<div class="news-stale">Τα νέα του Δήμου δεν ανανεώνονται αυτή τη στιγμή${newest ? ` (τελευταία δημοσίευση ${new Date(newest).toLocaleDateString('el-GR')})` : ''}. <a href="https://kalamaria.gr" target="_blank" rel="noopener">Δες τα νέα στο kalamaria.gr</a></div>`;
      return;
    }
    container.innerHTML = items.slice(0, 10).map(i => `<article class="news-card"><a href="${safeUrl(i.link)}" target="_blank" rel="noopener"><h3 class="news-title">${txt(i.title)}</h3><div class="news-meta">${i.date ? new Date(i.date).toLocaleDateString('el-GR') : ''}</div></a></article>`).join('');
  } catch (e) { container.innerHTML = '<div class="news-stale">Σφάλμα φόρτωσης νέων. <a href="https://kalamaria.gr" target="_blank" rel="noopener">kalamaria.gr</a></div>'; }
}

async function loadHealth(type = 'pharmacies') {
  const container = $('#health-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση...</p>';
  try {
    if (type === 'pharmacies') {
      const res = await fetch(`${API_BASE}/api/health`); const d = await res.json(); let list = d.pharmacies || [];
      list = list.filter(p => p && p.name && !/Φαρμακεία|Διημερεύοντα|Εφημερεύοντα/i.test(String(p.hours || '')));
      list = list.filter(p => isOpenNow(p.hours));
      list.forEach(p => p.distance = getDistance(userLat, userLng, p.lat, p.lon));
      list.sort((a, b) => a.distance - b.distance); list = list.slice(0, 10);
      if (!list.length) { container.innerHTML = '<div class="empty-state">Δεν βρέθηκαν ανοιχτά εφημερεύοντα φαρμακεία.</div>'; return; }
      container.innerHTML = list.map(p => { const dt = p.distance === 9999 ? 'άγνωστη απόστ.' : (p.distance < 1 ? Math.round(p.distance*1000)+' μ.' : p.distance.toFixed(1)+' χλμ.');
        const ml = p.lat && p.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${Number(p.lat)},${Number(p.lon)}" target="_blank" style="display:inline-block;margin-top:6px;font-size:.75rem;color:var(--primary);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>` : '';
        return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(p.name)}</div><div class="list-item-sub">${esc(p.address||'')}<br>${esc(p.hours||'')}<br>${ml}</div></div><div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;"><span style="background:#E0F2FE;color:#0369A1;padding:4px 10px;border-radius:12px;font-size:.75rem;font-weight:600;white-space:nowrap;">${dt}</span>${p.phone ? `<a href="tel:${safeTel(p.phone)}" aria-label="Κλήση" style="color:var(--primary);"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></a>` : ''}</div></div>`; }).join('');
    } else {
      const res = await fetch(`${API_BASE}/api/hospitals`); const d = await res.json(); let list = d.hospitals || [];
      list.forEach(h => h.distance = getDistance(userLat, userLng, h.lat, h.lon)); list.sort((a, b) => a.distance - b.distance);
      const note = '<p class="list-item-sub" style="margin:0 0 12px">Τμήματα που εφημερεύουν σήμερα. Επιβεβαιώστε τηλεφωνικά. Σε έκτακτη ανάγκη καλέστε 166 ή 112.</p>';
      container.innerHTML = note + list.map(h => { const dt = h.distance === 9999 ? '' : (h.distance < 1 ? Math.round(h.distance*1000)+' μ.' : h.distance.toFixed(1)+' χλμ.');
        const ml = h.lat && h.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${Number(h.lat)},${Number(h.lon)}" target="_blank" style="display:inline-block;margin-top:6px;font-size:.75rem;color:var(--primary);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>` : '';
        return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(h.name)}</div><div class="list-item-sub">${esc(h.address||'')}<br>${esc((h.specialties||[]).join(' · '))}<br>${ml}</div></div><div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">${dt ? `<span style="background:#E0F2FE;color:#0369A1;padding:4px 10px;border-radius:12px;font-size:.75rem;font-weight:600;white-space:nowrap;">${dt}</span>` : ''}${h.phone ? `<a href="tel:${safeTel(h.phone)}" aria-label="Κλήση" style="color:var(--primary);"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></a>` : ''}</div></div>`; }).join('');
    }
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης.</div>'; }
}
function initHealthTabs() { $$('.tab-mini[data-health]').forEach(b => b.addEventListener('click', () => { $$('.tab-mini[data-health]').forEach(x => x.classList.remove('active')); b.classList.add('active'); loadHealth(b.dataset.health); })); }

function validFlightTime(s) { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); if (!m) return null; if (+m[1] < 2000) return null; return m[4]+':'+m[5]; }
function flightStatus(f, type, nowMin) {
  const raw = decodeEntities(String(f.status || '')).replace(/\s+/g, ' ').trim();
  const sched = validFlightTime(f.sched); const esti = validFlightTime(f.esti);
  const past = sched ? ((+sched.slice(0,2))*60 + (+sched.slice(3,5))) <= nowMin : false;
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
const FL_LEGEND = [['scheduled','Προγραμματισμένη'],['boarding','Επιβίβαση'],['departed','Αναχώρησε'],['arrived','Προσγειώθηκε'],['delayed','Καθυστέρηση'],['cancelled','Ακυρώθηκε']];
async function loadAirport(type = 'arrivals') {
  const container = $('#airport-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση πτήσεων...</p>';
  try {
    const res = await fetch(`${API_BASE}/api/airport`); const d = await res.json();
    const list = type === 'arrivals' ? (d.arrivals || []) : (d.departures || []);
    if (!list.length) { container.innerHTML = '<div class="empty-state">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</div>'; return; }
    const nowMin = athensNow().minutes;
    const legend = '<div class="fl-legend">' + FL_LEGEND.map(([c, l]) => `<span><i class="status-dot ${c}"></i>${l}</span>`).join('') + '</div>';
    container.innerHTML = legend + list.slice(0, 12).map(f => {
      const no = f.fnr || f.flight || '—'; const dest = f.apname || '—';
      const sched = validFlightTime(f.sched); const esti = validFlightTime(f.esti);
      const time = esti || sched || '—'; const sub = (esti && sched && esti !== sched) ? 'προγρ. ' + sched : '';
      const st = flightStatus(f, type, nowMin);
      return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(f.alname || f.al || '')} ${esc(no)} · ${esc(dest)}</div><div class="list-item-sub"><span class="status-dot ${st.cls}"></span>${esc(st.label)}${sub ? ' · ' + esc(sub) : ''}</div></div><div class="list-item-right">${esc(time)}</div></div>`;
    }).join('');
    ensureStamp('#view-airport .card', 'airport-updated');
    const age = d.updatedAt ? Date.now() - Date.parse(d.updatedAt) : Infinity;
    setStamp('airport-updated', d.updatedAt, { stale: age > 30*60*1000 });
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης πτήσεων.</div>'; }
}
function initFlightTabs() { $$('.tab-mini[data-flight]').forEach(b => b.addEventListener('click', () => { $$('.tab-mini[data-flight]').forEach(x => x.classList.remove('active')); b.classList.add('active'); loadAirport(b.dataset.flight); })); }

function initRoutes() {
  const kc = document.querySelector('.dest-chip[data-name="ΚΤΕΛ"]'); if (kc) { kc.dataset.name = 'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ'; kc.textContent = 'ΚΤΕΛ Μακεδονίας'; }
  const q = $('#quick-dests'); if (q && !q.querySelector('[data-name="ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ"]')) { const b = document.createElement('button'); b.className = 'dest-chip'; b.dataset.name = 'ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ'; b.dataset.lat = '40.5752970'; b.dataset.lng = '22.9842925'; b.textContent = 'ΚΤΕΛ Χαλκιδικής'; q.appendChild(b); }
  const btn = $('#btn-calc-route');
  if (btn) btn.addEventListener('click', async () => {
    const to = $('#route-to').value.trim(); if (!to) return;
    const rc = $('#route-result-card'); const ct = $('#route-result-content'); rc.hidden = false; ct.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
    try {
      let dest = resolveDestination(to); let label = dest ? dest.name : to;
      if (!dest) { const gr = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(to)}&lat=${userLat}&lon=${userLng}&radius=15000`); const g = await gr.json();
        if (!g.success) { ct.innerHTML = '<div class="empty-state">Δεν βρέθηκε η διεύθυνση.</div>'; return; }
        const far = getDistance(userLat, userLng, g.lat, g.lon);
        if (far > 60) { ct.innerHTML = `<div class="empty-state">Το αποτέλεσμα («${esc(g.address || to)}») απέχει ~${Math.round(far)} χλμ. Δοκίμασε πιο συγκεκριμένη διεύθυνση ή γρήγορο προορισμό.</div>`; return; }
        dest = { lat: g.lat, lon: g.lon }; label = g.address || to; }
      const rr = await fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${dest.lat}&endLng=${dest.lon}`); const r = await rr.json();
      if (!r.success) { ct.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού διαδρομής.</div>'; return; }
      ct.innerHTML = `<div style="text-align:center;padding:10px 0"><div style="font-size:2rem;font-weight:700;color:var(--primary)">${r.time_min} λεπτά</div><div style="color:var(--text-muted);margin-top:4px">${r.distance_km} χλμ</div><div style="margin-top:12px;font-size:.9rem">${esc(label)}</div></div>`;
    } catch (e) { ct.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; }
  });
  $$('.dest-chip').forEach(chip => chip.addEventListener('click', () => {
    const lat = parseFloat(chip.dataset.lat), lng = parseFloat(chip.dataset.lng);
    const ct = $('#route-result-content'); $('#route-result-card').hidden = false;
    if (isFinite(lat) && isFinite(lng)) { ct.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
      fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${lat}&endLng=${lng}`).then(r => r.json()).then(r => { if (!r.success) { ct.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού.</div>'; return; } ct.innerHTML = `<div style="text-align:center;padding:10px 0"><div style="font-size:2rem;font-weight:700;color:var(--primary)">${r.time_min} λεπτά</div><div style="color:var(--text-muted);margin-top:4px">${r.distance_km} χλμ</div><div style="margin-top:12px;font-size:.9rem">${esc(chip.textContent)}</div></div>`; }).catch(() => { ct.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; });
    } else { $('#route-to').value = chip.dataset.name; $('#btn-calc-route').click(); }
  }));
}
async function saveWorkAddress() {
  const input = document.getElementById('work-address-input').value; const st = document.getElementById('work-address-status'); if (!input) return;
  st.innerText = 'Αναζήτηση...'; st.style.color = 'var(--text-muted)';
  try { const res = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(input)}&lat=${userLat}&lon=${userLng}&radius=15000`); const d = await res.json();
    if (d.success) { workLocation = { lat: d.lat, lon: d.lon, address: d.address }; localStorage.setItem('workLocation', JSON.stringify(workLocation)); st.innerText = 'Αποθηκεύτηκε!'; st.style.color = 'var(--green)'; document.getElementById('work-address-input').value = d.address; document.getElementById('work-route-card').hidden = false; fetchWorkRoute(); }
    else { st.innerText = 'Δεν βρέθηκε. Δοκιμάστε ξανά.'; st.style.color = 'var(--red)'; }
  } catch (e) { st.innerText = 'Σφάλμα δικτύου.'; st.style.color = 'var(--red)'; }
}
async function fetchWorkRoute() {
  const ct = document.getElementById('work-route-content'); const card = document.getElementById('work-route-card');
  if (!workLocation) { if (card) card.hidden = true; return; } if (card) card.hidden = false;
  try { const res = await fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${workLocation.lat}&endLng=${workLocation.lon}`); const d = await res.json();
    if (d.success) ct.innerHTML = `<div style="font-size:2rem;font-weight:700;color:var(--primary);">${d.time_min} λεπτά</div><div style="font-size:.9rem;color:var(--text-muted);margin-top:4px;">${esc(d.distance_km)} χλμ • ${esc(String(workLocation.address||'').split(',')[0])}</div>`;
    else ct.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>';
  } catch (e) { ct.innerHTML = '<p class="helper-text">Σφάλμα.</p>'; }
}
function closeNotifications(e) { if (e) e.stopPropagation(); document.getElementById('notifications-modal').classList.add('hidden'); }
async function openNotifications() {
  const modal = document.getElementById('notifications-modal'); const ct = document.getElementById('notifications-content');
  modal.classList.remove('hidden'); ct.innerHTML = '<p class="loading-text">Φόρτωση ειδοποιήσεων...</p>';
  try {
    const [ir, ar, er] = await Promise.all([fetch(`${API_BASE}/api/traffic/incidents`).catch(() => null), fetch(`${API_BASE}/api/alerts`).catch(() => null), fetch(`${API_BASE}/api/earthquakes`).catch(() => null)]);
    let html = '';
    if (ar && ar.ok) { const d = await ar.json(); if (d.alerts && d.alerts.length) { html += '<h3 class="section-title" style="margin-top:0">Έκτακτα Δελτία</h3><ul class="eq-list" style="margin-bottom:20px">'; d.alerts.forEach(a => html += `<li><div class="eq-info"><strong>${txt(a.title)}</strong></div></li>`); html += '</ul>'; } }
    if (ir && ir.ok) { const d = await ir.json(); if (d.incidents && d.incidents.length) { html += '<h3 class="section-title">Τροχαία</h3><ul class="eq-list" style="margin-bottom:20px">'; d.incidents.forEach(i => html += `<li><div class="eq-info"><strong>${txt(i.title)}</strong><br><small>${formatTime(i.published_at)}</small></div></li>`); html += '</ul>'; } }
    if (er && er.ok) { const d = await er.json(); if (d.features && d.features.length) { html += '<h3 class="section-title">Πρόσφατοι Σεισμοί</h3><ul class="eq-list">'; d.features.forEach(f => { const m = f.properties.mag || 0; const p = f.properties.place || 'Άγνωστη περιοχή'; const t = new Date(f.properties.time).toLocaleString('el-GR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); html += `<li><div class="eq-info"><strong>${esc(p)}</strong><br><small>${esc(t)}${f.properties.distance_km != null ? ' · ~' + Number(f.properties.distance_km) + ' χλμ από την Καλαμαριά' : ''}</small></div><div class="eq-mag ${m >= 5 ? 'high' : 'warn'}">${m.toFixed(1)} R</div></li>`; }); html += '</ul>'; } }
    if (!html) html = '<div class="empty-state">Δεν υπάρχουν πρόσφατες ειδοποιήσεις.</div>';
    ct.innerHTML = html;
  } catch (e) { ct.innerHTML = '<div class="empty-state">Σφάλμα κατά τη φόρτωση.</div>'; }
}
function renderNow() {
  const M = window.KalamariaMetro; const list = $('#now-list'); if (!M || !list) return;
  const t = athensNow(); const slot = M.slot(t.minutes);
  const sl = { morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Νύχτα' }[slot];
  const rows = [];
  const d = M.describe(M.status(t.day, t.minutes)); rows.push({ k: 'Μετρό', v: d.headline + ', ' + d.short, tone: d.tone });
  const te = $('#traffic-level-text'); const tr = te ? te.textContent.trim() : '';
  if (tr && tr !== '—' && tr !== 'Μη διαθέσιμο') { const tone = ((te.className||'').match(/good|medium|bad/) || [])[0] || ''; rows.push({ k: 'Κίνηση', v: tr, tone }); }
  const temp = ($('#weather-temp') ? $('#weather-temp').textContent : '').trim(); const wt = ($('#weather-text') ? $('#weather-text').textContent : '').trim();
  if (temp && !temp.startsWith('--') && wt && !/Φόρτωση|Μη διαθέσιμο/.test(wt)) rows.push({ k: 'Καιρός', v: temp + ' · ' + wt, tone: '' });
  if (slot === 'night') rows.push({ k: 'Εφημερίες', v: 'Φαρμακεία και νοσοκομεία που εφημερεύουν απόψε', tone: '' });
  if (window.__userInside === false) rows.push({ k: 'Θέση', v: 'Βρίσκεσαι εκτός Καλαμαριάς', tone: '' });
  list.innerHTML = rows.map(r => `<li><span class="k">${esc(r.k)}</span><span class="v ${esc(r.tone||'')}">${esc(r.v)}</span></li>`).join('');
  const lb = $('#now-label'); if (lb) lb.textContent = sl + ' · ' + M.fmt(t.minutes);
  const acts = { night: [['Εφημερεύοντα φαρμακεία','health',''],['Νοσοκομεία','health','hospitals'],['Έκτακτη ανάγκη','','emergency']], morning: [['Μετρό','metro',''],['Λεωφορεία','transit','']], noon: [['Φαρμακείο τώρα','health',''],['Λεωφορεία','transit','']], evening: [['Φαρμακείο τώρα','health',''],['Μετρό','metro','']] }[slot];
  const ac = $('#now-actions'); if (ac) ac.innerHTML = acts.map(([tx, v, ex], i) => { const cls = 'now-action' + (i === 0 ? '' : ' secondary'); if (ex === 'emergency') return `<button class="${cls}" data-action="emergency">${esc(tx)}</button>`; return `<button class="${cls}" data-view="${esc(v)}"${ex ? ` data-health="${esc(ex)}"` : ''}>${esc(tx)}</button>`; }).join('');
}
function renderMetroView() {
  const M = window.KalamariaMetro; if (!M) return;
  const t = athensNow(); const d = M.describe(M.status(t.day, t.minutes));
  const se = $('#metro-status'); if (se) se.innerHTML = `<div class="metro-status ${esc(d.tone)}"><strong>${esc(d.headline)}</strong><span>${esc(d.detail)}</span></div>`;
  const he = $('#metro-hours'); if (he) he.innerHTML = M.HOURS_TABLE.map(r => `<div class="metro-row"><span>${esc(r[0])}</span><strong>${esc(r[1])}</strong></div>`).join('') + '<p class="helper-text">Οι ώρες αφορούν την πρώτη και την τελευταία αναχώρηση από τους τερματικούς σταθμούς (Νέος Σιδηροδρομικός Σταθμός, Νέα Ελβετία, Μίκρα). Σε ενδιάμεσους σταθμούς οι ώρες διαφέρουν λίγα λεπτά.</p>';
  const st = $('#metro-stations'); if (st) st.innerHTML = M.STATIONS.map(n => `<a class="metro-station" href="${esc(M.mapsUrl(n))}" target="_blank" rel="noopener"><span class="metro-dot"></span><span class="metro-name">${esc(n)}</span><small>Οδηγίες περπατήματος</small></a>`).join('');
  const ie = $('#metro-info'); if (ie) ie.innerHTML = `<p>Συχνότητα (ενδεικτικά): περίπου κάθε ${esc(M.HEADWAY_MAIN)} λεπτά στο κεντρικό τμήμα και κάθε ${esc(M.HEADWAY_KALAMARIA)} λεπτά προς την Καλαμαριά.</p><p>Διάρκεια διαδρομής (ενδεικτικά): Μίκρα μέχρι Νέο Σιδηροδρομικό Σταθμό 24 έως 26 λεπτά, Καλαμαριά μέχρι το κέντρο κάτω από 20 λεπτά.</p><p>Ο κλάδος της Καλαμαριάς συνδέεται με τη βασική γραμμή στον σταθμό 25ης Μαρτίου.</p><p><a class="inline-link" href="${esc(M.OFFICIAL_URL)}" target="_blank" rel="noopener">Επίσημη ενημέρωση και ανακοινώσεις Μετρό Θεσσαλονίκης</a></p>`;
}
const ICO_ROAD = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
const ICO_TRANSIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/><circle cx="9" cy="14" r=".8"/><circle cx="15" cy="14" r=".8"/></svg>';
const ICO_OK = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>';
async function loadNotices() {
  const now = Date.now(); let manual = [];
  try { const res = await fetch('notices.json', { cache: 'no-store' }); if (res.ok) { const items = (await res.json()).notices || []; manual = items.filter(n => n && n.text && (n.category === 'traffic' || n.category === 'transit') && (!n.from || now >= Date.parse(n.from)) && (!n.to || now <= Date.parse(n.to))); } } catch (e) {}
  let board = { road: [], transit: [], updatedAt: null };
  try { const res = await fetch(`${API_BASE}/api/traffic/board`, { cache: 'no-store' }); if (res.ok) { const d = await res.json(); if (d.success) board = { road: d.road || [], transit: d.transit || [], updatedAt: d.updatedAt || null }; } } catch (e) {}
  window.__board = { manual, board }; renderNotices();
}
function renderNotices() {
  const { manual = [], board = { road: [], transit: [] } } = window.__board || {};
  const items = [];
  manual.forEach(n => items.push({ kind: n.category === 'transit' ? 'transit' : 'road', title: n.text, url: null, when: n.from || null, source: n.source || 'Επίσημη ανακοίνωση' }));
  (board.transit || []).forEach(t => items.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  (board.road || []).forEach(t => items.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  items.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));
  const LIMIT = 4;
  const head = `<div class="board-head"><h3>${ICO_ROAD} Κίνηση &amp; Μεταφορές — Θεσσαλονίκη</h3><button class="refresh-btn" data-action="board-refresh" aria-label="Ανανέωση"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg></button></div>`;
  let body;
  if (!items.length) body = `<div class="board-clear">${ICO_OK} Δεν υπάρχουν ενεργά συμβάντα κίνησης ή μεταφορών αυτή τη στιγμή.</div>`;
  else { body = items.map((it, i) => `<div class="board-item${i >= LIMIT ? ' board-hidden' : ''}"><span class="board-ico ${it.kind}">${it.kind === 'transit' ? ICO_TRANSIT : ICO_ROAD}</span><div class="board-body"><div class="board-kind ${it.kind}">${it.kind === 'transit' ? 'ΜΜΜ' : 'Οδική κυκλοφορία'}</div><div class="board-title">${it.url ? `<a href="${safeUrl(it.url)}" target="_blank" rel="noopener">${txt(it.title)}</a>` : txt(it.title)}</div><div class="board-meta">${esc(it.source)}${it.when ? ' · ' + esc(formatWhen(it.when)) : ''}</div></div></div>`).join('');
    if (items.length > LIMIT) body += `<button class="board-more" data-action="board-more">Περισσότερα (${items.length - LIMIT})</button>`; }
  const stamp = board.updatedAt ? `<div class="board-sub" style="margin-top:8px">Ενημέρωση: ${esc(formatWhen(board.updatedAt))} · μόνο ό,τι επηρεάζει κυκλοφορία &amp; ΜΜΜ</div>` : '';
  const html = `<section class="card board-card">${head}${body}${stamp}</section>`;
  $$('.notice-slot').forEach(el => { el.innerHTML = html; el.hidden = false; });
  const badge = $('#notif-badge'); if (badge) badge.hidden = items.length === 0;
}
function initQuickActions() {
  document.addEventListener('click', e => {
    if (e.target.closest('[data-action="emergency"]')) { const s = $('#emergency-sheet'); if (!s) return; s.hidden = !s.hidden; if (!s.hidden) s.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    if (e.target.closest('[data-action="board-refresh"]')) { loadNotices(); return; }
    const more = e.target.closest('[data-action="board-more"]'); if (more) { $$('.board-item.board-hidden').forEach(el => el.classList.remove('board-hidden')); more.remove(); return; }
    const n = e.target.closest('.now-action[data-view]'); if (n) showView(n.dataset.view, { health: n.dataset.health });
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { setGreeting(); renderNow(); loadNotices(); } });
  setInterval(() => { setGreeting(); renderNow(); }, 60000);
  setInterval(loadNotices, 300000);
}
function initPWA() { window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; const b = $('#btn-install'); if (b) { b.hidden = false; b.addEventListener('click', async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; b.hidden = true; }); } }); }

document.addEventListener('DOMContentLoaded', async () => {
  injectPatchStyles();
  setGreeting(); initNavigation(); initHealthTabs(); initFlightTabs(); initRoutes(); initPWA(); initQuickActions();
  renderNow(); loadNotices();
  $$('.qa-btn[data-view="transit"], .qa-btn[data-view="metro"]').forEach(b => b.remove());
  if (workLocation) { document.getElementById('work-route-card').hidden = false; document.getElementById('work-address-input').value = workLocation.address || ''; }
  $('#btn-refresh-traffic')?.addEventListener('click', loadTrafficHome);
  $('#btn-refresh-oasth')?.addEventListener('click', loadOasthLive);
  $('#btn-alert-route')?.addEventListener('click', () => showView('routes'));
  $('#btn-notifications')?.addEventListener('click', openNotifications);
  try { const loc = await getLocation({ address: false }); console.log('Θέση:', loc); } catch (e) { console.warn('Location detection failed', e); }
  loadWeather(); loadTrafficHome(); fetchWorkRoute();
});