/**
 * Kalamaria-info Worker - v1.21
 *
 * Αλλαγές από 1.20:
 *  - POST /api/tts: Google Cloud TTS Chirp3-HD (el-GR) για τη φωνητική ενημέρωση.
 *    Secret GOOGLE_TTS_KEY· cache MP3 στο KV ανά hash(text+voice)· ημερήσιο
 *    budget 30K χαρακτήρων για προστασία του quota.
 *
 * Αλλαγές από 1.19:
 *  - handleWeather: hourly +apparent_temperature +weather_code (ανίχνευση
 *    βροχής/χιονιού στις επόμενες ώρες για το φωνητικό briefing).
 *
 * Αλλαγές από 1.18 (για το φωνητικό briefing):
 *  - fetchTraffic: +2 σημεία Περιφερειακού σε ξεχωριστά ρεύματα (Πυλαία):
 *    «Περιφερειακός προς Δυτικά» και «Περιφερειακός προς Ανατολικά».
 *  - handleWeather: +apparent_temperature στο current και ωριαία πρόγνωση
 *    6 ωρών (temperature_2m, precipitation_probability) από Open-Meteo.
 *
 * Αλλαγές από 1.17 (ΜΟΝΟ το φιλτράρισμα του board):
 *  - Αποκλεισμός viral/ψυχαγωγικού/ανθρώπινου-ενδιαφέροντος περιεχομένου.
 *  - Τα ΜΜΜ απαιτούν ΘΕΜΑ (μετρό/ΟΑΣΘ/λεωφορείο) ΚΑΙ ΕΝΕΡΓΕΙΑ ΥΠΗΡΕΣΙΑΣ
 *    (διακοπή, τροποποίηση, απεργία, καθυστέρηση, ωράριο, κλειστοί σταθμοί…).
 *    Η απλή αναφορά «μετρό» δεν αρκεί πια.
 *  - Τα οδικά απαιτούν ΕΝΕΡΓΕΙΑ ΚΥΚΛΟΦΟΡΙΑΣ ΚΑΙ δρόμο της Καλαμαριάς ή του
 *    Περιφερειακού. Ατυχήματα σε Μουδανιών/Λαγκαδά/Εγνατία εκτός περιοχής κόβονται.
 *
 * ΑΜΕΤΑΒΛΗΤΑ: telematics URL/params/CSRF/session, dedomeno, SKG, open-meteo,
 * open247, hospitals, dual-key TomTom ανά προϊόν, binding THESS_KV, ένα snapshot.
 * Secrets: OASTH_SECRET, TOMTOM_KEY, TOMTOM_KEY_B. Cron: κάθε 5 λεπτά.
 */

const PAGES_BASE = 'https://kalamaria-info.pages.dev/';

const normGr = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const G2L = { 'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X' };
function normLine(s) {
  return String(s || '').trim().split('').map(c => G2L[c] || c).join('').replace(/^0+(?=\d)/, '');
}

/* ---------- TomTom: breaker ανά προϊόν x κλειδί ---------- */

const TT_PRODUCTS = ['traffic', 'routing', 'search'];
const TT = {};
TT_PRODUCTS.forEach(p => { TT[p] = { A: { badUntil: 0, lastError: null }, B: { badUntil: 0, lastError: null }, lastServed: null }; });
let LAST_COLO = null;
let LAST_OASTH_FAILS = [];

function ttKeys(env) {
  const k = [];
  if (env.TOMTOM_KEY) k.push(['A', env.TOMTOM_KEY]);
  if (env.TOMTOM_KEY_B) k.push(['B', env.TOMTOM_KEY_B]);
  return k;
}
async function ttFetch(env, product, buildUrl) {
  const st = TT[product] || TT.routing;
  const now = Date.now();
  let lastErr = 'no key configured';
  for (const [name, key] of ttKeys(env)) {
    const s = st[name];
    if (s.badUntil > now) { lastErr = s.lastError || 'cooldown'; continue; }
    let res;
    try { res = await fetch(buildUrl(key)); }
    catch (e) { s.lastError = e.message; s.badUntil = now + 60000; lastErr = e.message; continue; }
    if (res.ok) { st.lastServed = name; s.lastError = null; s.badUntil = 0; return res; }
    let code = 'HTTP ' + res.status;
    try { const j = await res.clone().json(); if (j && j.detailedError && j.detailedError.code) code = j.detailedError.code; } catch (e) {}
    s.lastError = code;
    if (code === 'InsufficientFunds') s.badUntil = now + 6 * 3600000;
    else if (res.status === 429) s.badUntil = now + 10 * 60000;
    else if (res.status === 403 || res.status === 402) s.badUntil = now + 60 * 60000;
    else s.badUntil = now + 60000;
    lastErr = code;
  }
  throw new Error(product + ' unavailable: ' + lastErr);
}

/* ---------- Worker ---------- */

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(updateCache(env, event.scheduledTime).catch((e) => console.error('cron', e))); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    LAST_COLO = (request.cf && request.cf.colo) || LAST_COLO;
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    try {
      if (url.pathname === '/api/weather') return await memo('weather', () => handleWeather());
      if (url.pathname === '/api/alerts') return await fromKV('alerts', env, 180, ctx);
      if (url.pathname === '/api/critical') return await fromKV('alerts', env, 180, ctx);
      if (url.pathname === '/api/traffic') return await fromKV('traffic', env, 300, ctx);
      if (url.pathname === '/api/news') return await fromKV('news', env, 300, ctx);
      if (url.pathname === '/api/traffic/incidents') return await fromKV('incidents', env, 300, ctx);
      if (url.pathname === '/api/traffic/board') return await memo('board', () => handleBoard());
      if (url.pathname === '/api/airport') return await fromKV('airport', env, 300, ctx);
      if (url.pathname === '/api/status') return await handleStatus(env);
      if (url.pathname === '/api/refresh') return json(await updateCache(env), 0);
      if (url.pathname === '/api/routes') {
        const u = snap(url, ['lat', 'lng'], 3);
        return await memo('routes:' + u.search, () => handleRoutes(u, env));
      }
      if (url.pathname === '/api/route-single') {
        const u = snap(url, ['startLat', 'startLng'], 3);
        u.searchParams.set('endLat', url.searchParams.get('endLat') || '');
        u.searchParams.set('endLng', url.searchParams.get('endLng') || '');
        return await memo('route1:' + u.search, () => handleSingleRoute(u, env));
      }
      if (url.pathname === '/api/geocode') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 2) return json({ success: false, message: 'Missing query' }, 0, 400);
        const bias = (url.searchParams.get('lat') || '') + ',' + (url.searchParams.get('lon') || '') + ':' + (url.searchParams.get('radius') || '');
        return await memo('geo:' + q.toLowerCase() + ':' + bias, () => handleGeocode(url, env));
      }
      if (url.pathname === '/api/oasth/live') {
        const u = snap(url, ['lat', 'lng'], 3);
        return await memo('oasth:' + u.search, () => handleOasthLive(u, env));
      }
      if (url.pathname === '/api/oasth/stop') {
        const code = (url.searchParams.get('code') || '').trim();
        return await memo('oasthstop:' + code, () => handleOasthStop(url, env));
      }
      if (url.pathname === '/api/oasth/nearby') {
        const u = snap(url, ['lat', 'lng'], 3);
        return await memo('nearby:' + u.search, () => handleNearby(u));
      }
      if (url.pathname === '/api/oasth/stops') return await memo('stops', () => handleStops());
      if (url.pathname === '/api/oasth/lines') return await memo('lines', () => handleLines());
      if (url.pathname === '/api/health') return await memo('health', () => handleHealth());
      if (url.pathname === '/api/hospitals') return await memo('hospitals', () => handleHospitals());
      if (url.pathname === '/api/tts') {
        if (request.method !== 'POST') return json({ error: 'POST only' }, 0, 405);
        return await handleTts(request, env);
      }
      return json({ error: 'Not found' }, 0, 404);
    } catch (err) {
      return json({ error: err.message }, 0, 500);
    }
  }
};

function json(data, maxAge = 60, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge > 0 ? 'public, max-age=' + maxAge : 'no-store',
      'Access-Control-Allow-Origin': '*'
    }
  });
}

const MEMO = new Map();
async function memo(key, producer) {
  const now = Date.now();
  const hit = MEMO.get(key);
  if (hit && hit.exp > now) return new Response(hit.body, { status: hit.status, headers: hit.headers });
  const res = await producer();
  const body = await res.text();
  const headers = Object.fromEntries(res.headers);
  const m = /max-age=(\d+)/.exec(headers['cache-control'] || '');
  const ttl = m ? parseInt(m[1], 10) : 0;
  if (res.status === 200 && ttl > 0) {
    if (MEMO.size > 300) MEMO.clear();
    MEMO.set(key, { body, status: res.status, headers, exp: now + ttl * 1000 });
  }
  return new Response(body, { status: res.status, headers });
}
function snap(url, keys, decimals) {
  const f = Math.pow(10, decimals);
  const clean = new URL(url.origin + url.pathname);
  for (const k of keys) {
    const raw = url.searchParams.get(k);
    if (raw === null) continue;
    const v = parseFloat(raw);
    clean.searchParams.set(k, isNaN(v) ? raw : String(Math.round(v * f) / f));
  }
  return clean;
}
let LAST_REFRESH_AT = 0;
const KV_EVERY_MIN = { traffic: 15, incidents: 10, airport: 10, alerts: 30, news: 30 };
async function fromKV(key, env, maxAge, ctx) {
  let snapObj = null;
  try { snapObj = await env.THESS_KV.get('snapshot', { type: 'json', cacheTtl: 60 }); } catch (e) {}
  const d = snapObj && snapObj[key];
  if (d) {
    // Self-healing: αν το cron αργήσει/σταματήσει, τα αιτήματα χρηστών ανανεώνουν
    // το snapshot στο παρασκήνιο (θρόισμα 60s, ανά πηγή ρυθμός 10-30 λεπτά).
    const ageSec = (Date.now() - Date.parse(d.fetchedAt || 0)) / 1000;
    const checkedAge = (Date.now() - Date.parse((snapObj && snapObj._checkedAt) || 0)) / 1000;
    const everySec = (KV_EVERY_MIN[key] || 15) * 60;
    if (ctx && ageSec > everySec && checkedAge > 60 && Date.now() - LAST_REFRESH_AT > 60000) {
      LAST_REFRESH_AT = Date.now();
      ctx.waitUntil(updateCache(env).catch((e) => console.error('swr-refresh', e)));
    }
    return json(Object.assign({}, d, { _fromKV: true, checkedAt: (snapObj && snapObj._checkedAt) || null }), maxAge);
  }
  return json({ status: 'error', error: 'Τα δεδομένα ενημερώνονται. Δοκίμασε σε λίγο.' }, 30);
}
function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function meters(a, b, c, d) { return distKm(a, b, c, d) * 1000; }

/* ---------- Cron snapshot ---------- */

const SOURCES = {
  traffic: { every: 15, fetcher: fetchTraffic },
  incidents: { every: 10, fetcher: fetchIncidents },
  airport: { every: 10, fetcher: fetchAirport },
  alerts: { every: 30, fetcher: fetchAlerts },
  news: { every: 30, fetcher: fetchNews }
};
function sameData(a, b) {
  const strip = (o) => JSON.stringify(o, (k, v) =>
    (k === 'updatedAt' || k === 'fetchedAt' || k === 'dataChangedAt' || k === 'generated') ? undefined : v);
  return strip(a) === strip(b);
}
async function updateCache(env, scheduledTime = Date.now()) {
  let snapObj;
  try { snapObj = (await env.THESS_KV.get('snapshot', { type: 'json' })) || {}; }
  catch (e) {
    try { snapObj = (await env.THESS_KV.get('snapshot', { type: 'json' })) || {}; }
    catch (e2) { console.error('cron KV get', e2); return { due: [], putOk: false, putError: 'KV get: ' + String((e2 && e2.message) || e2) }; }
  }
  const meta = snapObj._meta || (snapObj._meta = {});
  if (snapObj.earthquakes) delete snapObj.earthquakes;
  if (meta.earthquakes) delete meta.earthquakes;

  // Age-based: πιάνει και χαμένα cron ticks (catch-up) χωρίς εξάρτηση από το λεπτό της ώρας.
  const due = Object.entries(SOURCES).filter(([key, s]) => {
    const prev = snapObj[key];
    if (!prev) return true;
    const ageMin = prev.fetchedAt ? (scheduledTime - Date.parse(prev.fetchedAt)) / 60000 : Infinity;
    if (meta[key] && meta[key].lastError) return ageMin >= Math.min(s.every, 5);
    return ageMin >= s.every;
  });
  const results = await Promise.allSettled(due.map(([, s]) => s.fetcher(env)));
  const nowIso = new Date().toISOString();

  results.forEach((r, i) => {
    const key = due[i][0];
    const m = meta[key] || (meta[key] = {});
    if (r.status === 'rejected') {
      const msg = String((r.reason && r.reason.message) || r.reason);
      m.lastError = msg; m.lastErrorAt = nowIso;
      return;
    }
    const prev = snapObj[key];
    const changed = !sameData(prev, r.value);
    m.lastError = null; m.lastErrorAt = null; m.lastSuccessAt = nowIso;
    snapObj[key] = Object.assign({}, r.value, {
      fetchedAt: nowIso,
      updatedAt: nowIso,
      dataChangedAt: changed ? nowIso : ((prev && prev.dataChangedAt) || nowIso)
    });
  });

  meta._tomtom = JSON.parse(JSON.stringify(TT));
  meta._colo = LAST_COLO;
  meta._oasthFails = LAST_OASTH_FAILS.slice(-8);
  snapObj._checkedAt = nowIso;
  let putOk = true, putError = null;
  try { await env.THESS_KV.put('snapshot', JSON.stringify(snapObj)); } catch (e) { putOk = false; putError = String((e && e.message) || e); }
  return { due: due.map(([k]) => k), putOk, putError, checkedAt: nowIso,
           errors: Object.fromEntries(Object.entries(meta).filter(([k, v]) => v && v.lastError).map(([k, v]) => [k, v.lastError])) };
}

async function fetchTraffic(env) {
  const points = [
    { name: 'Οδός Πασσαλίδη', lat: 40.580109, lon: 22.949541 },
    { name: 'Λεωφ. Εθν. Αντιστάσεως', lat: 40.5876, lon: 22.9615 },
    { name: 'Ανδριανουπόλεως', lat: 40.58947, lon: 22.954498 },
    { name: 'Βασ. Όλγας', lat: 40.59292, lon: 22.95574 },
    { name: 'Λεωφ. Γεωργικής Σχολής', lat: 40.568154, lon: 22.98576 },
    // Ξεχωριστά ρεύματα Περιφερειακού στο ύψος Πυλαίας (OSM ways 59194301 / 14438452).
    // Δυτικά = προς το βόρειο/δυτικό τόξο· Ανατολικά = προς κόμβο Μουδανιών.
    { name: 'Περιφερειακός προς Δυτικά', lat: 40.59359, lon: 22.99357 },
    { name: 'Περιφερειακός προς Ανατολικά', lat: 40.59312, lon: 22.99280 }
  ];
  const out = await Promise.all(points.map(async (p) => {
    try {
      const res = await ttFetch(env, 'traffic', (key) =>
        'https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=' + p.lat + ',' + p.lon + '&unit=KMPH&key=' + key);
      const f = (await res.json()).flowSegmentData;
      const cur = f.currentSpeed || 0, ff = f.freeFlowSpeed || 50;
      const ratio = ff > 0 ? cur / ff : 1;
      let level = 'low', color = 'green';
      if (ratio < 0.5) { level = 'high'; color = 'red'; }
      else if (ratio < 0.8) { level = 'medium'; color = 'orange'; }
      return { name: p.name, currentSpeed: cur, freeFlowSpeed: ff, ratio, level, color };
    } catch (e) { return null; }
  }));
  const valid = out.filter(Boolean);
  if (!valid.length) throw new Error('No TomTom traffic data');
  const hc = valid.filter(r => r.level === 'high').length;
  const mc = valid.filter(r => r.level === 'medium').length;
  const overallLevel = hc >= 2 ? 'high' : (hc === 1 || mc >= 2 ? 'medium' : 'low');
  return { status: 'live', source: 'TomTom Traffic Flow', summary: { overallLevel, details: valid } };
}

function rssItems(xml, limit) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(xml)) !== null && out.length < limit) {
    const tag = (t) => {
      const x = m[1].match(new RegExp('<' + t + '[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></' + t + '>|<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>', 'i'));
      return x ? (x[1] || x[2] || '').trim() : '';
    };
    const title = tag('title'), link = tag('link'), pub = tag('pubDate');
    if (title && link) out.push({ title, link, pub, desc: tag('description') });
  }
  return out;
}

/* ---------- Φιλτράρισμα τοπικής συνάφειας ---------- */

const LOCAL = ['θεσσαλονικ', 'καλαμαρι', 'οασθ', 'μετρο', 'περιφερειακ', 'νεα ελβετια', 'μικρα',
  'κρηνη', 'πυλαια', 'τουμπα', 'χαριλαου', 'ευοσμο', 'σταυρουπολ', 'αμπελοκηπ', 'σιντριβαν',
  'αγια σοφια', 'βενιζελου', 'εγνατια', 'τσιμισκη', 'αεροδρομιο μακεδονια', 'κτελ μακεδονιας'];

const LOCAL_STREETS = ['πασσαλιδη', 'αντιστασεω', 'ανδριανουπολεω', 'ολγας', 'γεωργικης σχολης',
  'ποντου', 'πλαστηρα', 'κερασουντο', 'χηλη', 'χιλη', 'μητροπολεω', 'αιγαιου', 'κομνηνων',
  'βοτση', 'φοινικα', 'μικρα', 'νεα κρηνη', 'κρηνη', 'περιφερειακ', 'πλατανου', 'αργοναυτων',
  'ναυτικου ομιλου', 'παρκου', 'θεμιστοκλη', 'σκρα', 'διωροφα', 'αρετσου', 'καλαμαρια'];

const BOARD_BLOCK = ['ναοσ', 'ναου', 'ναων', 'εκκλησια', 'κωνσταντινουπολ', 'τραμπ', 'αποφυλακι',
  'κρατουμεν', 'κουβα', 'βραβει', 'συναυλια', 'υπερπανσελην', 'εκθεση', 'βιβλι', 'τροφιμ',
  'γιορτιν', 'ποδοσφαιρ', 'μπασκετ', 'ολυμπιακ', 'παοκ', 'αεκ', 'αρης', 'σεισμ',
  'hellenic', 'τραινοσε', 'αθηνα', 'λαρισα', 'intercity', 'κατερινη', 'προαστιακ',
  'viral', 'βιντεο', 'video', 'tiktok', 'instagram', 'youtube', 'ρεφρεν', 'τραγουδ', 'μουσικ',
  'χορο', 'χορε', 'απιθαν', 'απιστευτ', 'σοκ', 'δειτε', 'φωτογραφ', 'meme', 'χαμοσ', 'γελιο',
  'αποθεω', 'ξεσηκω', 'la bamba', 'τηλεοπτικ', 'ρεαλιτι', 'ινφλουενσερ', 'γκινες', 'ρεκορ',
  'αστειο', 'πλακα', 'τρολαρ', 'μαγκικο', 'εντυπωσια', 'συγκινη', 'χειροκροτ', 'εξηντατετραχρον',
  'μουδανιων', 'λαγκαδα', 'χαλκιδικη', 'καβαλα', 'δραμα', 'σερρε', 'βεροια', 'ναουσα', 'γιαννιτσα'];

const TRANSIT_SUBJECT = ['μετρο', 'οασθ', 'λεωφορειο', 'λεωφορεια', 'τρολει', 'τραμ', 'συρμο'];
const TRANSIT_ACTION = ['διακοπ', 'τροποποιη', 'απεργια', 'καθυστερη', 'κλειστ', 'κλειν', 'αναστολη',
  'λειτουργια', 'ωραριο', 'δρομολογι', 'εκτροπη', 'μετεπιβιβ', 'εισιτηρι', 'συχνοτητα',
  'επεκταση', 'σταθμοι', 'σταθμος', 'σταθμων', 'κινητοποιησ', 'στάση εργασιας'];

const ROAD_ACTION = ['κλειν', 'κλειστ', 'αποκλει', 'εκτροπη', 'διακοπη', 'κυκλοφορια', 'ουρα', 'ουρες',
  'καθυστερη', 'τροχαιο', 'ατυχημα', 'συγκρουση', 'παρασυρση', 'κατολισθ', 'πλημμυρ', 'παγετο',
  'χιον', 'εργοταξι', 'λακκουβ', 'πορεια', 'διαδηλω', 'θανατηφορο', 'τραυματια'];

function boardMatch(title, desc) {
  const hay = normGr(title + ' ' + desc);
  if (BOARD_BLOCK.some(b => hay.includes(b))) return null;
  const transit = TRANSIT_SUBJECT.some(s => hay.includes(s)) && TRANSIT_ACTION.some(a => hay.includes(a));
  if (transit && LOCAL.some(l => hay.includes(l))) return 'transit';
  const road = ROAD_ACTION.some(a => hay.includes(a));
  if (road && LOCAL_STREETS.some(s => hay.includes(s))) return 'road';
  return null;
}

async function fetchIncidents(env) {
  const res = await fetch('https://rthess.gr/feed/', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const xml = await res.text();
  const now = Date.now();
  const kw = ['τροχαιο', 'ατυχημα', 'συγκρουση', 'παρασυρση', 'εκτροπη'];
  const items = [];
  for (const it of rssItems(xml, 60)) {
    const d = new Date(it.pub);
    const age = now - d.getTime();
    if (!(age >= 0 && age < 2 * 3600000)) continue;
    const hay = normGr(it.title + ' ' + it.desc);
    if (!kw.some(k => hay.includes(k))) continue;
    if (!LOCAL_STREETS.some(s => hay.includes(s))) continue;
    items.push({ title: it.title, url: it.link, published_at: d.toISOString() });
  }
  return { status: items.length ? 'live' : 'empty', source: 'rthess.gr', incidents: items.slice(0, 2) };
}

const CRIT_ALWAYS = ['112', 'πολιτικη προστασια', 'εκκενωση', 'απαγορευση κυκλοφοριας',
  'κοκκινος συναγερμος', 'εκτακτο δελτιο', 'καταρρευση', 'αποκλεισμος περιοχης'];
const CRIT_WEATHER = ['κακοκαιρια', 'καυσωνας', 'πυρκαγια', 'πλημμυρ', 'χαλαζι', 'θυελλα', 'χιονοπτωσ'];
const CRIT_SEVERE = ['απαγορευση', 'κλειστ', 'διακοπη', 'κινδυν', 'εκτακτ', 'κοκκιν', 'πορτοκαλ', 'εκκενωση'];
const CRIT_NATION = ['ολη τη χωρα', 'ολοκληρη τη χωρα', 'πανελλαδικ', 'γενικη απαγορευση'];
async function fetchAlerts(env) {
  const res = await fetch('https://rthess.gr/feed/', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error('alerts: HTTP ' + res.status);
  const xml = await res.text();
  const now = Date.now();
  const out = [];
  for (const it of rssItems(xml, 60)) {
    const hay = normGr(it.title + ' ' + it.desc);
    if (BOARD_BLOCK.some(b => hay.includes(b))) continue;
    const always = CRIT_ALWAYS.some(k => hay.includes(k));
    const weather = CRIT_WEATHER.some(k => hay.includes(k)) && CRIT_SEVERE.some(k => hay.includes(k));
    if (!always && !weather) continue;
    if (!LOCAL.some(l => hay.includes(l)) && !CRIT_NATION.some(k => hay.includes(k))) continue;
    const d = new Date(it.pub);
    const age = now - d.getTime();
    const maxAge = always ? 24 * 3600000 : 12 * 3600000;
    if (!(age >= 0 && age < maxAge)) continue;
    out.push({ title: it.title, url: it.link, published_at: d.toISOString(),
               source: 'rthess.gr', level: always ? 'critical' : 'warning' });
  }
  const seen = new Set(); const uniq = [];
  for (const a of out) {
    const k = normGr(a.title).slice(0, 80);
    if (seen.has(k)) continue;
    seen.add(k); uniq.push(a);
  }
  uniq.sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0));
  return { status: uniq.length ? 'live' : 'empty', source: 'rthess.gr', alerts: uniq.slice(0, 3) };
}

const NEWS_KEEP = ['δημο', 'δημοτικ', 'αντιδημαρχ', 'καλαμαρι', 'φαρμακει', 'εφημερευ', 'νοσοκομει',
  'κεντρο υγειας', 'μετρο', 'οασθ', 'λεωφορει', 'σταθμ', 'κυκλοφορια', 'διακοπη', 'νερο', 'ρευμα',
  'δευα', 'δεη', 'σχολει', 'δημοτολογι', 'ληξιαρχ', 'ταπ', 'κτηματολογι', 'αιτηση', 'προγραμμα',
  'δωρεαν', 'κοινωνικ', 'προσφυγ', 'ανακοινωση', 'κλειστ', 'απαγορευση', 'εκτακτ', '112',
  'πολιτικη προστασια', 'καιροσ', 'κακοκαιρια', 'καυσωνας', 'εμβολια', 'αιμοδοσι', 'βοτση',
  'συμβουλιο', 'εκλογ', 'υπηρεσι', 'ωραριο', 'λειτουργια'];
const NEWS_DROP = ['παοκ', 'αρης', 'αεκ', 'ολυμπιακ', 'eurocup', 'euroleague', 'basket', 'ποδοσφαιρ',
  'μπασκετ', 'συναυλια', 'θεατρ', 'παρασταση', 'φεστιβαλ', 'σινεμα', 'ταινι', 'μουσικ', 'ρεμετζο',
  'block 33', 'μεγαρο μουσικης', 'ηθοποι', 'τραγουδιστ', 'λοπεζ', '123movies', 'party', 'dj',
  'κλουμπ', 'club', 'show', 'εκθεση ζωγραφ', 'βιβλιοπαρουσια', 'viral', 'βιντεο', 'tiktok',
  'instagram', 'youtube', 'ρεφρεν', 'γκινες', 'ρεκορ'];
function newsTopicOk(title) {
  const t = normGr(title);
  if (NEWS_DROP.some(d => t.includes(d))) return false;
  return NEWS_KEEP.some(k => t.includes(k));
}
function decodeBasic(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&hellip;/gi, '\u2026')
    .replace(/&mdash;/gi, '\u2014')
    .replace(/&ndash;/gi, '\u2013')
    .replace(/&laquo;/gi, '\u00ab')
    .replace(/&raquo;/gi, '\u00bb');
}
function athensOffsetHours(y, mo, d) {
  try {
    const probe = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
    const s = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Athens', timeZoneName: 'shortOffset' }).format(probe);
    const g = /GMT([+-]\d{1,2})/.exec(s);
    if (g) return parseInt(g[1], 10);
  } catch (e) {}
  return 2;
}
function parseLocalDate(dd, mm, yyyy, hh, mi) {
  const off = athensOffsetHours(+yyyy, +mm, +dd);
  const sign = off >= 0 ? '+' : '-';
  const abs = String(Math.abs(off)).padStart(2, '0');
  const iso = yyyy + '-' + mm + '-' + dd + 'T' + (hh || '00') + ':' + (mi || '00') + ':00' + sign + abs + ':00';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}
function parseEkalamaria(html) {
  const out = [];
  const re = /<a[^>]+href="([^"]*\/Article\/id\/\d+[^"]*)"[^>]*>([\s\S]{0,900}?)<\/a>/gi;
  const stampRe = /(\d{1,2}):(\d{2})\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/;
  let m;
  const now = Date.now();
  while ((m = re.exec(html)) !== null && out.length < 40) {
    const raw = m[1];
    const href = raw.startsWith('http') ? raw : 'https://ekalamaria.gr' + (raw.startsWith('/') ? '' : '/') + raw;
    const text = decodeBasic(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const st = text.match(stampRe);
    if (!st) continue;
    const title = text.slice(0, st.index).trim();
    if (title.length < 12 || title.length > 170) continue;
    const d = parseLocalDate(st[3].padStart(2, '0'), st[4].padStart(2, '0'), st[5],
                             st[1].padStart(2, '0'), st[2]);
    if (!d) continue;
    const age = now - d.getTime();
    if (age < -86400000 || age > 7 * 86400000) continue;
    if (!newsTopicOk(title)) continue;
    let summary = text.slice(st.index + st[0].length).trim();
    if (summary.length < 25) summary = '';
    if (summary.length > 180) summary = summary.slice(0, 179).trim() + '\u2026';
    out.push({ title, link: href, date: d.toISOString(), summary });
  }
  const seen = new Set(); const uniq = [];
  for (const it of out) {
    const k = normGr(it.title).slice(0, 70);
    if (seen.has(k)) continue;
    seen.add(k); uniq.push(it);
  }
  uniq.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return uniq.slice(0, 12);
}
async function fetchNews(env) {
  const errors = [];
  const feeds = ['https://kalamaria.gr/feed/', 'https://www.kalamaria.gr/feed/'];
  for (const u of feeds) {
    try {
      const res = await fetch(u, { headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/rss+xml,application/xml,text/xml,*/*',
        'Accept-Language': 'el-GR,el;q=0.9'
      }, signal: AbortSignal.timeout(9000) });
      if (!res.ok) { errors.push(u + ' HTTP ' + res.status); continue; }
      const xml = await res.text();
      const now = Date.now();
      const items = [];
      for (const it of rssItems(xml, 30)) {
        if (!it.pub) continue;
        const d = new Date(it.pub);
        if (isNaN(d)) continue;
        const age = now - d.getTime();
        if (age < -86400000 || age > 7 * 86400000) continue;
        items.push({ title: decodeBasic(it.title), link: it.link, date: d.toISOString(), summary: '' });
      }
      if (items.length) {
        items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
        return { status: 'live', source: 'kalamaria.gr', items: items.slice(0, 12) };
      }
      errors.push(u + ' no recent dated items');
    } catch (e) { errors.push(u + ' ' + e.message); }
  }
  try {
    const res = await fetch('https://ekalamaria.gr/', { headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,*/*', 'Accept-Language': 'el-GR,el;q=0.9'
    }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const items = parseEkalamaria(html);
    if (items.length) return { status: 'live', source: 'ekalamaria.gr', items };
    errors.push('ekalamaria.gr no dated local items');
  } catch (e) { errors.push('ekalamaria.gr ' + e.message); }
  throw new Error('News: ' + errors.join(' | '));
}

async function fetchAirport(env) {
  const h = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Referer': 'https://www.skg-airport.gr/el/flight-list'
  };
  const a = await fetch('https://www.skg-airport.gr/el/_jcr_content.arrivals.json', { headers: h });
  const d = await fetch('https://www.skg-airport.gr/el/_jcr_content.departures.json', { headers: h });
  if (!a.ok || !d.ok) throw new Error('SKG HTTP ' + a.status + '/' + d.status);
  const aj = await a.json(), dj = await d.json();
  const clean = (j) => (j && Array.isArray(j.data)) ? j.data.slice(0, 12) : [];
  const arrivals = clean(aj), departures = clean(dj);
  return { status: (arrivals.length || departures.length) ? 'live' : 'empty',
           source: 'skg-airport.gr', success: true, arrivals, departures };
}

async function handleBoard() {
  try {
    const res = await fetch('https://rthess.gr/feed/', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const xml = await res.text();
    const now = Date.now();
    const road = [], transit = [];
    for (const it of rssItems(xml, 60)) {
      const d = new Date(it.pub);
      const age = now - d.getTime();
      if (!(age >= 0)) continue;
      const kind = boardMatch(it.title, it.desc);
      if (!kind) continue;
      const item = { title: it.title, url: it.link, published_at: d.toISOString(), source: 'rthess.gr' };
      if (kind === 'transit' && age < 86400000) transit.push(item);
      else if (kind === 'road' && age < 21600000) road.push(item);
    }
    road.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    transit.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const r = road.slice(0, 6), t = transit.slice(0, 6);
    return json({ status: (r.length || t.length) ? 'live' : 'empty', success: true,
                  source: 'rthess.gr (Καλαμαριά)', road: r, transit: t,
                  fetchedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, 300);
  } catch (e) {
    return json({ status: 'error', success: false, road: [], transit: [], error: e.message }, 30);
  }
}

/* ---------- On-demand ---------- */

async function handleWeather() {
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=40.5816&longitude=22.9517&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,apparent_temperature&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code&forecast_hours=6&timezone=Europe%2FAthens');
    const j = await r.json();
    return json(Object.assign({ status: 'live', source: 'open-meteo.com' }, j), 300);
  } catch (e) { return json({ status: 'error', error: e.message }, 30); }
}

/* ---------- TTS: Google Chirp3-HD ελληνικά, cache στο KV, ημερήσιο budget ---------- */
const TTS_VOICES = {
  despina: 'el-GR-Chirp3-HD-Despina',
  kore: 'el-GR-Chirp3-HD-Kore',
  charon: 'el-GR-Chirp3-HD-Charon',
  puck: 'el-GR-Chirp3-HD-Puck'
};
const TTS_DAILY_CHARS = 30000;

function mp3Response(b64, cached) {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  return new Response(bin, {
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
      'X-TTS-Cache': cached ? 'hit' : 'miss'
    }
  });
}

async function handleTts(request, env) {
  if (!env.GOOGLE_TTS_KEY) return json({ status: 'error', error: 'TTS not configured' }, 0, 503);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'Invalid JSON' }, 0, 400); }
  const text = String((body && body.text) || '').trim();
  if (!text || text.length > 1200) return json({ error: 'Text missing or too long' }, 0, 400);
  const voice = TTS_VOICES[body && body.voice] || TTS_VOICES.despina;

  const cacheKey = 'tts:' + (await sha256(voice + '|' + text));
  try {
    const hit = await env.THESS_KV.get(cacheKey);
    if (hit) return mp3Response(hit, true);
  } catch (e) {}

  const usageKey = 'tts_usage:' + new Date().toISOString().slice(0, 10);
  let used = 0;
  try { used = parseInt(await env.THESS_KV.get(usageKey), 10) || 0; } catch (e) {}
  if (used + text.length > TTS_DAILY_CHARS) return json({ error: 'Daily TTS budget reached' }, 0, 429);

  const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize?key=' + env.GOOGLE_TTS_KEY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: 'el-GR', name: voice },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 }
    })
  });
  if (!r.ok) {
    let msg = 'HTTP ' + r.status;
    try { const j = await r.json(); msg = (j.error && j.error.message) || msg; } catch (e) {}
    return json({ status: 'error', error: msg }, 0, 502);
  }
  const j = await r.json();
  if (!j.audioContent) return json({ status: 'error', error: 'No audio returned' }, 0, 502);
  try {
    await env.THESS_KV.put(cacheKey, j.audioContent, { expirationTtl: 3600 });
    await env.THESS_KV.put(usageKey, String(used + text.length), { expirationTtl: 172800 });
  } catch (e) {}
  return mp3Response(j.audioContent, false);
}
async function handleRoutes(url, env) {
  const la = parseFloat(url.searchParams.get('lat')) || 40.5816;
  const lo = parseFloat(url.searchParams.get('lng')) || 22.9517;
  const dests = [{ name: 'Αριστοτέλους', lat: 40.6320, lon: 22.9408 },
                 { name: 'Αεροδρόμιο', lat: 40.5197, lon: 22.9709 }];
  const out = await Promise.all(dests.map(async (d) => {
    try {
      const res = await ttFetch(env, 'routing', (key) =>
        'https://api.tomtom.com/routing/1/calculateRoute/' + la + ',' + lo + ':' + d.lat + ',' + d.lon + '/json?key=' + key + '&traffic=true');
      const s = (await res.json()).routes[0].summary;
      const cur = s.travelTimeInSeconds || 0;
      const dly = s.trafficDelayInSeconds || 0;
      const free = s.noTrafficTravelTimeInSeconds || Math.max(1, cur - dly);
      return { name: d.name, time_min: Math.round(cur / 60), free_min: Math.round(free / 60),
               delay_pct: free > 0 ? Math.round((cur - free) / free * 100) : 0, delay_sec: dly,
               distance_km: (s.lengthInMeters / 1000).toFixed(1) };
    } catch (e) { return { name: d.name, error: true }; }
  }));
  const ok = out.some(r => !r.error);
  return json({ status: ok ? 'live' : 'error', success: ok, source: 'TomTom Routing', routes: out }, 900);
}
async function handleSingleRoute(url, env) {
  const a = url.searchParams.get('startLat'), b = url.searchParams.get('startLng');
  const c = url.searchParams.get('endLat'), d = url.searchParams.get('endLng');
  try {
    const res = await ttFetch(env, 'routing', (key) =>
      'https://api.tomtom.com/routing/1/calculateRoute/' + a + ',' + b + ':' + c + ',' + d + '/json?key=' + key + '&traffic=true');
    const s = (await res.json()).routes[0].summary;
    const cur = s.travelTimeInSeconds || 0;
    const dly = s.trafficDelayInSeconds || 0;
      const free = s.noTrafficTravelTimeInSeconds || Math.max(1, cur - dly);
    return json({ status: 'live', success: true, time_min: Math.round(cur / 60), free_min: Math.round(free / 60),
                  delay_pct: free > 0 ? Math.round((cur - free) / free * 100) : 0, delay_sec: dly,
                  distance_km: (s.lengthInMeters / 1000).toFixed(1) }, 600);
  } catch (e) { return json({ status: 'error', success: false, message: 'Σφάλμα.' }, 60); }
}
async function handleGeocode(url, env) {
  const q = url.searchParams.get('q');
  const lat = parseFloat(url.searchParams.get('lat')) || 40.58;
  const lon = parseFloat(url.searchParams.get('lon')) || 22.95;
  const radius = parseInt(url.searchParams.get('radius'), 10) || 20000;
  try {
    const res = await ttFetch(env, 'search', (key) =>
      'https://api.tomtom.com/search/2/geocode/' + encodeURIComponent(q) + '.json?key=' + key +
      '&countrySet=GR&lat=' + lat + '&lon=' + lon + '&radius=' + radius + '&limit=5');
    const d = await res.json();
    if (d.results && d.results.length) {
      const p = d.results[0].position;
      return json({ status: 'live', success: true, lat: p.lat, lon: p.lon,
                    address: d.results[0].address.freeformAddress,
                    distance_km: Number(distKm(lat, lon, p.lat, p.lon).toFixed(1)) }, 3600);
    }
    return json({ status: 'empty', success: false, message: 'Δεν βρέθηκε.' }, 30);
  } catch (e) { return json({ status: 'error', success: false, message: 'Σφάλμα Geocoding.' }, 60); }
}

async function handleStatus(env) {
  let s = null;
  try { s = await env.THESS_KV.get('snapshot', { type: 'json', cacheTtl: 60 }); } catch (e) {}
  const meta = (s && s._meta) || {};
  let fresh = null;
  try { const r = await fetch(PAGES_BASE + 'data/freshness.json', { cf: { cacheTtl: 300 } }); if (r.ok) fresh = await r.json(); } catch (e) {}
  const out = {
    worker: '1.28', checkedAt: (s && s._checkedAt) || null, cronExpected: 'κάθε 5 λεπτά',
    colo: LAST_COLO || meta._colo || null,
    sources: {},
    tomtom: { keysPresent: ttKeys(env).map(k => k[0]), products: meta._tomtom || TT },
    oasth: { sessionAgeSec: OASTH_SESSION.id ? Math.round((Date.now() - OASTH_SESSION.born) / 1000) : null,
             backoffSec: Math.max(0, Math.round((OASTH_BACKOFF_UNTIL - Date.now()) / 1000)),
             lastFails: (meta._oasthFails || LAST_OASTH_FAILS).slice(-8) },
    staticData: fresh
  };
  for (const k of Object.keys(SOURCES)) {
    const d = s && s[k], m = meta[k] || {};
    out.sources[k] = {
      status: (d && d.status) || (m.lastError ? 'error' : 'unknown'),
      fetchedAt: (d && d.fetchedAt) || null,
      dataChangedAt: (d && d.dataChangedAt) || null,
      ageMin: (d && d.fetchedAt) ? Math.round((Date.now() - Date.parse(d.fetchedAt)) / 60000) : null,
      lastSuccessAt: m.lastSuccessAt || null,
      lastError: m.lastError || null, lastErrorAt: m.lastErrorAt || null,
      source: (d && d.source) || null
    };
  }
  return json(out, 30);
}

/* ---------- OASTH live ---------- */

function greeceDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date()).replace(/-/g, '');
}
async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
let OASTH_SESSION = { id: null, exp: 0, born: 0 };
let OASTH_BACKOFF_UNTIL = 0;
const OASTH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Referer': 'https://telematics.oasth.gr/',
  'Origin': 'https://telematics.oasth.gr'
};
async function getSession(force) {
  const now = Date.now();
  if (!force && OASTH_SESSION.id && OASTH_SESSION.exp > now) return OASTH_SESSION.id;
  const res = await fetch('https://telematics.oasth.gr/api/?act=webGetLangs', { headers: OASTH_HEADERS });
  const m = (res.headers.get('set-cookie') || '').match(/PHPSESSID=([^;]+)/);
  if (!m) throw new Error('No session cookie');
  OASTH_SESSION = { id: m[1], exp: now + 8 * 60000, born: now };
  return m[1];
}
async function arrivalsFor(stopId, env) {
  let note = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let sid, csrf;
    try { sid = await getSession(attempt > 0); csrf = await sha256(env.OASTH_SECRET + greeceDate()); }
    catch (e) { note = 'session: ' + e.message; continue; }
    let res;
    try {
      res = await fetch('https://telematics.oasth.gr/api/?act=getStopArrivals&p1=' + stopId,
        { headers: Object.assign({}, OASTH_HEADERS, { 'X-CSRF-TOKEN': csrf, 'Cookie': 'PHPSESSID=' + sid }) });
    } catch (e) { note = 'fetch: ' + e.message; OASTH_SESSION.exp = 0; continue; }
    if (!res.ok) {
      note = 'HTTP ' + res.status; OASTH_SESSION.exp = 0;
      if (res.status === 429 || res.status >= 500) OASTH_BACKOFF_UNTIL = Date.now() + 20000;
      continue;
    }
    let j;
    try { j = await res.json(); } catch (e) { note = 'bad JSON'; OASTH_SESSION.exp = 0; continue; }
    if (Array.isArray(j)) {
      const seen = new Set(); const arr = [];
      for (const a of j) {
        const line = normLine(a.route_code || a.RouteCode || '');
        const veh = String(a.veh_code || a.vehicleCode || '');
        const minutes = parseInt(a.btime2 != null ? a.btime2 : (a.btime || 0), 10);
        if (!(minutes >= 0) || !line) continue;
        const k = line + '|' + veh + '|' + minutes;
        if (seen.has(k)) continue;
        seen.add(k);
        arr.push({ line, minutes, veh_code: veh || null });
      }
      arr.sort((x, y) => x.minutes - y.minutes);
      return { status: arr.length ? 'live' : 'empty', arrivals: arr.slice(0, 8), note: '' };
    }
    note = 'non-array response'; OASTH_SESSION.exp = 0;
  }
  LAST_OASTH_FAILS.push({ stop: stopId, note, colo: LAST_COLO, at: new Date().toISOString() });
  if (LAST_OASTH_FAILS.length > 40) LAST_OASTH_FAILS.shift();
  return { status: 'error', arrivals: [], note };
}

let ID_CACHE = { exp: 0, data: null };
async function loadIdentity() {
  const now = Date.now();
  if (ID_CACHE.exp > now) return ID_CACHE.data;
  try {
    const r = await fetch(PAGES_BASE + 'data/stop_lines.json', { cf: { cacheTtl: 600 } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    ID_CACHE = { exp: now + 6 * 3600000, data: j.stops || null };
    return ID_CACHE.data;
  } catch (e) {
    ID_CACHE = { exp: now + 60000, data: null };
    return null;
  }
}
function queryIdFor(ident) {
  if (!ident) return null;
  if (ident.oasth_stop_id) return String(ident.oasth_stop_id);
  if (ident.live_via && ident.live_via.oasth_stop_id) return String(ident.live_via.oasth_stop_id);
  return null;
}
function decorate(ident, raw) {
  const map = {};
  if (ident) (ident.lines || []).forEach(l => { map[l.match_key] = l; });
  const dirs = (ident && ident.dirs) || [];
  const out = [];
  for (const a of raw) {
    const l = map[a.line];
    if (l && dirs.length === 1 && !l.circular && l.compass !== dirs[0]) continue;
    if (l && dirs.length === 0 && !l.circular) continue;
    out.push({
      line: (l && l.display) || a.line,
      minutes: a.minutes,
      veh_code: a.veh_code,
      toward: (l && l.toward) || null,
      compass: (l && l.compass) || null,
      circular: !!(l && l.circular),
      known: !!l
    });
  }
  return out.slice(0, 6);
}
function identToStop(ident, distance) {
  return {
    stopName: ident.stop_name, stopCode: ident.stop_code, stop_code: ident.stop_code,
    in_kalamaria: !!ident.in_kalamaria, distance: Math.round(distance),
    lat: ident.lat, lng: ident.lon,
    dirs: ident.dirs || [], label_suffix: ident.label_suffix || null, twin: ident.twin || null,
    live: ident.live, live_via: ident.live_via || null,
    first: ident.first || {}, last: ident.last || {}, last_next_day: ident.last_next_day || {},
    lines: (ident.lines || []).map(l => ({ line: l.display, match_key: l.match_key, toward: l.toward,
                                          compass: l.compass, circular: l.circular })),
    arrivals: [], arrivals_status: 'empty', arrivals_note: ''
  };
}
async function fillStops(stops, env) {
  const groups = new Map();
  for (const s of stops) {
    const qid = s._qid;
    if (!qid) { s.arrivals_status = 'nocoverage'; continue; }
    if (!groups.has(qid)) groups.set(qid, []);
    groups.get(qid).push(s);
  }
  for (const [qid, list] of groups) {
    const r = await arrivalsFor(qid, env);
    const at = new Date().toISOString();
    for (const s of list) {
      const ident = s._ident;
      if (r.status === 'error') {
        s.arrivals = []; s.arrivals_status = 'error'; s.arrivals_note = r.note;
      } else {
        const arr = decorate(ident, r.arrivals);
        s.arrivals = arr;
        s.arrivals_status = arr.length ? 'live' : 'empty';
        s.arrivals_note = '';
      }
      s.fetchedAt = at;
      s.query_id = qid;
      delete s._qid; delete s._ident;
    }
  }
  for (const s of stops) { delete s._qid; delete s._ident; }
  return stops;
}
function nearestFromIdentity(ident, lat, lng, limit) {
  const list = Object.values(ident)
    .filter(s => s.lat != null && s.lon != null)
    .map(s => ({ s, d: meters(lat, lng, s.lat, s.lon) }))
    .filter(x => x.d <= 1500)
    .sort((a, b) => (b.s.in_kalamaria ? 1 : 0) - (a.s.in_kalamaria ? 1 : 0) || a.d - b.d)
    .slice(0, limit);
  return list.map(x => {
    const st = identToStop(x.s, x.d);
    st._qid = queryIdFor(x.s);
    st._ident = x.s;
    return st;
  });
}
async function handleOasthLive(url, env) {
  const lat = parseFloat(url.searchParams.get('lat'));
  const lng = parseFloat(url.searchParams.get('lng'));
  if (!lat || !lng || isNaN(lat) || isNaN(lng)) return json({ success: false, error: 'Missing coordinates' }, 0, 400);
  if (!env.OASTH_SECRET) return json({ success: false, error: 'Η υπηρεσία λεωφορείων δεν είναι ρυθμισμένη.' }, 0, 503);
  if (Date.now() < OASTH_BACKOFF_UNTIL) return json({ success: false, error: 'Προσωρινή αναμονή ΟΑΣΘ. Δοκίμασε σε λίγα δευτερόλεπτα.' }, 0, 503);
  const ident = await loadIdentity();
  if (!ident) return json({ success: false, status: 'error', error: 'Δεν φορτώθηκε το ευρετήριο στάσεων (data/stop_lines.json).' }, 0, 503);
  const stops = nearestFromIdentity(ident, lat, lng, 8);
  if (!stops.length) return json({ success: false, status: 'empty', error: 'Δεν βρέθηκαν κοντινές στάσεις.' }, 30);
  await fillStops(stops, env);
  const anyOk = stops.some(s => s.arrivals_status !== 'error');
  if (!anyOk) return json({ success: false, status: 'error', error: 'Δεν ήταν δυνατή η λήψη αφίξεων από τον ΟΑΣΘ.', stops, updatedAt: new Date().toISOString() }, 0, 502);
  return json({ success: true, status: 'live', source: 'ΟΑΣΘ telematics + ΟΣΕΘ ταυτότητα',
                stops, updatedAt: new Date().toISOString(), fetchedAt: new Date().toISOString() }, 15);
}
async function handleOasthStop(url, env) {
  const code = String(url.searchParams.get('code') || '').trim();
  if (!code) return json({ success: false, error: 'Missing code' }, 0, 400);
  if (!env.OASTH_SECRET) return json({ success: false, error: 'Η υπηρεσία λεωφορείων δεν είναι ρυθμισμένη.' }, 0, 503);
  if (Date.now() < OASTH_BACKOFF_UNTIL) return json({ success: false, error: 'Προσωρινή αναμονή ΟΑΣΘ.' }, 0, 503);
  const ident = await loadIdentity();
  if (!ident || !ident[code]) return json({ success: false, error: 'Άγνωστη στάση.' }, 0, 404);
  const s = ident[code];
  const lat = parseFloat(url.searchParams.get('lat'));
  const lng = parseFloat(url.searchParams.get('lng'));
  const d = (!isNaN(lat) && !isNaN(lng) && s.lat != null) ? meters(lat, lng, s.lat, s.lon) : 0;
  const st = identToStop(s, d);
  st._qid = queryIdFor(s); st._ident = s;
  await fillStops([st], env);
  return json({ success: true, status: st.arrivals_status, stop: st,
                updatedAt: new Date().toISOString(), fetchedAt: new Date().toISOString() }, 15);
}

async function handleNearby(url) {
  const lat = parseFloat(url.searchParams.get('lat'));
  const lng = parseFloat(url.searchParams.get('lng'));
  try {
    const res = await fetch('https://www.dedomeno.gr/wp-content/uploads/leoforeia-live/thes/rc.json');
    if (!res.ok) throw new Error('Fail');
    const rc = (await res.json()).rc;
    const want = ['4','5','6','7','33','39','6Α','6A','6Β','6B','7Τ','7T','1Χ','1X','2Κ','2K','3Κ','3K','1Ν','1N','70','70Α','70A','71','71Α','71A'];
    const keys = [];
    for (const [k, v] of Object.entries(rc)) { if (want.includes((v[0] || '').replace(/^0+/, ''))) keys.push(k); }
    const r = await fetch('https://www.dedomeno.gr/lf-rt/thes/buses?rc=' + encodeURIComponent(keys.join(',')), {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.dedomeno.gr/' },
      signal: AbortSignal.timeout(8000)
    });
    const live = await r.json();
    const out = [];
    for (const [k, buses] of Object.entries(live.b)) {
      const line = k.split('_')[0].replace(/^0+/, '');
      buses.forEach(b => {
        const d = distKm(lat, lng, b[0], b[1]);
        if (d <= 4.0) out.push({ line, vehicle: b[2], distance_m: Math.round(d * 1000) });
      });
    }
    out.sort((a, b) => a.distance_m - b.distance_m);
    return json({ status: out.length ? 'live' : 'empty', success: true, source: 'dedomeno.gr',
                  buses: out.slice(0, 15), updatedAt: new Date().toISOString() }, 30);
  } catch (e) { return json({ status: 'error', error: true, message: 'Αργεί.' }, 30); }
}

let GTFS_CACHE = { exp: 0, data: null };
async function loadLegacy() {
  const now = Date.now();
  if (GTFS_CACHE.exp > now) return GTFS_CACHE.data;
  try {
    const [s, l] = await Promise.all([
      fetch(PAGES_BASE + 'oasth_staseis_kalamarias.json').then(r => { if (!r.ok) throw new Error('stops HTTP ' + r.status); return r.json(); }),
      fetch(PAGES_BASE + 'oasth_grammes_kalamarias.json').then(r => { if (!r.ok) throw new Error('lines HTTP ' + r.status); return r.json(); })
    ]);
    const stopsById = {};
    (s.stops || []).forEach(st => { stopsById[String(st.stop_id)] = Object.assign({}, st, { in_kalamaria: true }); });
    const stopLines = {}, lines = [];
    (l.lines || []).forEach(rt => (rt.patterns || []).forEach((p, pi) => {
      const seq = p.stops || [];
      if (!seq.length) return;
      const toward = seq[seq.length - 1].stop_name;
      const e = { route_id: rt.route_id, line: normLine(rt.route_short_name), long_name: rt.route_long_name,
                  pattern_index: pi, headsign: p.trip_headsign, toward,
                  circular: String(seq[0].stop_id) === String(seq[seq.length - 1].stop_id),
                  stop_ids: seq.map(x => String(x.stop_id)) };
      lines.push(e);
      seq.forEach(x => {
        const id = String(x.stop_id);
        (stopLines[id] = stopLines[id] || []).push({ line: e.line, route_id: e.route_id, toward,
          headsign: e.headsign, seq: x.stop_sequence, circular: e.circular });
      });
    }));
    GTFS_CACHE = { exp: now + 6 * 3600000, data: { stopsById, stopLines, lines, registry: Object.values(stopsById) } };
    return GTFS_CACHE.data;
  } catch (e) {
    GTFS_CACHE = { exp: now + 60000, data: null };
    return null;
  }
}
async function handleStops() {
  const g = await loadLegacy();
  if (!g) return json({ status: 'error', success: false, error: 'GTFS registry unavailable' }, 30);
  return json({ status: 'live', success: true, total: g.registry.length,
    stops: g.registry.map(s => Object.assign({}, s, { lines: g.stopLines[String(s.stop_id)] || [] })) }, 21600);
}
async function handleLines() {
  const g = await loadLegacy();
  if (!g) return json({ status: 'error', success: false, error: 'GTFS registry unavailable' }, 30);
  return json({ status: 'live', success: true, total_lines: g.lines.length, lines: g.lines }, 21600);
}

async function handleHealth() {
  try {
    const r = await fetch('https://open247.gr/efimeries/', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const html = await r.text();
    const coords = {};
    const sr = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
    let sm;
    while ((sm = sr.exec(html)) !== null) {
      try {
        const p = JSON.parse(sm[1]);
        if (p['@type'] === 'ItemList' && p.itemListElement) {
          p.itemListElement.forEach(e => {
            if (e.item && e.item.name && e.item.geo) coords[e.item.name.trim().toUpperCase()] = { lat: e.item.geo.latitude, lon: e.item.geo.longitude };
          });
        }
      } catch (e) {}
    }
    const sec = html.split('<section>')[1];
    const out = [];
    if (sec) {
      const lr = /<li><strong>(.*?)<\/strong>[\s\S]*?<br>(.*?)\s*·\s*<span class="hrs">(.*?)<\/span>\s*·\s*<a href="tel:(.*?)">/g;
      let m;
      while ((m = lr.exec(sec)) !== null) {
        const name = m[1].replace(/&amp;/g, '&').trim();
        const g = coords[name.toUpperCase()] || { lat: null, lon: null };
        out.push({ name, address: m[2].replace(/&amp;/g, '&').trim(), hours: m[3].trim(), phone: m[4], lat: g.lat, lon: g.lon });
      }
    }
    return json({ status: out.length ? 'live' : 'empty', source: 'open247.gr', pharmacies: out }, 180);
  } catch (e) { return json({ status: 'error', error: 'Health error', pharmacies: [] }, 30); }
}
const FALLBACK_HOSPITALS = {
  'ΑΧΕΠΑ': { address: 'Στ. Κυριακίδη 1', phone: '2313 303110', specialties: ['Παθολογικό', 'Καρδιολογικό'] },
  'ΙΠΠΟΚΡΑΤΕΙΟ': { address: 'Κωνσταντινουπόλεως 49', phone: '2310 892000', specialties: ['Παθολογικό', 'Παιδιατρικό'] },
  'ΠΑΠΑΓΕΩΡΓΙΟΥ': { address: 'Ν. Ευκαρπία', phone: '2313 323000', specialties: ['Παθολογικό', 'Χειρουργικό'] },
  'ΓΕΩΡΓΙΟΣ ΠΑΠΑΝΙΚΟΛΑΟΥ': { address: 'Εξοχή', phone: '2313 307000', specialties: ['Παθολογικό'] },
  'ΓΕΩΡΓΙΟΣ ΓΕΝΝΗΜΑΤΑΣ': { address: 'Εθν. Αντιστάσεως 41', phone: '2310 308000', specialties: ['Παθολογικό', 'Καρδιολογικό'] },
  'ΑΓΙΟΣ ΔΗΜΗΤΡΙΟΣ': { address: 'Εγνατία 144', phone: '2310 985000', specialties: ['Παθολογικό', 'Χειρουργικό'] },
  'ΑΓΙΟΣ ΠΑΥΛΟΣ': { address: 'Εθν. Αντιστάσεως 161', phone: '2310 494000', specialties: ['Παθολογικό'] },
  'ΨΝΘ': { address: 'Σταυρούπολη', phone: '2313 324000', specialties: ['Ψυχιατρικό'] }
};
async function handleHospitals() {
  try {
    const r = await fetch(PAGES_BASE + 'hospitals.json');
    if (!r.ok) throw new Error('Fetch failed');
    const j = await r.json();
    return json(Object.assign({ status: 'live', source: 'hospitals.json' }, j), 300);
  } catch (e) {
    return json({ status: 'stale', source: 'fallback',
      hospitals: Object.entries(FALLBACK_HOSPITALS).map(([n, i]) => Object.assign({ name: n }, i)),
      note: 'Προσωρινά μη διαθέσιμα live δεδομένα.' }, 60);
  }
}