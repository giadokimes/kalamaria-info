/**
 * Καλαμαριά-info – Frontend
 * Version 1.14 – Full stop info (code + lines + toward) + dark contrast fixes
 * 1.13 base: circulation-only banner (board + traffic/transit notices), POI chips,
 *            flight sentinel fix, data-age timestamps, live bus positions.
 * 1.14: stop cards render stop_code, in_kalamaria flag, live arrivals AND the full
 *       static line list with direction (toward) from the GTFS registry;
 *       up to 6 nearest stops; dark-theme contrast patch for the "Τώρα" card and
 *       timestamp pills (no clipping); board rendering unchanged.
 */
const API_BASE = 'https://kalamaria-api.sinoriakos.workers.dev';

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function decodeEntities(s) { const t = document.createElement('textarea'); t.innerHTML = String(s ?? ''); return t.value; }
function txt(s) { return esc(decodeEntities(s)); }
function safeUrl(u) { try { const x = new URL(u, location.href); return (x.protocol === 'https:' || x.protocol === 'http:') ? esc(x.href) : '#'; } catch (e) { return '#'; } }
function safeTel(p) { return esc(String(p ?? '').replace(/[^0-9+]/g, '')); }

function athensNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t) => (parts.find(p => p.type === t) || {}).value;
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: dayMap[get('weekday')], minutes: (parseInt(get('hour'), 10) % 24) * 60 + parseInt(get('minute'), 10) };
}

let userLat = 40.5816;
let userLng = 22.9517;
let deferredPrompt = null;
let workLocation = JSON.parse(localStorage.getItem('workLocation')) || null;

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }

function formatTime(dateStr) {
  if (!dateStr) return '—';
  try { return new Date(dateStr).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; }
}
function formatWhen(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr); if (isNaN(d)) return '';
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })
                 : d.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
}

function ensureStamp(parentSel, id) {
  let el = document.getElementById(id);
  if (el) return el;
  const parent = document.querySelector(parentSel);
  if (!parent) return null;
  el = document.createElement('span'); el.id = id; el.className = 'timestamp';
  parent.appendChild(el); return el;
}
function setStamp(id, dateLike, opts = {}) {
  const el = document.getElementById(id); if (!el) return;
  const d = new Date(dateLike);
  if (!dateLike || isNaN(d.getTime())) { el.textContent = '—'; el.classList.remove('stale'); return; }
  const hhmm = d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  el.textContent = (opts.stale ? 'παλαιό · ' : '') + (opts.fetch ? 'λήψη ' : 'ενημ. ') + hhmm;
  el.classList.toggle('stale', !!opts.stale);
}

const POI = {
  'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ': { name: 'ΚΤΕΛ Μακεδονίας (Γιαννιτσών 244)', lat: 40.6544298, lon: 22.9023247 },
  'ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ': { name: 'ΚΤΕΛ Χαλκιδικής (Πυλαία)', lat: 40.5752970, lon: 22.9842925 },
  'ΑΕΡΟΔΡΟΜΙΟ':      { name: 'Αεροδρόμιο Θεσσαλονίκης (SKG)', lat: 40.5197, lon: 22.9709 },
  'ΚΕΝΤΡΟ':          { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΑΡΙΣΤΟΤΕΛΟΥΣ':    { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
  'ΔΙΚΑΣΤΗΡΙΑ':      { name: 'Δικαστήρια Θεσσαλονίκης', lat: 40.6384, lon: 22.9350 },
  'ΧΑΝΘ':            { name: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515 }
};
function normQ(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-ZΑ-Ω0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function resolveDestination(q) {
  const n = normQ(q); if (!n) return null;
  if (n === 'ΚΤΕΛ') return POI['ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ'];
  if (POI[n]) return POI[n];
  for (const key of Object.keys(POI)) { if (n.includes(key)) return POI[key]; }
  return null;
}

function injectPatchStyles() {
  if (document.getElementById('patch-styles-114')) return;
  const s = document.createElement('style'); s.id = 'patch-styles-114';
  s.textContent = [
    '.timestamp{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:right}',
    '.card-title-row{flex-wrap:wrap}',
    '.timestamp.stale{color:#B91C1C;font-weight:600}',
    '.status-dot.red{background:#DC2626}',
    '.news-stale{background:#FEF3C7;border:1px solid #F59E0B;color:#92400E;border-radius:12px;padding:10px 12px;font-size:.8rem;margin:0 0 12px;line-height:1.4}',
    '.bus-row{display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid rgba(15,91,79,.12)}',
    '.bus-row:last-child{border-bottom:0}',
    '.bus-dist{margin-left:auto;font-weight:700;color:var(--primary,#0F5B4F);font-size:.85rem;white-space:nowrap}',
    '.bus-veh{color:var(--text-muted,#6B7280);font-size:.75rem}',
    '.nearby-lines{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}',
    /* Dark/light-safe contrast for the "Τώρα" card (it sits on a green gradient in both themes) */
    '.now-card .timestamp{background:rgba(4,31,38,.62);border-color:rgba(255,255,255,.34);color:#EAF6F2}',
    '.now-list li{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.26)}',
    '.now-list .k{color:#D8F0E8}',
    '.now-list .v{color:#F6FCFA}',
    '.now-list .v.good{color:#9FF0C0}.now-list .v.medium{color:#FFD98A}.now-list .v.bad{color:#FFB0A3}',
    /* Stop card: code badge + static lines with direction */
    '.stop-code{font-family:var(--mono,monospace);font-size:.66rem;color:var(--t-muted,#5E7A80);background:var(--surface-2,#E8F1EE);border:1px solid var(--line,rgba(11,60,73,.14));padding:2px 7px;border-radius:999px;margin-left:6px}',
    '.stop-out{font-size:.62rem;letter-spacing:.06em;text-transform:uppercase;color:var(--warn-text,#C77E12);margin-left:6px;font-weight:800}',
    '.stop-lines{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
    '.sl-chip{display:inline-flex;align-items:center;gap:6px;background:var(--surface-2,#E8F1EE);border:1px solid var(--line,rgba(11,60,73,.14));border-radius:999px;padding:3px 9px 3px 3px;font-size:.7rem;color:var(--t-body,#33555C)}',
    '.sl-chip b{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;border-radius:7px;background:var(--grad-brass,linear-gradient(135deg,#E8B54A,#C98A2B));color:#041F26;font-size:.7rem}',
    '.sl-more{font-size:.68rem;color:var(--t-muted,#5E7A80);align-self:center}',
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
    '.board-title a:hover{color:var(--link,#0E6BA8)}',
    '.board-meta{font-size:.68rem;color:var(--t-muted,#5E7A80);font-family:var(--mono,monospace)}',
    '.board-clear{display:flex;gap:10px;align-items:center;padding:6px 2px;font-size:.82rem;color:var(--good-text,#178A5B);font-weight:600}',
    '.board-more{margin-top:8px;width:100%;min-height:38px;border:1px solid var(--line-strong,rgba(11,60,73,.26));border-radius:10px;background:var(--surface-2,#E8F1EE);color:var(--t-body,#33555C);font-weight:700;font-size:.78rem;cursor:pointer}',
    '.board-hidden{display:none}'
  ].join('\n');
  document.head.appendChild(s);
}

function setGreeting() {
  const h = Math.floor(athensNow().minutes / 60);
  let text = 'Καλημέρα!';
  if (h >= 12 && h < 17) text = 'Καλό μεσημέρι!';
  else if (h >= 17 && h < 22) text = 'Καλό απόγευμα!';
  else if (h >= 22 || h < 5) text = 'Καλό βράδυ!';
  const el = $('#greeting-text'); if (el) el.textContent = text;
}

function weatherCodeToIcon(code) {
  const svgSun = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#EAB308" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m4.93 19.07 1.41-1.41"/><path d="m17.66 6.34 1.41-1.41"/></svg>`;
  const svgCloud = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`;
  const svgRain = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>`;
  if (code === 0) return { icon: svgSun, text: 'Αίθριος' };
  if (code <= 3) return { icon: svgCloud.replace('#6B7280', '#EAB308'), text: 'Μερικώς συννεφιασμένο' };
  if (code <= 48) return { icon: svgCloud, text: 'Ομίχλη' };
  if (code <= 67) return { icon: svgRain, text: 'Βροχή' };
  if (code <= 77) return { icon: svgRain.replace('#3B82F6', '#E5E7EB'), text: 'Χιόνι' };
  if (code <= 82) return { icon: svgRain, text: 'Μπόρες' };
  if (code <= 86) return { icon: svgRain.replace('#3B82F6', '#E5E7EB'), text: 'Χιονοπτώσεις' };
  if (code <= 99) return { icon: svgRain.replace('#3B82F6', '#EAB308'), text: 'Καταιγίδα' };
  return { icon: svgCloud, text: '—' };
}
function trafficLevelClass(level) {
  if (!level) return 'medium';
  const l = level.toLowerCase();
  if (l.includes('ελεύθερ') || l.includes('καλ') || l.includes('good') || l.includes('low') || l.includes('ομαλ')) return 'good';
  if (l.includes('υψηλ') || l.includes('έντον') || l.includes('heavy') || l.includes('bad') || l.includes('αυξημ')) return 'bad';
  return 'medium';
}
function speedClass(speed) { if (speed >= 35) return 'good'; if (speed >= 20) return 'medium'; return 'bad'; }
function ratioLevel(d) {
  const ff = Number(d.freeFlowSpeed) || 0;
  const r = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio);
  if (!isFinite(r)) return 'medium';
  if (r >= 0.8) return 'low'; if (r >= 0.5) return 'medium'; return 'high';
}

function showView(viewName, opts = {}) {
  $$('.tab-content').forEach(t => t.classList.remove('active'));
  $$('.nav-item').forEach(n => n.classList.remove('active'));
  const target = $(`#view-${viewName}`); if (target) target.classList.add('active');
  const navBtn = $(`.nav-item[data-view="${viewName}"]`); if (navBtn) navBtn.classList.add('active');
  if (viewName === 'transit') loadOasthLive();
  if (viewName === 'news') loadNews();
  if (viewName === 'health') { const tab = opts.health === 'hospitals' ? 'hospitals' : 'pharmacies'; $$('.tab-mini[data-health]').forEach(b => b.classList.toggle('active', b.dataset.health === tab)); loadHealth(tab); }
  if (viewName === 'metro') renderMetroView();
  if (viewName === 'home') renderNow();
  if (viewName === 'airport') loadAirport('arrivals');
}
function initNavigation() {
  $$('.nav-item, .qa-btn, .menu-item[data-view]').forEach(btn => {
    btn.addEventListener('click', (e) => { const view = btn.dataset.view; if (view) { e.preventDefault(); showView(view, { health: btn.dataset.health }); } });
  });
}

async function getLocation(opts = {}) {
  if (window.KalamariaGeo) {
    const r = await window.KalamariaGeo.detect({ address: !!opts.address });
    userLat = r.lat; userLng = r.lng; window.__userInside = r.inside;
    if (r.address) { const el = document.getElementById('user-address'); if (el) el.textContent = r.address; }
    return { lat: r.lat, lng: r.lng, inside: r.inside, address: r.address, source: r.source };
  }
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve({ lat: userLat, lng: userLng }); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { userLat = pos.coords.latitude; userLng = pos.coords.longitude; resolve({ lat: userLat, lng: userLng }); },
      () => resolve({ lat: userLat, lng: userLng }),
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }
    );
  });
}
function getDistance(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 9999;
  const R = 6371; const dLat = (lat2-lat1)*Math.PI/180; const dLon = (lon2-lon1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * (2*Math.atan2(Math.sqrt(a), Math.sqrt(1-a)));
}
function isOpenNow(hoursString) {
  if (!hoursString) return true;
  const cur = athensNow().minutes;
  const ranges = String(hoursString).split(',').map(r => r.trim()).filter(Boolean);
  let parsedAny = false;
  for (const r of ranges) {
    const m = r.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) continue; parsedAny = true;
    const open = (+m[1])*60 + (+m[2]); let close = (+m[3])*60 + (+m[4]);
    if (close === 0) close = 24*60;
    if (close <= open) { if (cur >= open || cur < close) return true; }
    else if (cur >= open && cur < close) return true;
  }
  return parsedAny ? false : true;
}

async function loadWeather() {
  try {
    const res = await fetch(`${API_BASE}/api/weather`); const data = await res.json(); const c = data.current;
    if (!c) throw new Error('No current');
    const { icon, text } = weatherCodeToIcon(c.weather_code);
    $('#weather-temp').textContent = Math.round(c.temperature_2m) + '°';
    $('#weather-icon').innerHTML = icon;
    $('#weather-text').textContent = text;
    $('#weather-humidity').textContent = c.relative_humidity_2m ?? '--';
    $('#weather-wind').textContent = Math.round(c.speed_10m ?? c.wind_speed_10m ?? 0);
    ensureStamp('#weather-card .weather-meta', 'weather-updated');
    setStamp('weather-updated', c.time || data.current_weather?.time, {});
  } catch (e) { $('#weather-text').textContent = 'Μη διαθέσιμο'; }
  renderNow();
}

async function loadTrafficHome() {
  try {
    const [trafficRes, routesRes] = await Promise.all([
      fetch(`${API_BASE}/api/traffic`).catch(() => null),
      fetch(`${API_BASE}/api/routes?lat=${userLat}&lng=${userLng}`).catch(() => null)
    ]);
    let levelText = 'Μη διαθέσιμο'; let avgSpeed = 0;
    let green = 0, yellow = 0, red = 0, total = 0; let urbanSum = 0, urbanCount = 0;
    let dataUpdatedAt = null; let stale = false;
    if (trafficRes && trafficRes.ok) {
      const traffic = await trafficRes.json();
      dataUpdatedAt = traffic.updatedAt || traffic.checkedAt || null;
      stale = !!dataUpdatedAt && (Date.now() - Date.parse(dataUpdatedAt) > 90*60*1000);
      if (traffic.summary) {
        const { details } = traffic.summary; let highCount = 0, mediumCount = 0;
        details.forEach(d => {
          const lvl = ratioLevel(d); total++;
          if (lvl === 'low') green++; else if (lvl === 'medium') { yellow++; mediumCount++; } else { red++; highCount++; }
          if ((Number(d.freeFlowSpeed) || 0) < 70) { urbanSum += (Number(d.currentSpeed) || 0); urbanCount++; }
          const name = (d.name || '').toLowerCase();
          if (name.includes('πασσαλίδη')) updateRoadSpeed('speed-passalidi', d, lvl);
          else if (name.includes('αντιστάσεως')) updateRoadSpeed('speed-antistaseos', d, lvl);
          else if (name.includes('ανδριανουπόλεως')) updateRoadSpeed('speed-andrianoupoleos', d, lvl);
          else if (name.includes('όλγας')) updateRoadSpeed('speed-olgass', d, lvl);
          else if (name.includes('γεωργικής')) updateRoadSpeed('speed-georgikis', d, lvl);
        });
        avgSpeed = urbanCount > 0 ? Math.round(urbanSum / urbanCount) : (total > 0 ? Math.round(details.reduce((s,d) => s + (Number(d.currentSpeed)||0), 0) / total) : 0);
        const overall = highCount >= 2 ? 'high' : (highCount === 1 || mediumCount >= 2 ? 'medium' : 'low');
        levelText = overall === 'high' ? 'Αυξημένη κίνηση' : (overall === 'medium' ? 'Μέτρια κίνηση' : 'Ομαλή ροή');
        if (stale) levelText = 'Παλαιά δεδομένα κίνησης';
      }
    }
    const levelEl = $('#traffic-level-text');
    levelEl.textContent = levelText;
    levelEl.className = 'level-text ' + (stale ? 'medium' : trafficLevelClass(levelText));
    $('#traffic-avg-speed').textContent = total ? avgSpeed : '—';
    const gPct = total ? Math.round(green/total*100) : 0, yPct = total ? Math.round(yellow/total*100) : 0, rPct = total ? Math.round(red/total*100) : 0;
    $('#bar-green').style.width = gPct + '%'; $('#bar-yellow').style.width = yPct + '%'; $('#bar-orange').style.width = rPct + '%';
    $('#label-green').textContent = gPct + '%'; $('#label-yellow').textContent = yPct + '%'; $('#label-orange').textContent = rPct + '%';
    ensureStamp('.traffic-status-card .card-title-row', 'traffic-updated');
    setStamp('traffic-updated', dataUpdatedAt, { stale });
    const alertCard = $('#main-alert-card'); if (alertCard) alertCard.hidden = true;
    if (routesRes && routesRes.ok) {
      const routesData = await routesRes.json();
      if (routesData.success && Array.isArray(routesData.routes)) {
        const center = routesData.routes.find(r => /αριστοτέλ|χάνθ|κέντρο|aristotel/i.test(r.name));
        const airport = routesData.routes.find(r => /αεροδρόμ|airport|skg/i.test(r.name));
        if (center) { $('#time-center').textContent = center.time_min + ' λεπτά'; const tag = $('#tag-center'); tag.textContent = center.time_min > 18 ? 'Αυξημένη' : 'Μέτρια'; tag.className = 'tag ' + (center.time_min > 18 ? 'tag-high' : 'tag-medium'); }
        if (airport) { $('#time-airport').textContent = airport.time_min + ' λεπτά'; const tag = $('#tag-airport'); tag.textContent = airport.time_min > 25 ? 'Αυξημένη' : 'Μέτρια'; tag.className = 'tag ' + (airport.time_min > 25 ? 'tag-high' : 'tag-medium'); }
      }
    }
  } catch (e) { console.error('Traffic home error', e); }
  renderNow();
}
function updateRoadSpeed(id, d, lvl) {
  const el = document.getElementById(id); if (!el || !d || d.currentSpeed == null) return;
  el.textContent = Math.round(d.currentSpeed) + ' χλμ/ώ';
  el.className = 'road-speed ' + ({ low: 'good', medium: 'medium', high: 'bad' }[lvl || ratioLevel(d)] || 'medium');
}

function ensureTransitExtras() {
  const view = $('#view-transit'); if (!view || document.getElementById('nearby-card')) return;
  const sec = document.createElement('section'); sec.className = 'card'; sec.id = 'nearby-card';
  sec.innerHTML = '<div class="card-title-row"><h3>Ζωντανές θέσεις λεωφορείων</h3><span class="timestamp" id="nearby-updated">—</span></div>' +
    '<p class="helper-text" style="margin:0 0 8px">Θέσεις οχημάτων σε ακτίνα 4 χλμ (πηγή: dedomeno.gr). Δεν είναι αφίξεις στη στάση.</p>' +
    '<div id="nearby-content"><p class="loading-text">Φόρτωση θέσεων...</p></div>';
  view.appendChild(sec);
}
async function loadOasthNearby(lat, lng) {
  ensureTransitExtras();
  const container = $('#nearby-content'); if (!container) return;
  try {
    const res = await fetch(`${API_BASE}/api/oasth/nearby?lat=${lat}&lng=${lng}`); const data = await res.json();
    if (!data.success || !Array.isArray(data.buses) || data.buses.length === 0) {
      container.innerHTML = '<div class="empty-state">Δεν εντοπίστηκαν οχήματα κοντά αυτή τη στιγμή.</div>';
      setStamp('nearby-updated', data.updatedAt || new Date().toISOString(), { fetch: !data.updatedAt }); return;
    }
    const lines = [...new Set(data.buses.map(b => b.line))];
    const summary = '<div class="nearby-lines">' + lines.map(l => `<span class="line-badge">${esc(l)}</span>`).join('') + '</div>';
    const rows = data.buses.slice(0,15).map(b => { const d = Number(b.distance_m); const dist = d < 1000 ? d + ' μ' : (d/1000).toFixed(1) + ' χλμ';
      return `<div class="bus-row"><span class="line-badge">${esc(b.line)}</span><span class="bus-veh">όχημα #${esc(b.vehicle)}</span><span class="bus-dist">${dist}</span></div>`; }).join('');
    container.innerHTML = summary + rows;
    setStamp('nearby-updated', data.updatedAt || new Date().toISOString(), { fetch: !data.updatedAt });
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης θέσεων.</div>'; }
}
function shortToward(t) {
  return String(t || '').replace(/^Τ\.Σ\.\s*/, 'ΤΣ ').replace(/^ΣΤΑΘΜΟΣ\s*/, 'ΣΤ. ').slice(0, 26);
}
async function loadOasthLive() {
  const container = $('#oasth-live-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση αφίξεων...</p>';
  try {
    const { lat, lng } = await getLocation();
    const res = await fetch(`${API_BASE}/api/oasth/live?lat=${lat}&lng=${lng}`); const data = await res.json();
    if (!data.success || !data.stops || data.stops.length === 0) { container.innerHTML = `<div class="empty-state">${esc(data.error || 'Δεν βρέθηκαν κοντινές στάσεις.')}</div>`; loadOasthNearby(lat, lng); return; }
    let html = '';
    data.stops.forEach(stop => {
      const arrivalsHtml = (stop.arrivals && stop.arrivals.length)
        ? stop.arrivals.map(a => `<div class="arrival-chip"><span class="line-badge">${esc(a.line || '?')}</span><span>${Number(a.minutes)}′</span></div>`).join('')
        : '<span class="list-item-sub">Καμία άφιξη σε λίγο</span>';
      const lines = Array.isArray(stop.lines) ? stop.lines : [];
      const shown = lines.slice(0, 6);
      const linesHtml = shown.length
        ? '<div class="stop-lines">' + shown.map(sl => `<span class="sl-chip"><b>${esc(sl.line)}</b>${esc(shortToward(sl.toward))}</span>`).join('') +
          (lines.length > shown.length ? `<span class="sl-more">+${lines.length - shown.length}</span>` : '') + '</div>'
        : '';
      const codeBadge = stop.stop_code ? `<span class="stop-code">#${esc(stop.stop_code)}</span>` : '';
      const outBadge = stop.in_kalamaria === false ? '<span class="stop-out">εκτός Δήμου</span>' : '';
      html += `<div class="stop-card">
        <div class="stop-header"><span class="stop-name">${esc(stop.stopName)}${codeBadge}${outBadge}</span><span class="stop-dist">${Number(stop.distance)} μ</span></div>
        <div class="arrivals-row">${arrivalsHtml}</div>
        ${linesHtml}
      </div>`;
    });
    container.innerHTML = html;
    setStamp('oasth-updated', data.updatedAt || new Date().toISOString(), { fetch: !data.updatedAt });
    loadOasthNearby(lat, lng);
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης αφίξεων.</div>'; }
}

async function loadNews() {
  const container = $('#news-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση νέων...</p>';
  try {
    const res = await fetch(`${API_BASE}/api/news`); const data = await res.json(); const items = data.items || [];
    if (items.length === 0) { container.innerHTML = '<div class="empty-state">Δεν υπάρχουν πρόσφατα νέα.</div>'; return; }
    const dates = items.map(i => i.date ? Date.parse(i.date) : NaN).filter(t => !isNaN(t));
    const newest = dates.length ? Math.max(...dates) : null;
    const staleNews = newest !== null && (Date.now() - newest > 48*3600*1000);
    const banner = staleNews ? `<div class="news-stale">Τα νέα δεν ανανεώνονται αυτή τη στιγμή. Τελευταία δημοσίευση: ${new Date(newest).toLocaleDateString('el-GR')}.</div>` : '';
    container.innerHTML = banner + items.slice(0,10).map(item => `
      <article class="news-card"><a href="${safeUrl(item.link)}" target="_blank" rel="noopener"><h3 class="news-title">${txt(item.title)}</h3><div class="news-meta">${item.date ? new Date(item.date).toLocaleDateString('el-GR') : ''}</div></a></article>`).join('');
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης νέων.</div>'; }
}

async function loadHealth(type = 'pharmacies') {
  const container = $('#health-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση...</p>';
  try {
    if (type === 'pharmacies') {
      const res = await fetch(`${API_BASE}/api/health`); const data = await res.json(); let list = data.pharmacies || [];
      list = list.filter(p => p && p.name && !/Φαρμακεία|Διημερεύοντα|Εφημερεύοντα/i.test(String(p.hours || '')));
      list = list.filter(p => isOpenNow(p.hours));
      list.forEach(p => { p.distance = getDistance(userLat, userLng, p.lat, p.lon); });
      list.sort((a,b) => a.distance - b.distance); list = list.slice(0,10);
      if (list.length === 0) { container.innerHTML = '<div class="empty-state">Δεν βρέθηκαν ανοιχτά εφημερεύοντα φαρμακεία.</div>'; return; }
      container.innerHTML = list.map(p => {
        const distText = p.distance === 9999 ? 'άγνωστη απόστ.' : (p.distance < 1 ? `${Math.round(p.distance*1000)} μ.` : `${p.distance.toFixed(1)} χλμ.`);
        const mapLink = p.lat && p.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${Number(p.lat)},${Number(p.lon)}" target="_blank" style="display:inline-block;margin-top:6px;font-size:0.75rem;color:var(--primary);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>` : '';
        return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(p.name)}</div><div class="list-item-sub">${esc(p.address || '')}<br>${esc(p.hours || '')}<br>${mapLink}</div></div><div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;"><span style="background:#E0F2FE;color:#0369A1;padding:4px 10px;border-radius:12px;font-size:0.75rem;font-weight:600;white-space:nowrap;">${distText}</span>${p.phone ? `<a href="tel:${safeTel(p.phone)}" aria-label="Κλήση" style="color:var(--primary);"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></a>` : ''}</div></div>`;
      }).join('');
    } else {
      const res = await fetch(`${API_BASE}/api/hospitals`); const data = await res.json(); let list = data.hospitals || [];
      list.forEach(h => { h.distance = getDistance(userLat, userLng, h.lat, h.lon); });
      list.sort((a,b) => a.distance - b.distance);
      const hospitalNote = '<p class="list-item-sub" style="margin:0 0 12px">Τμήματα που εφημερεύουν σήμερα. Επιβεβαιώστε τηλεφωνικά. Σε έκτακτη ανάγκη καλέστε 166 ή 112.</p>';
      container.innerHTML = hospitalNote + list.map(h => {
        const distText = h.distance === 9999 ? "" : (h.distance < 1 ? `${Math.round(h.distance*1000)} μ.` : `${h.distance.toFixed(1)} χλμ.`);
        const mapLink = h.lat && h.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${Number(h.lat)},${Number(h.lon)}" target="_blank" style="display:inline-block;margin-top:6px;font-size:0.75rem;color:var(--primary);font-weight:600;text-decoration:none;">Οδηγίες Χάρτη</a>` : '';
        return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(h.name)}</div><div class="list-item-sub">${esc(h.address || '')}<br>${esc((h.specialties || []).join(' · '))}<br>${mapLink}</div></div><div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">${distText ? `<span style="background:#E0F2FE;color:#0369A1;padding:4px 10px;border-radius:12px;font-size:0.75rem;font-weight:600;white-space:nowrap;">${distText}</span>` : ''}${h.phone ? `<a href="tel:${safeTel(h.phone)}" aria-label="Κλήση" style="color:var(--primary);"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></a>` : ''}</div></div>`;
      }).join('');
    }
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης.</div>'; }
}
function initHealthTabs() {
  $$('.tab-mini[data-health]').forEach(btn => btn.addEventListener('click', () => { $$('.tab-mini[data-health]').forEach(b => b.classList.remove('active')); btn.classList.add('active'); loadHealth(btn.dataset.health); }));
}
function validFlightTime(s) { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); if (!m) return null; if (+m[1] < 2000) return null; return `${m[4]}:${m[5]}`; }
async function loadAirport(type = 'arrivals') {
  const container = $('#airport-content'); if (!container) return;
  container.innerHTML = '<p class="loading-text">Φόρτωση πτήσεων...</p>';
  try {
    const res = await fetch(`${API_BASE}/api/airport`); const data = await res.json();
    const list = type === 'arrivals' ? (data.arrivals || []) : (data.departures || []);
    if (list.length === 0) { container.innerHTML = '<div class="empty-state">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</div>'; return; }
    const nowMin = athensNow().minutes;
    container.innerHTML = list.slice(0,12).map(f => {
      const flightNo = f.fnr || f.flight || '—'; const dest = f.apname || '—';
      const sched = validFlightTime(f.sched); const esti = validFlightTime(f.esti);
      const time = esti || sched || '—'; const sub = (esti && sched && esti !== sched) ? `προγρ. ${sched}` : '';
      let status = decodeEntities(String(f.status || '')).replace(/\s+/g, ' ').trim();
      let dotClass = 'gray';
      if (/ακυρ|cancel/i.test(status)) dotClass = 'red';
      else if (/καθυστ|delay/i.test(status)) dotClass = 'orange';
      else if (/αφιξ|προσγει|landed|arrived/i.test(status)) dotClass = 'green';
      else if (/αναχωρ|εν\s*πτή|airborne|departed|επιβιβ|boarding/i.test(status)) dotClass = 'blue';
      if (!status) { if (sched) { const [hh, mm] = sched.split(':').map(Number); status = (hh*60+mm) > nowMin ? 'Προγραμματισμένη' : 'Χωρίς ζωντανή κατάσταση'; } else status = '—'; }
      return `<div class="list-item"><div class="list-item-main"><div class="list-item-title">${esc(f.alname || f.al || '')} ${esc(flightNo)} · ${esc(dest)}</div><div class="list-item-sub"><span class="status-dot ${dotClass}"></span>${esc(status)}${sub ? ' · ' + esc(sub) : ''}</div></div><div class="list-item-right">${esc(time)}</div></div>`;
    }).join('');
    ensureStamp('#view-airport .card', 'airport-updated');
    const ageMs = data.updatedAt ? (Date.now() - Date.parse(data.updatedAt)) : Infinity;
    setStamp('airport-updated', data.updatedAt, { stale: ageMs > 30*60*1000 });
  } catch (e) { container.innerHTML = '<div class="empty-state">Σφάλμα φόρτωσης πτήσεων.</div>'; }
}
function initFlightTabs() {
  $$('.tab-mini[data-flight]').forEach(btn => btn.addEventListener('click', () => { $$('.tab-mini[data-flight]').forEach(b => b.classList.remove('active')); btn.classList.add('active'); loadAirport(btn.dataset.flight); }));
}

function initRoutes() {
  const ktelChip = document.querySelector('.dest-chip[data-name="ΚΤΕΛ"]');
  if (ktelChip) { ktelChip.dataset.name = 'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ'; ktelChip.textContent = 'ΚΤΕΛ Μακεδονίας'; }
  const quick = $('#quick-dests');
  if (quick && !quick.querySelector('[data-name="ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ"]')) {
    const b = document.createElement('button'); b.className = 'dest-chip'; b.dataset.name = 'ΚΤΕΛ ΧΑΛΚΙΔΙΚΗΣ'; b.dataset.lat = '40.5752970'; b.dataset.lng = '22.9842925'; b.textContent = 'ΚΤΕΛ Χαλκιδικής'; quick.appendChild(b);
  }
  const btn = $('#btn-calc-route');
  if (btn) btn.addEventListener('click', async () => {
    const to = $('#route-to').value.trim(); if (!to) return;
    const resultCard = $('#route-result-card'); const content = $('#route-result-content');
    resultCard.hidden = false; content.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
    try {
      let dest = resolveDestination(to); let label = dest ? dest.name : to;
      if (!dest) {
        const geoRes = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(to)}&lat=${userLat}&lon=${userLng}&radius=15000`); const geo = await geoRes.json();
        if (!geo.success) { content.innerHTML = '<div class="empty-state">Δεν βρέθηκε η διεύθυνση.</div>'; return; }
        const far = getDistance(userLat, userLng, geo.lat, geo.lon);
        if (far > 60) { content.innerHTML = `<div class="empty-state">Το αποτέλεσμα («${esc(geo.address || to)}») απέχει ~${Math.round(far)} χλμ από εσένα. Δοκίμασε πιο συγκεκριμένη διεύθυνση ή επίλεξε γρήγορο προορισμό.</div>`; return; }
        dest = { lat: geo.lat, lon: geo.lon }; label = geo.address || to;
      }
      const routeRes = await fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${dest.lat}&endLng=${dest.lon}`); const route = await routeRes.json();
      if (!route.success) { content.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού διαδρομής.</div>'; return; }
      content.innerHTML = `<div style="text-align:center;padding:10px 0"><div style="font-size:2rem;font-weight:700;color:var(--primary)">${route.time_min} λεπτά</div><div style="color:var(--text-muted);margin-top:4px">${route.distance_km} χλμ</div><div style="margin-top:12px;font-size:0.9rem">${esc(label)}</div></div>`;
    } catch (e) { content.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; }
  });
  $$('.dest-chip').forEach(chip => chip.addEventListener('click', () => {
    const lat = parseFloat(chip.dataset.lat); const lng = parseFloat(chip.dataset.lng);
    const content = $('#route-result-content'); $('#route-result-card').hidden = false;
    if (isFinite(lat) && isFinite(lng)) {
      content.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
      fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${lat}&endLng=${lng}`)
        .then(r => r.json()).then(route => {
          if (!route.success) { content.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού διαδρομής.</div>'; return; }
          content.innerHTML = `<div style="text-align:center;padding:10px 0"><div style="font-size:2rem;font-weight:700;color:var(--primary)">${route.time_min} λεπτά</div><div style="color:var(--text-muted);margin-top:4px">${route.distance_km} χλμ</div><div style="margin-top:12px;font-size:0.9rem">${esc(chip.textContent)}</div></div>`;
        }).catch(() => { content.innerHTML = '<div class="empty-state">Σφάλμα.</div>'; });
    } else { $('#route-to').value = chip.dataset.name; $('#btn-calc-route').click(); }
  }));
}

async function saveWorkAddress() {
  const input = document.getElementById('work-address-input').value; const status = document.getElementById('work-address-status');
  if (!input) return;
  status.innerText = 'Αναζήτηση...'; status.style.color = 'var(--text-muted)';
  try {
    const res = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(input)}&lat=${userLat}&lon=${userLng}&radius=15000`); const data = await res.json();
    if (data.success) {
      workLocation = { lat: data.lat, lon: data.lon, address: data.address };
      localStorage.setItem('workLocation', JSON.stringify(workLocation));
      status.innerText = 'Αποθηκεύτηκε!'; status.style.color = 'var(--green)';
      document.getElementById('work-address-input').value = data.address;
      document.getElementById('work-route-card').hidden = false; fetchWorkRoute();
    } else { status.innerText = 'Δεν βρέθηκε. Δοκιμάστε ξανά.'; status.style.color = 'var(--red)'; }
  } catch (e) { status.innerText = 'Σφάλμα δικτύου.'; status.style.color = 'var(--red)'; }
}
async function fetchWorkRoute() {
  const container = document.getElementById('work-route-content'); const card = document.getElementById('work-route-card');
  if (!workLocation) { if (card) card.hidden = true; return; }
  if (card) card.hidden = false;
  try {
    const res = await fetch(`${API_BASE}/api/route-single?startLat=${userLat}&startLng=${userLng}&endLat=${workLocation.lat}&endLng=${workLocation.lon}`); const data = await res.json();
    if (data.success) container.innerHTML = `<div style="font-size:2rem;font-weight:700;color:var(--primary);">${data.time_min} λεπτά</div><div style="font-size:0.9rem;color:var(--text-muted);margin-top:4px;">${esc(data.distance_km)} χλμ • ${esc(String(workLocation.address || '').split(',')[0])}</div>`;
    else container.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>';
  } catch (e) { container.innerHTML = '<p class="helper-text">Σφάλμα.</p>'; }
}
function closeNotifications(e) { if (e) e.stopPropagation(); document.getElementById('notifications-modal').classList.add('hidden'); }
async function openNotifications() {
  const modal = document.getElementById('notifications-modal'); const content = document.getElementById('notifications-content');
  modal.classList.remove('hidden'); content.innerHTML = '<p class="loading-text">Φόρτωση ειδοποιήσεων...</p>';
  try {
    const [incRes, alertsRes, eqRes] = await Promise.all([
      fetch(`${API_BASE}/api/traffic/incidents`).catch(() => null),
      fetch(`${API_BASE}/api/alerts`).catch(() => null),
      fetch(`${API_BASE}/api/earthquakes`).catch(() => null)
    ]);
    let html = '';
    if (alertsRes && alertsRes.ok) { const data = await alertsRes.json(); if (data.alerts && data.alerts.length > 0) { html += `<h3 class="section-title" style="margin-top:0">Έκτακτα Δελτία</h3><ul class="eq-list" style="margin-bottom:20px">`; data.alerts.forEach(a => { html += `<li><div class="eq-info"><strong>${txt(a.title)}</strong></div></li>`; }); html += '</ul>'; } }
    if (incRes && incRes.ok) { const data = await incRes.json(); if (data.incidents && data.incidents.length > 0) { html += `<h3 class="section-title">Τροχαία</h3><ul class="eq-list" style="margin-bottom:20px">`; data.incidents.forEach(i => { html += `<li><div class="eq-info"><strong>${txt(i.title)}</strong><br><small>${formatTime(i.published_at)}</small></div></li>`; }); html += '</ul>'; } }
    if (eqRes && eqRes.ok) { const data = await eqRes.json(); if (data.features && data.features.length > 0) { html += `<h3 class="section-title">Πρόσφατοι Σεισμοί</h3><ul class="eq-list">`; data.features.forEach(f => { const mag = f.properties.mag || 0; const place = f.properties.place || 'Άγνωστη περιοχή'; const time = new Date(f.properties.time).toLocaleString('el-GR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); html += `<li><div class="eq-info"><strong>${esc(place)}</strong><br><small>${esc(time)}${f.properties.distance_km != null ? ' · ~' + Number(f.properties.distance_km) + ' χλμ από την Καλαμαριά' : ''}</small></div><div class="eq-mag ${mag >= 5 ? 'high' : 'warn'}">${mag.toFixed(1)} R</div></li>`; }); html += '</ul>'; } }
    if (html === '') html = '<div class="empty-state">Δεν υπάρχουν πρόσφατες ειδοποιήσεις.</div>';
    content.innerHTML = html;
  } catch (e) { content.innerHTML = '<div class="empty-state">Σφάλμα κατά τη φόρτωση.</div>'; }
}

function renderNow() {
  const M = window.KalamariaMetro; const list = $('#now-list'); if (!M || !list) return;
  const t = athensNow(); const slot = M.slot(t.minutes);
  const slotLabel = { morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Νύχτα' }[slot];
  const clock = M.fmt(t.minutes);
  const rows = [];
  const st = M.status(t.day, t.minutes); const d = M.describe(st);
  rows.push({ k: 'Μετρό', v: d.headline + ', ' + d.short, tone: d.tone });
  const trafficEl = $('#traffic-level-text'); const traffic = trafficEl ? trafficEl.textContent.trim() : '';
  if (traffic && traffic !== '—' && traffic !== 'Μη διαθέσιμο') { const tone = ((trafficEl.className || '').match(/good|medium|bad/) || [])[0] || ''; rows.push({ k: 'Κίνηση', v: traffic, tone }); }
  const temp = ($('#weather-temp') ? $('#weather-temp').textContent : '').trim();
  const wtxt = ($('#weather-text') ? $('#weather-text').textContent : '').trim();
  if (temp && !temp.startsWith('--') && wtxt && !/Φόρτωση|Μη διαθέσιμο/.test(wtxt)) rows.push({ k: 'Καιρός', v: temp + ' · ' + wtxt, tone: '' });
  if (slot === 'night') rows.push({ k: 'Εφημερίες', v: 'Φαρμακεία και νοσοκομεία που εφημερεύουν απόψε', tone: '' });
  if (window.__userInside === false) rows.push({ k: 'Θέση', v: 'Βρίσκεσαι εκτός Καλαμαριάς', tone: '' });
  list.innerHTML = rows.map(r => `<li><span class="k">${esc(r.k)}</span><span class="v ${esc(r.tone || '')}">${esc(r.v)}</span></li>`).join('');
  const label = $('#now-label'); if (label) label.textContent = slotLabel + ' · ' + clock;
  const actionsByslot = {
    night: [['Εφημερεύοντα φαρμακεία', 'health', ''], ['Νοσοκομεία', 'health', 'hospitals'], ['Έκτακτη ανάγκη', '', 'emergency']],
    morning: [['Μετρό', 'metro', ''], ['Λεωφορεία', 'transit', '']],
    noon: [['Φαρμακείο τώρα', 'health', ''], ['Λεωφορεία', 'transit', '']],
    evening: [['Φαρμακείο τώρα', 'health', ''], ['Μετρό', 'metro', '']]
  }[slot];
  const actions = $('#now-actions');
  if (actions) actions.innerHTML = actionsByslot.map(([text, view, extra], i) => {
    const cls = 'now-action' + (i === 0 ? '' : ' secondary');
    if (extra === 'emergency') return `<button class="${cls}" data-action="emergency">${esc(text)}</button>`;
    return `<button class="${cls}" data-view="${esc(view)}"${extra ? ` data-health="${esc(extra)}"` : ''}>${esc(text)}</button>`;
  }).join('');
}
function renderMetroView() {
  const M = window.KalamariaMetro; if (!M) return;
  const t = athensNow(); const d = M.describe(M.status(t.day, t.minutes));
  const statusEl = $('#metro-status'); if (statusEl) statusEl.innerHTML = `<div class="metro-status ${esc(d.tone)}"><strong>${esc(d.headline)}</strong><span>${esc(d.detail)}</span></div>`;
  const hoursEl = $('#metro-hours'); if (hoursEl) hoursEl.innerHTML = M.HOURS_TABLE.map(r => `<div class="metro-row"><span>${esc(r[0])}</span><strong>${esc(r[1])}</strong></div>`).join('') + '<p class="helper-text">Οι ώρες αφορούν την πρώτη και την τελευταία αναχώρηση από τους τερματικούς σταθμούς (Νέος Σιδηροδρομικός Σταθμός, Νέα Ελβετία, Μίκρα). Σε ενδιάμεσους σταθμούς οι ώρες διαφέρουν λίγα λεπτά.</p>';
  const stEl = $('#metro-stations'); if (stEl) stEl.innerHTML = M.STATIONS.map(n => `<a class="metro-station" href="${esc(M.mapsUrl(n))}" target="_blank" rel="noopener"><span class="metro-dot"></span><span class="metro-name">${esc(n)}</span><small>Οδηγίες περπατήματος</small></a>`).join('');
  const infoEl = $('#metro-info'); if (infoEl) infoEl.innerHTML = `<p>Συχνότητα (ενδεικτικά): περίπου κάθε ${esc(M.HEADWAY_MAIN)} λεπτά στο κεντρικό τμήμα και κάθε ${esc(M.HEADWAY_KALAMARIA)} λεπτά προς την Καλαμαριά.</p><p>Διάρκεια διαδρομής (ενδεικτικά): Μίκρα μέχρι Νέο Σιδηροδρομικό Σταθμό 24 έως 26 λεπτά, Καλαμαριά μέχρι το κέντρο κάτω από 20 λεπτά.</p><p>Ο κλάδος της Καλαμαριάς συνδέεται με τη βασική γραμμή στον σταθμό 25ης Μαρτίου.</p><p><a class="inline-link" href="${esc(M.OFFICIAL_URL)}" target="_blank" rel="noopener">Επίσημη ενημέρωση και ανακοινώσεις Μετρό Θεσσαλονίκης</a></p>`;
}

const ICO_ROAD = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
const ICO_TRANSIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/><circle cx="9" cy="14" r=".8"/><circle cx="15" cy="14" r=".8"/></svg>';
const ICO_OK = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>';

async function loadNotices() {
  const now = Date.now();
  let manual = [];
  try {
    const res = await fetch('notices.json', { cache: 'no-store' });
    if (res.ok) {
      const items = (await res.json()).notices || [];
      manual = items.filter(n => n && n.text &&
        (n.category === 'traffic' || n.category === 'transit') &&
        (!n.from || now >= Date.parse(n.from)) && (!n.to || now <= Date.parse(n.to)));
    }
  } catch (e) { /* offline: no manual notices */ }
  let board = { road: [], transit: [], updatedAt: null };
  try {
    const res = await fetch(`${API_BASE}/api/traffic/board`, { cache: 'no-store' });
    if (res.ok) { const d = await res.json(); if (d.success) board = { road: d.road || [], transit: d.transit || [], updatedAt: d.updatedAt || null }; }
  } catch (e) { /* keep empty board */ }
  window.__board = { manual, board };
  renderNotices();
}

function renderNotices() {
  const { manual = [], board = { road: [], transit: [] } } = window.__board || {};
  const items = [];
  manual.forEach(n => items.push({ kind: n.category === 'transit' ? 'transit' : 'road', title: n.text, url: null, when: n.from || null, source: n.source || 'Δήμος / χειροκίνητη σημείωση' }));
  (board.transit || []).forEach(t => items.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  (board.road || []).forEach(t => items.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' }));
  items.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));

  const LIMIT = 4;
  const head = `<div class="board-head"><h3>${ICO_ROAD} Κίνηση &amp; Μεταφορές — Θεσσαλονίκη</h3><button class="refresh-btn" data-action="board-refresh" aria-label="Ανανέωση"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg></button></div>`;
  let body;
  if (items.length === 0) {
    body = `<div class="board-clear">${ICO_OK} Δεν υπάρχουν ενεργά συμβάντα κίνησης ή μεταφορών αυτή τη στιγμή.</div>`;
  } else {
    body = items.map((it, i) => `
      <div class="board-item${i >= LIMIT ? ' board-hidden' : ''}">
        <span class="board-ico ${it.kind}">${it.kind === 'transit' ? ICO_TRANSIT : ICO_ROAD}</span>
        <div class="board-body">
          <div class="board-kind ${it.kind}">${it.kind === 'transit' ? 'ΜΜΜ' : 'Οδική κυκλοφορία'}</div>
          <div class="board-title">${it.url ? `<a href="${safeUrl(it.url)}" target="_blank" rel="noopener">${txt(it.title)}</a>` : txt(it.title)}</div>
          <div class="board-meta">${esc(it.source)}${it.when ? ' · ' + esc(formatWhen(it.when)) : ''}</div>
        </div>
      </div>`).join('');
    if (items.length > LIMIT) body += `<button class="board-more" data-action="board-more">Περισσότερα (${items.length - LIMIT})</button>`;
  }
  const stamp = board.updatedAt ? `<div class="board-sub" style="margin-top:8px">Ενημέρωση: ${esc(formatWhen(board.updatedAt))} · μόνο ό,τι επηρεάζει κυκλοφορία &amp; ΜΜΜ</div>` : '';
  const html = `<section class="card board-card">${head}${body}${stamp}</section>`;
  $$('.notice-slot').forEach(el => { el.innerHTML = html; el.hidden = false; });
  const badge = $('#notif-badge'); if (badge) badge.hidden = items.length === 0;
}

function initQuickActions() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="emergency"]')) { const sheet = $('#emergency-sheet'); if (!sheet) return; sheet.hidden = !sheet.hidden; if (!sheet.hidden) sheet.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    if (e.target.closest('[data-action="board-refresh"]')) { loadNotices(); return; }
    const more = e.target.closest('[data-action="board-more"]');
    if (more) { $$('.board-item.board-hidden').forEach(el => el.classList.remove('board-hidden')); more.remove(); return; }
    const n = e.target.closest('.now-action[data-view]');
    if (n) showView(n.dataset.view, { health: n.dataset.health });
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { setGreeting(); renderNow(); loadNotices(); } });
  setInterval(() => { setGreeting(); renderNow(); }, 60 * 1000);
  setInterval(loadNotices, 5 * 60 * 1000);
}
function initPWA() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredPrompt = e;
    const btn = $('#btn-install');
    if (btn) { btn.hidden = false; btn.addEventListener('click', async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; btn.hidden = true; }); }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  injectPatchStyles();
  setGreeting();
  initNavigation();
  initHealthTabs();
  initFlightTabs();
  initRoutes();
  initPWA();
  initQuickActions();
  ensureTransitExtras();
  renderNow();
  loadNotices();
  $$('.qa-btn[data-view="transit"], .qa-btn[data-view="metro"]').forEach(b => b.remove());
  if (workLocation) { document.getElementById('work-route-card').hidden = false; document.getElementById('work-address-input').value = workLocation.address || ''; }
  $('#btn-refresh-traffic')?.addEventListener('click', loadTrafficHome);
  $('#btn-refresh-oasth')?.addEventListener('click', loadOasthLive);
  $('#btn-alert-route')?.addEventListener('click', () => showView('routes'));
  $('#btn-notifications')?.addEventListener('click', openNotifications);
  try { const loc = await getLocation({ address: false }); console.log('Θέση:', loc); } catch (e) { console.warn('Location detection failed', e); }
  loadWeather();
  loadTrafficHome();
  fetchWorkRoute();
});