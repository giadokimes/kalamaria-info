// Κεντρικοί loaders: ζωντανά + στατικά, πάντα με last-good και ρητή φρεσκάδα.
import { api, localData } from './api';
import { set, state, local } from './store';
import { athensNow, ageMin, addDays, fmtMin } from './time';
import { currentPos, distKm, walkMin } from './geo';
import { loadCatalog, nearestStops, nextDepartures, indexEntryForDisplay, loadIndex, loadTimetable, activeServicesFor } from './gtfs';

/* ---------- Μετρό (στατικό ωράριο, ρητή πηγή) ---------- */
const FIRST = 5 * 60 + 15;
const END_BY_DAY: Record<number, number> = { 0: 1470, 1: 1470, 2: 1470, 3: 1470, 4: 1470, 5: 1560, 6: 1560 };
export const METRO_STATIONS = ['Νομαρχία', 'Καλαμαριά', 'Αρετσού', 'Νέα Κρήνη', 'Μίκρα'];
export function metroStatus(now = athensNow()) {
  let svcDay = now.weekday, m = now.minutes;
  if (m < FIRST) { svcDay = (svcDay + 6) % 7; m += 1440; }
  const end = END_BY_DAY[svcDay];
  const open = m >= FIRST && m < end;
  const lastTime = fmt(end);
  if (open) {
    const soon = end - m <= 30;
    return { open, tone: soon ? 'medium' : 'good', headline: 'Σε λειτουργία', short: 'κάθε ~4,5′ προς το κέντρο', lastTime, minsToLast: end - m, detail: (soon ? 'Τελευταία δρομολόγια. ' : '') + 'Τελευταία αναχώρηση από τους τερματικούς στις ' + lastTime + '.' };
  }
  return { open, tone: 'bad', headline: 'Εκτός ωραρίου', short: 'πρώτη αναχώρηση ' + fmt(FIRST), lastTime, nextTime: fmt(FIRST), minsToOpen: 1440 + FIRST - m, detail: 'Πρώτη αναχώρηση στις ' + fmt(FIRST) + '.' };
}
function fmt(min: number) { const m = ((min % 1440) + 1440) % 1440; const p = (n: number) => (n < 10 ? '0' + n : '' + n); return p(Math.floor(m / 60)) + ':' + p(m % 60); }

/* ---------- Καιρός ---------- */
export async function loadWeather() {
  const r = await api('/api/weather');
  const d = r.data || {};
  const w = d.current || d.weather || d;
  const temp = w.temp ?? w.temperature ?? w.temperature_2m ?? null;
  const code = w.code ?? w.weather_code ?? null;
  const desc = w.desc || w.description || w.condition || wmoDesc(code);
  set({ weather: { temp, desc, code, humidity: w.humidity ?? w.relative_humidity_2m ?? null, wind: w.wind ?? w.wind_speed_10m ?? null, ts: r.ts, stale: r.stale, ok: r.ok && temp != null } });
  return state.weather;
}
export function wmoDesc(code: number | null): string {
  if (code == null) return '';
  if (code === 0) return 'Αίθριος';
  if (code <= 2) return 'Λίγα σύννεφα';
  if (code === 3) return 'Συννεφιά';
  if (code >= 45 && code <= 48) return 'Ομίχλη';
  if (code >= 51 && code <= 57) return 'Ψιλή βροχή';
  if (code >= 61 && code <= 67) return 'Βροχή';
  if (code >= 71 && code <= 77) return 'Χιόνι';
  if (code >= 80 && code <= 82) return 'Μπόρες';
  if (code >= 85 && code <= 86) return 'Χιονόνερο';
  if (code >= 95) return 'Καταιγίδα';
  return 'Συννεφιά';
}
export function weatherIcon(w: any): string {
  const c = w && w.code; const d = (w && w.desc) || '';
  if (c != null) { if (c === 0) return 'sun'; if (c <= 3) return 'cloud'; if (c >= 51 && c <= 67) return 'rain'; if (c >= 71 && c <= 86) return 'rain'; if (c >= 95) return 'rain'; return 'cloud'; }
  if (/βροχ|καταιγ|χιον/i.test(d)) return 'rain';
  if (/συννεφ|σύννεφ/i.test(d)) return 'cloud';
  return 'sun';
}

/* ---------- Κίνηση ---------- */
function ratioLevel(d: any) { const ff = +d.freeFlowSpeed || 0; const r = ff > 0 ? (+d.currentSpeed || 0) / ff : +d.ratio; if (!isFinite(r)) return 'medium'; return r >= 0.8 ? 'low' : r >= 0.5 ? 'medium' : 'high'; }
export async function loadTraffic() {
  const p = currentPos();
  const [tr, rr] = await Promise.all([api('/api/traffic'), api('/api/routes?lat=' + p.lat + '&lng=' + p.lng)]);
  const roads: any[] = []; let g = 0, y = 0, r = 0, tot = 0, uSum = 0, uN = 0;
  const ds = (tr.data && tr.data.summary && tr.data.summary.details) || [];
  for (const d of ds) {
    const lv = ratioLevel(d); tot++;
    if (lv === 'low') g++; else if (lv === 'medium') y++; else r++;
    if ((+d.freeFlowSpeed || 0) < 70) { uSum += +d.currentSpeed || 0; uN++; }
    roads.push({ name: d.name, speed: Math.round(+d.currentSpeed || 0), level: lv });
  }
  const hc = roads.filter((x) => x.level === 'high').length, mc = roads.filter((x) => x.level === 'medium').length;
  const ov = hc >= 2 ? 'high' : (hc === 1 || mc >= 2 ? 'medium' : 'low');
  const ts = tr.data && (tr.data.fetchedAt || tr.data.updatedAt) || tr.ts;
  const stale = ageMin(ts) > 30;
  const routes: any = {};
  for (const x of (rr.data && rr.data.routes) || []) {
    if (x.error) continue;
    if (/Αριστοτέλους|Κέντρο/.test(x.name)) routes.center = x;
    if (/Αεροδρόμιο/.test(x.name)) routes.airport = x;
  }
  set({
    traffic: {
      ok: tot > 0, stale, ts,
      level: stale ? 'Παλαιά δεδομένα κίνησης' : ov === 'high' ? 'Αυξημένη κίνηση' : ov === 'medium' ? 'Μέτρια κίνηση' : 'Ομαλή ροή',
      tone: stale ? 'medium' : ov === 'high' ? 'bad' : ov === 'medium' ? 'medium' : 'good',
      avg: uN ? Math.round(uSum / uN) : tot ? Math.round(ds.reduce((s: number, d: any) => s + (+d.currentSpeed || 0), 0) / tot) : 0,
      pct: { g: tot ? Math.round(g / tot * 100) : 0, y: tot ? Math.round(y / tot * 100) : 0, r: tot ? Math.round(r / tot * 100) : 0 },
      roads, routes
    }
  });
  return state.traffic;
}

/* ---------- Ανακοινώσεις / ειδοποιήσεις ---------- */
export async function loadNotices() {
  const now = Date.now();
  const nj = await localData('notices.json');
  const live = ((nj.data && nj.data.notices) || []).filter((n: any) => n && n.text && (!n.from || now >= Date.parse(n.from)) && (!n.to || now <= Date.parse(n.to)));
  const critical = live.filter((n: any) => n.level === 'critical');
  const manual = live.filter((n: any) => n.category === 'traffic' || n.category === 'transit');
  const [al, bd] = await Promise.all([api('/api/alerts'), api('/api/traffic/board')]);
  const alerts = critical.concat((al.data && al.data.alerts) || []);
  const board: any[] = manual.map((n: any) => ({ kind: n.category === 'transit' ? 'transit' : 'road', title: n.text, url: n.url, when: n.from, source: n.source || 'Επίσημη ανακοίνωση' }));
  for (const t of (bd.data && bd.data.transit) || []) board.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' });
  for (const t of (bd.data && bd.data.road) || []) board.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' });
  board.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));
  set({ alerts, notices: board, alertsTs: Date.now() });
  return { alerts, board };
}

/* ---------- Φαρμακεία: ποτέ κενό ---------- */
export async function loadPharmacies() {
  const base = await localData('data/pharmacies.json');
  const live = await api('/api/health');
  const liveList = (live.data && live.data.pharmacies) || [];
  const d = base.data || {};
  const today = athensNow().dateStr;
  const dutyEntry = (d.duty || {})[today];
  const published = liveList.length > 0 ? true : !!(dutyEntry && dutyEntry.published);
  const dutyToday = liveList.length > 0 ? liveList : ((dutyEntry && dutyEntry.entries) || []);
  set({
    pharmacies: {
      ok: base.ok || live.ok, stale: base.stale, ts: base.ts,
      published, dutyToday,
      directory: d.directory || [], regular: d.regular_hours || {}, meta: d.meta || {},
      nearby: d.nearby_areas || [], live: liveList.length > 0
    }
  });
  return state.pharmacies;
}
export function openNowRegular(hours: any, now = athensNow()): boolean {
  if (!hours) return false;
  const month = parseInt(now.dateStr.slice(5, 7), 10);
  const table = (hours.summer_months || []).includes(month) ? hours.summer : hours.winter;
  if (!table) return false;
  const dk = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][now.weekday];
  const ranges = table[dk] || [];
  for (const r of ranges) {
    const m = String(r).match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const o = (+m[1]) * 60 + (+m[2]); let c = (+m[3]) * 60 + (+m[4]); if (c === 0) c = 1440;
    if (c <= o) { if (now.minutes >= o || now.minutes < c) return true; }
    else if (now.minutes >= o && now.minutes < c) return true;
  }
  return false;
}
// Κυριακή/αργία χωρίς δημοσιευμένη εφημερία: μόνο εφημερεύοντα λειτουργούν.
// Ορθόδοξο Πάσχα (Meeus, Ιουλιανό) → κινητές αργίες.
function orthodoxEaster(year: number): Date {
  const a = year % 4, b = year % 7, c = year % 19;
  const d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  // Ιουλιανό → Γρηγοριανό (+13 για 1900–2099).
  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCDate(dt.getUTCDate() + 13);
  return dt;
}
function iso(d: Date): string { return d.toISOString().slice(0, 10); }
function holidaysFor(year: number): Set<string> {
  const s = new Set<string>([
    `${year}-01-01`, `${year}-01-06`, `${year}-03-25`, `${year}-05-01`,
    `${year}-08-15`, `${year}-10-28`, `${year}-12-25`, `${year}-12-26`,
  ]);
  const e = orthodoxEaster(year);
  const off = (n: number) => { const d = new Date(e); d.setUTCDate(d.getUTCDate() + n); s.add(iso(d)); };
  off(-48); // Καθαρά Δευτέρα
  off(-2);  // Μεγάλη Παρασκευή
  off(1);   // Δευτέρα του Πάσχα
  off(50);  // Αγίου Πνεύματος
  return s;
}
const holidayCache: Record<number, Set<string>> = {};
export function isHolidayLike(now = athensNow()): boolean {
  if (now.weekday === 0) return true;
  const y = +now.dateStr.slice(0, 4);
  if (!holidayCache[y]) holidayCache[y] = holidaysFor(y);
  return holidayCache[y].has(now.dateStr);
}

/* ---------- Νοσοκομεία ---------- */
export async function loadHospitals() {
  const base = await localData('hospitals.json');
  const live = await api('/api/hospitals');
  const liveList = (live.data && live.data.hospitals) || [];
  const list = liveList.length ? liveList : ((base.data && base.data.hospitals) || []);
  const p = currentPos();
  const withDist = list.map((h: any) => ({ ...h, distance: h.lat != null ? distKm(p.lat, p.lng, h.lat, h.lon) : 9999 }));
  withDist.sort((a: any, b: any) => a.distance - b.distance);
  set({ hospitals: { list: withDist, ok: list.length > 0, live: liveList.length > 0, ts: liveList.length ? live.ts : base.ts, meta: (base.data && base.data.meta) || null } });
  return state.hospitals;
}

/* ---------- Στάσεις & επόμενο λεωφορείο ---------- */
function stopEntry(s: any, catRoutes: Record<string, any[]>, p: any, live: boolean): any {
  const lat = s.lat != null ? s.lat : s.stop_lat;
  const lng = s.lng != null ? s.lng : s.stop_lon;
  return {
    stop_code: s.stop_code,
    stopName: s.stopName || s.stop_name,
    lat, lng,
    distance: distKm(p.lat, p.lng, lat, lng) * 1000,
    // ζωντανά stops φέρνουν `lines`· ενοποιούμε με τον στατικό κατάλογο για ωράριο/pills
    routes: catRoutes[String(s.stop_code)] || (s.lines || []).map((l: any) => ({ route_short_name: l.line })),
    arrivals: live ? (s.arrivals || []) : [],
    arrivals_status: live ? (s.arrivals_status || 'live') : 'schedule'
  };
}
function mergeByCode(prev: any[], next: any[]): any[] {
  const m = new Map<string, any>();
  for (const s of prev) m.set(String(s.stop_code), s);
  for (const s of next) m.set(String(s.stop_code), s);
  return Array.from(m.values());
}
function capStops(list: any[], keep: (string | null)[], max = 12): any[] {
  const keepSet = new Set(keep.filter(Boolean).map(String));
  const sorted = list.slice().sort((a: any, b: any) => (a.distance || 0) - (b.distance || 0));
  const out: any[] = [];
  for (const s of sorted) {
    if (keepSet.has(String(s.stop_code)) || out.length < max) out.push(s);
  }
  return out;
}
export async function loadStops() {
  const p = currentPos();
  const cat = await loadCatalog().catch(() => null);
  const catRoutes: Record<string, any[]> = {};
  const catByCode: Record<string, any> = {};
  for (const s of (cat && cat.stops) || []) {
    catRoutes[String(s.stop_code)] = s.routes || [];
    catByCode[String(s.stop_code)] = s;
  }
  const favs = local.get<string[]>('favs', []);
  // Η επιλογή στάσης είναι sticky: αλλάζει ΜΟΝΟ με ρητή ενέργεια χρήστη (chip/αναζήτηση).
  // Ποτέ αυτόματα λόγω ανανέωσης τηλεματικής ή αλλαγής θέσης.
  const savedSel = state.selected || local.get<string>('stop', null);
  const ensureSel = (list: any[]): any[] => {
    if (!savedSel || list.some((s) => String(s.stop_code) === String(savedSel))) return list;
    const c = catByCode[String(savedSel)];
    if (c) return list.concat(stopEntry(c, catRoutes, p, false));
    const prev = (state.stops || []).find((s: any) => String(s.stop_code) === String(savedSel));
    if (prev) return list.concat({ ...prev, arrivals: [], arrivals_status: 'schedule' });
    return list;
  };
  // 1) Άμεσα: στάσεις από τον στατικό κατάλογο (ωράριο GTFS) — ποτέ κενή οθόνη.
  const near = await nearestStops(p, 8);
  const stops = ensureSel(near.map((s: any) => stopEntry(s, catRoutes, p, false)));
  const codes = stops.map((s: any) => String(s.stop_code));
  const sel = savedSel && codes.includes(String(savedSel)) ? String(savedSel)
    : (favs.find((f) => codes.includes(f)) || codes[0] || null);
  set({ stops, selected: sel, stopsLive: false, stopsTs: null });
  await computeNextBus();

  // 2) Αναβάθμιση σε ζωντανή τηλεματική μόλις απαντήσει.
  const r = await api('/api/oasth/live?lat=' + p.lat + '&lng=' + p.lng, 14000);
  const liveStops = (r.data && r.data.stops) || [];
  if (liveStops.length) {
    // Ένωση στατικών + ζωντανών: οι στάσεις δεν εξαφανίζονται όταν η τηλεματική
    // επιστρέφει λιγότερες/διαφορετικές στάσεις, και η επιλογή δεν αλλάζει μόνη της.
    let merged = mergeByCode(stops, liveStops.map((s: any) => stopEntry(s, catRoutes, p, true)));
    merged = capStops(merged, [sel, ...favs]);
    merged = ensureSel(merged);
    set({ stops: merged, selected: sel, stopsLive: true, stopsTs: r.ts });
    await computeNextBus();
  }
  return state.stops;
}
export function selectedStop(): any {
  const stops = state.stops || [];
  return stops.find((s: any) => String(s.stop_code) === String(state.selected)) || stops[0] || null;
}
async function nextForStop(s: any, now: any): Promise<any> {
  if (!s) return null;
  if (s.arrivals_status === 'live' && (s.arrivals || []).length) {
    const a = s.arrivals.slice().sort((x: any, y: any) => x.minutes - y.minutes)[0];
    return { minutes: a.minutes, line: a.line, toward: a.toward, live: true, stop: s.stopName || s.stop_name, ts: Date.now() };
  }
  let best: any = null;
  for (const rt of (s.routes || []).slice(0, 8)) {
    const entry = await indexEntryForDisplay(rt.route_short_name || rt.display || '');
    if (!entry) continue;
    for (const dir of (entry.directions || []).slice(0, 2)) {
      const { next } = await nextDepartures(entry.file, s.stop_code, dir.direction_id, now, 1);
      if (next.length) {
        const mins = next[0].abs - now.minutes;
        if (!best || mins < best.minutes) best = { minutes: mins, line: entry.display, toward: dir.toward, live: false, stop: s.stopName || s.stop_name, ts: Date.now(), hhmm: next[0].hhmm, plus: next[0].plus };
      }
    }
  }
  return best;
}
// Fallback σε όλο το δίκτυο Καλαμαριάς: βρίσκει την επόμενη πραγματική αναχώρηση
// οποιασδήποτε γραμμής που ΤΡΕΧΕΙ σήμερα (σημαντικό σε αργίες που λίγες γραμμές λειτουργούν).
async function nextAcrossNetwork(now: any): Promise<any> {
  const [cat, idx] = await Promise.all([loadCatalog(), loadIndex()]);
  if (!cat || !idx) return null;
  const stopByCode: Record<string, any> = {};
  for (const s of cat.stops || []) stopByCode[String(s.stop_code)] = s;
  const active = await activeServicesFor(now.dateStr);
  if (!active.length) return null;
  const p = currentPos();
  let best: any = null; let bestCatch: any = null;
  const better = (a: any, b: any) => !b || a.minutes < b.minutes || (a.minutes === b.minutes && a.dist < b.dist);
  for (const entry of idx.lines || []) {
    const tt = await loadTimetable(entry.file);
    if (!tt || !Array.isArray(tt.entries)) continue;
    const runs = tt.entries.some((en: any) => Object.keys(en.by_service || {}).some((k) => active.includes(k)));
    if (!runs) continue;
    for (const en of tt.entries) {
      const stop = stopByCode[String(en.stop_code)];
      if (!stop) continue;
      const dir = (entry.directions || []).find((d: any) => String(d.direction_id) === String(en.direction_id));
      const dist = distKm(p.lat, p.lng, stop.stop_lat, stop.stop_lon);
      const walk = walkMin(dist);
      for (const sid of Object.keys(en.by_service || {})) {
        if (!active.includes(sid)) continue;
        for (const t of en.by_service[sid]) {
          const m = String(t).match(/^(\d{1,2}):(\d{2})/);
          if (!m) continue;
          const mins = (+m[1]) * 60 + (+m[2]);
          if (mins < now.minutes) continue;
          const cand = { minutes: mins - now.minutes, line: entry.display, toward: dir ? dir.toward : '', live: false, stop: stop.stop_name, ts: Date.now(), hhmm: fmtMin(mins), plus: mins >= 1440, dist };
          if (better(cand, best)) best = cand;
          // Προτίμηση σε αναχώρηση που προλαβαίνεις με τα πόδια.
          if (cand.minutes >= walk && better(cand, bestCatch)) bestCatch = cand;
        }
      }
    }
  }
  return bestCatch || best;
}
export async function computeNextBus() {
  const now = athensNow();
  const s = selectedStop();
  let best = await nextForStop(s, now);
  // Αν η επιλεγμένη στάση δεν έχει υπηρεσία σήμερα (π.χ. αργία), ψάξε στις κοντινές.
  if (!best) {
    for (const other of (state.stops || []).slice(0, 6)) {
      if (s && String(other.stop_code) === String(s.stop_code)) continue;
      const cand = await nextForStop(other, now);
      if (cand && (!best || cand.minutes < best.minutes)) best = cand;
      if (best) break;
    }
  }
  // Αλλιώς σε όλο το δίκτυο (γραμμές που τρέχουν σήμερα).
  if (!best) best = await nextAcrossNetwork(now);
  set({ nextBus: best });
  return best;
}

/* ---------- Νέα ---------- */
export async function loadNews() {
  const r = await api('/api/news');
  const raw = (r.data && r.data.items) || [];
  const limit = Date.now() - 14 * 86400000;
  const items = raw.filter((i: any) => i && i.title && i.date && Date.parse(i.date) >= limit)
    .map((i: any) => ({ title: cleanTitle(i.title), link: i.link, date: i.date, summary: i.summary || '' }))
    .filter((i: any) => i.title.length >= 12)
    .sort((a: any, b: any) => Date.parse(b.date) - Date.parse(a.date));
  set({ news: { items, source: (r.data && r.data.source) || '', ok: r.ok, ts: r.ts } });
  return state.news;
}
function cleanTitle(t: string) { const s = String(t || '').replace(/\s+/g, ' ').trim(); const m = s.match(/\d{1,2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}/); return m && m.index! > 10 ? s.slice(0, m.index).trim() : s; }
