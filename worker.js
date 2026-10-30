/**
 * Kalamaria-info Ultimate Cloudflare Worker
 * Version: 1.0 (fork of Thess-info v3.2)
 */

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(updateCache(env));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    };

    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

    try {
      if (url.pathname === '/api/weather') return await handleWeather();
      
      if (url.pathname === '/api/alerts') return await getFromKV('alerts', env, 180);
      if (url.pathname === '/api/traffic') return await getFromKV('traffic', env, 300);
      if (url.pathname === '/api/news') return await getFromKV('news', env, 600);
      if (url.pathname === '/api/earthquakes') return await getFromKV('earthquakes', env, 600);
      if (url.pathname === '/api/traffic/incidents') return await getFromKV('incidents', env, 300);
      if (url.pathname === '/api/airport') return await getFromKV('airport', env, 300);

      if (url.pathname === '/api/routes') return await handleRoutes(url, env);
      if (url.pathname === '/api/route-single') return await handleSingleRoute(url, env);
      if (url.pathname === '/api/geocode') return await handleGeocode(url, env);
      if (url.pathname === '/api/oasth/nearby') return await handleOasthNearby(url);
      if (url.pathname === '/api/health') return await handleHealth();
      if (url.pathname === '/api/hospitals') return await handleHospitals(ctx);

      return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
    } catch (err) {
      return jsonResponse({ error: err.message }, 500, corsHeaders);
    }
  }
};

function jsonResponse(data, maxAge = 60, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      'Access-Control-Allow-Origin': '*',
      ...extraHeaders
    }
  });
}

async function getFromKV(key, env, maxAge) {
  const cached = await env.THESS_KV.get(key, { type: 'json' });
  if (cached) return jsonResponse({ ...cached, _fromKV: true }, maxAge);
  return jsonResponse({ error: 'Τα δεδομένα ενημερώνονται. Δοκιμάστε σε λίγο.' }, 30);
}

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; const dLat = (lat2 - lat1) * Math.PI / 180; const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon/2) * Math.sin(dLon/2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)));
}

async function updateCache(env) {
  const TOMTOM_KEY = env.TOMTOM_KEY;

  // 1. Traffic - 5 σημεία Καλαμαριάς
  try {
    const points = [
      { name: "Οδός Πασσαλίδη", lat: 40.580109, lon: 22.949541 },
      { name: "Λεωφ. Εθν. Αντιστάσεως", lat: 40.5876, lon: 22.9615 },
      { name: "Ανδριανουπόλεως", lat: 40.58947, lon: 22.954498 },
      { name: "Βασ. Όλγας", lat: 40.59292, lon: 22.95574 },
      { name: "Λεωφ. Γεωργικής Σχολής", lat: 40.568154, lon: 22.98576 }
    ];
    const results = await Promise.all(points.map(async (p) => {
      const res = await fetch(`https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=${p.lat},${p.lon}&unit=KMPH&key=${TOMTOM_KEY}`);
      if (!res.ok) return null; const data = await res.json(); const f = data.flowSegmentData;
      const currentSpeed = f.currentSpeed || 0; const freeFlowSpeed = f.freeFlowSpeed || 50; const ratio = freeFlowSpeed > 0 ? (currentSpeed / freeFlowSpeed) : 1;
      let level = 'low', color = 'green';
      if (ratio < 0.5 || currentSpeed < 20) { level = 'high'; color = 'red'; }
      else if (ratio < 0.8 || currentSpeed < 40) { level = 'medium'; color = 'orange'; }
      return { name: p.name, currentSpeed, freeFlowSpeed, ratio, level, color };
    }));
    const validResults = results.filter(r => r !== null);
    const highCount = validResults.filter(r => r.level === 'high').length; const mediumCount = validResults.filter(r => r.level === 'medium').length;
    let overallLevel = 'low'; if (highCount >= 2) overallLevel = 'high'; else if (highCount === 1 || mediumCount >= 2) overallLevel = 'medium';
    await env.THESS_KV.put('traffic', JSON.stringify({ updatedAt: new Date().toISOString(), summary: { overallLevel, details: validResults } }));
  } catch (e) { console.error('Traffic Error:', e); }

  // 2. Incidents
  try {
    const res = await fetch('https://rthess.gr/feed/', { headers: { 'User-Agent': 'Mozilla/5.0' } }); const xml = await res.text();
    const items = []; const itemRegex = /<item>([\s\S]*?)<\/item>/gi; let match; const now = new Date(); const MAX_AGE_MS = 2 * 60 * 60 * 1000; const keywords = ["τροχαίο", "ατύχημα", "σύγκρουση", "παράσυρση", "νεκρός", "τραυματίας"];
    while ((match = itemRegex.exec(xml)) !== null) {
      const getTag = (tag) => { const m = match[1].match(new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')); return m ? (m[1] || m[2] || '').trim() : ''; };
      const title = getTag('title'); const link = getTag('link'); const pubDate = getTag('pubDate');
      if (title && link && pubDate) {
          const pub = new Date(pubDate); const age = now - pub; const titleLower = title.toLowerCase();
          if (age >= 0 && age < MAX_AGE_MS && keywords.some(k => titleLower.includes(k))) items.push({ title: title, url: link, published_at: pub.toISOString() });
      }
    }
    await env.THESS_KV.put('incidents', JSON.stringify({ success: true, incidents: items.slice(0, 1) }));
  } catch (e) { console.error('Incidents Error:', e); }

  // 3. Alerts
  try {
    const res = await fetch(`https://civilprotection.gov.gr/deltia-tupou.rss`); const xmlText = await res.text();
    const items = []; const itemRegex = /<item>([\s\S]*?)<\/item>/g; let match;
    const seriousKeywords = ["Red Code", "Κόκκινο", "Πορτοκαλί", "Θεσσαλονίκη", "Θεσσαλία", "Καλαμαριά", "Κεντρική Μακεδονία", "έκτακτο", "πλημμύρες", "πυρκαγιά"];
    while ((match = itemRegex.exec(xmlText)) !== null) {
      const titleMatch = /<title>(.*?)<\/title>/.exec(match[1]);
      if (titleMatch) { let cleanTitle = titleMatch[1].replace(/<[^>]+>/g, ''); if (seriousKeywords.some(k => cleanTitle.includes(k))) items.push({ title: cleanTitle }); }
    }
    await env.THESS_KV.put('alerts', JSON.stringify({ alerts: items.slice(0, 3) }));
  } catch (e) { console.error('Alerts Error:', e); }

  // 4. Earthquakes - κέντρο Καλαμαριάς
  try {
    const res = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=40.58&longitude=22.95&maxradiuskm=300&minmagnitude=4.0&limit=3&orderby=time`);
    const data = await res.json(); if (data.features) data.features.forEach(f => { f.properties.flynn_region = f.properties.place; });
    await env.THESS_KV.put('earthquakes', JSON.stringify(data));
  } catch (e) { console.error('EQ Error:', e); }

  // 5. News - Δήμος Καλαμαριάς
  try {
    const res = await fetch('https://kalamaria.gr/feed/', { headers: { 'User-Agent': 'Mozilla/5.0' } }); const xml = await res.text();
    const items = []; const itemRegex = /<item>([\s\S]*?)<\/item>/gi; let match;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 12) {
      const getTag = (tag) => { const m = match[1].match(new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')); return m ? (m[1] || m[2] || '').trim() : ''; };
      const title = getTag('title'); const link = getTag('link'); const pubDate = getTag('pubDate');
      if (title && link) items.push({ title, link, date: pubDate ? new Date(pubDate).toISOString() : null, summary: getTag('description').replace(/<[^>]+>/g, ' ').trim().slice(0, 200) });
    }
    await env.THESS_KV.put('news', JSON.stringify({ items }));
  } catch (e) { console.error('News Error:', e); }

  // 6. AIRPORT FLIGHTS
  try {
    const airportHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'Referer': 'https://www.skg-airport.gr/el/flight-list'
    };

    const arrRes = await fetch('https://www.skg-airport.gr/el/_jcr_content.arrivals.json', { headers: airportHeaders });
    const depRes = await fetch('https://www.skg-airport.gr/el/_jcr_content.departures.json', { headers: airportHeaders });
    
    if (arrRes.ok && depRes.ok) {
      const arrData = await arrRes.json();
      const depData = await depRes.json();
      
      const cleanFlights = (json) => {
        if (!json || !json.data || !Array.isArray(json.data)) return [];
        return json.data.slice(0, 5); 
      };

      const airportData = {
        arrivals: cleanFlights(arrData),
        departures: cleanFlights(depData),
        updatedAt: new Date().toISOString()
      };
      
      await env.THESS_KV.put('airport', JSON.stringify({ success: true, ...airportData }));
    }
  } catch (e) { console.error('Airport Error:', e); }
}

// --- ON-DEMAND ENDPOINTS ---
async function handleWeather() {
  const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=40.5816&longitude=22.9517&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Europe%2FAthens`;
  try { const res = await fetch(meteoUrl); return jsonResponse(await res.json(), 300); } catch (err) { return jsonResponse({ error: err.message }, 30); }
}

async function handleRoutes(url, env) {
  const userLat = parseFloat(url.searchParams.get('lat')) || 40.5816; const userLng = parseFloat(url.searchParams.get('lng')) || 22.9517;
  const API_KEY = env.TOMTOM_KEY;
  const destinations = [
    { name: "ΧΑΝΘ", lat: 40.6267, lon: 22.9515 }, { name: "Δικαστήρια", lat: 40.6384, lon: 22.9350 }, { name: "Αριστοτέλους", lat: 40.6320, lon: 22.9408 },
    { name: "ΚΤΕΛ", lat: 40.6545, lon: 22.9024 }, { name: "Αεροδρόμιο", lat: 40.5197, lon: 22.9709 }
  ];
  try {
    const results = await Promise.all(destinations.map(async (dest) => {
      const routeUrl = `https://api.tomtom.com/routing/1/calculateRoute/${userLat},${userLng}:${dest.lat},${dest.lon}/json?key=${API_KEY}&traffic=true`;
      const res = await fetch(routeUrl); if (!res.ok) return { name: dest.name, error: true }; const data = await res.json(); const summary = data.routes[0].summary;
      return { name: dest.name, time_min: Math.round(summary.travelTimeInSeconds / 60), distance_km: (summary.lengthInMeters / 1000).toFixed(1) };
    }));
    return jsonResponse({ success: true, routes: results }, 300);
  } catch (err) { return jsonResponse({ success: false, message: 'Αδυναμία.' }, 60); }
}

async function handleSingleRoute(url, env) {
  const startLat = parseFloat(url.searchParams.get('startLat')); const startLng = parseFloat(url.searchParams.get('startLng'));
  const endLat = parseFloat(url.searchParams.get('endLat')); const endLng = parseFloat(url.searchParams.get('endLng'));
  const API_KEY = env.TOMTOM_KEY;
  try {
    const routeUrl = `https://api.tomtom.com/routing/1/calculateRoute/${startLat},${startLng}:${endLat},${endLng}/json?key=${API_KEY}&traffic=true`;
    const res = await fetch(routeUrl); const data = await res.json(); const summary = data.routes[0].summary;
    return jsonResponse({ success: true, time_min: Math.round(summary.travelTimeInSeconds / 60), distance_km: (summary.lengthInMeters / 1000).toFixed(1) }, 180);
  } catch (err) { return jsonResponse({ success: false, message: 'Σφάλμα.' }, 60); }
}

async function handleGeocode(url, env) {
  const query = url.searchParams.get('q'); const API_KEY = env.TOMTOM_KEY;
  try {
    const res = await fetch(`https://api.tomtom.com/search/2/geocode/${encodeURIComponent(query)}.json?key=${API_KEY}&countrySet=GR&lat=40.58&lon=22.95`);
    const data = await res.json();
    if (data.results && data.results.length > 0) {
      const best = data.results[0].position;
      return jsonResponse({ success: true, lat: best.lat, lon: best.lon, address: data.results[0].address.freeformAddress }, 3600);
    }
    return jsonResponse({ success: false, message: 'Δεν βρέθηκε.' }, 30);
  } catch (err) { return jsonResponse({ success: false, message: 'Σφάλμα Geocoding.' }, 60); }
}

async function handleOasthNearby(url) {
  const lat = parseFloat(url.searchParams.get('lat')); const lng = parseFloat(url.searchParams.get('lng'));
  try {
    const cache = caches.default; const cacheKey = new Request('https://thess-info.internal/rc-json-v1'); let cached = await cache.match(cacheKey); let rcData;
    if (cached) { rcData = await cached.json(); } else {
      const res = await fetch("https://www.dedomeno.gr/wp-content/uploads/leoforeia-live/thes/rc.json"); if (!res.ok) throw new Error('Fail'); rcData = await res.json(); await cache.put(cacheKey, jsonResponse(rcData, 3600));
    }
    // Γραμμές ΟΑΣΘ Καλαμαριάς. Το dedomeno.gr κάνει strip leading zeros (01Χ -> 1Χ),
    // γι' αυτό συμπεριλαμβάνουμε και παραλλαγές με/χωρίς πρόθεμα και με λατινικά/ελληνικά γράμματα.
    const targetLines = [
      // Σίγουρες αριθμητικές (τερματικές Καλαμαριάς)
      '4', '5', '6', '7', '33', '39',
      // Νέες γραμμές μετρό (2026) - δοκιμαστικές
      '6Α', '6A', '6Β', '6B', '7Τ', '7T',
      // Διαμπερείς - δοκιμαστικές (χωρίς leading zero)
      '1Χ', '1X', '2Κ', '2K', '3Κ', '3K',
      // Νυχτερινή - δοκιμαστική
      '1Ν', '1N',
      // Εποχικές - δοκιμαστικές
      '70', '70Α', '70A', '71', '71Α', '71A'
    ];
    const rcsToFetch = [];
    for (const [key, val] of Object.entries(rcData.rc)) { const lineNum = (val[0] || "").replace(/^0+/, ''); if (targetLines.includes(lineNum)) rcsToFetch.push(key); }
    const rcString = encodeURIComponent(rcsToFetch.join(',')); const targetUrl = `https://www.dedomeno.gr/lf-rt/thes/buses?rc=${rcString}`;
    const response = await fetch(targetUrl, { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.dedomeno.gr/' }, signal: AbortSignal.timeout(8000) });
    const liveData = await response.json(); const nearbyBuses = [];
    for (const [rcKey, buses] of Object.entries(liveData.b)) {
      const lineNum = rcKey.split('_')[0].replace(/^0+/, '');
      buses.forEach(bus => { const [busLat, busLng, busId] = bus; const dist = getDistance(lat, lng, busLat, busLng); if (dist <= 4.0) { nearbyBuses.push({ line: lineNum, vehicle: busId, distance_m: Math.round(dist * 1000) }); } });
    }
    nearbyBuses.sort((a, b) => a.distance_m - b.distance_m); return jsonResponse({ success: true, buses: nearbyBuses.slice(0, 15) }, 30);
  } catch (err) { return jsonResponse({ error: true, message: 'Αργεί.' }, 30); }
}

async function handleHealth() {
  try {
    const response = await fetch("https://open247.gr/efimeries/", { headers: { "User-Agent": "Mozilla/5.0" } }); const html = await response.text(); const pharmacies = []; const coordsMap = {};
    const scriptRegex = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g; let scriptMatch;
    while ((scriptMatch = scriptRegex.exec(html)) !== null) {
        try { const parsed = JSON.parse(scriptMatch[1]); if (parsed['@type'] === 'ItemList' && parsed.itemListElement) { parsed.itemListElement.forEach(el => { if (el.item && el.item.name && el.item.geo) coordsMap[el.item.name.trim().toUpperCase()] = { lat: el.item.geo.latitude, lon: el.item.geo.longitude }; }); } } catch (e) {}
    }
    const todaySection = html.split('<section>')[1]; 
    if (todaySection) {
        const liRegex = /<li><strong>(.*?)<\/strong>[\s\S]*?<br>(.*?)\s*·\s*<span class="hrs">(.*?)<\/span>\s*·\s*<a href="tel:(.*?)">/g; let match;
        while ((match = liRegex.exec(todaySection)) !== null) {
            const name = match[1].replace(/&amp;/g, '&').trim(); const address = match[2].replace(/&amp;/g, '&').trim(); const hours = match[3].trim(); const phone = match[4];
            const geo = coordsMap[name.toUpperCase()] || { lat: null, lon: null };
            pharmacies.push({ name, address, hours, phone, lat: geo.lat, lon: geo.lon });
        }
    }
    return jsonResponse({ pharmacies }, 180);
  } catch (error) { return jsonResponse({ error: "Health error", pharmacies: [] }, 30); }
}

const FALLBACK_HOSPITALS = { 'ΑΧΕΠΑ': { address: 'Στ. Κυριακίδη 1', phone: '2313 303110', specialties: ['Παθολογικό', 'Καρδιολογικό'] }, 'ΙΠΠΟΚΡΑΤΕΙΟ': { address: 'Κωνσταντινουπόλεως 49', phone: '2310 892000', specialties: ['Παθολογικό', 'Παιδιατρικό'] }, 'ΠΑΠΑΓΕΩΡΓΙΟΥ': { address: 'Ν. Ευκαρπία', phone: '2313 323000', specialties: ['Παθολογικό', 'Χειρουργικό'] }, 'ΓΕΩΡΓΙΟΣ ΠΑΠΑΝΙΚΟΛΑΟΥ': { address: 'Εξοχή', phone: '2313 307000', specialties: ['Παθολογικό'] }, 'ΓΕΩΡΓΙΟΣ ΓΕΝΝΗΜΑΤΑΣ': { address: 'Εθν. Αντιστάσεως 41', phone: '2310 308000', specialties: ['Παθολογικό', 'Καρδιολογικό'] }, 'ΑΓΙΟΣ ΔΗΜΗΤΡΙΟΣ': { address: 'Εγνατία 144', phone: '2310 985000', specialties: ['Παθολογικό', 'Χειρουργικό'] }, 'ΑΓΙΟΣ ΠΑΥΛΟΣ': { address: 'Εθν. Αντιστάσεως 161', phone: '2310 494000', specialties: ['Παθολογικό'] }, 'ΨΝΘ': { address: 'Σταυρούπολη', phone: '2313 324000', specialties: ['Ψυχιατρικό'] } };

async function handleHospitals(ctx) {
  try {
    // ΣΗΜΑΝΤΙΚΟ: Αλλάξτε το domain αν το Pages project σας έχει διαφορετικό όνομα
    const pagesUrl = 'https://kalamaria-info.pages.dev/hospitals.json';
    const res = await fetch(pagesUrl); if (!res.ok) throw new Error(`Fetch failed`);
    const data = await res.json(); return jsonResponse(data, 300); 
  } catch (err) {
    const fallbackResult = Object.entries(FALLBACK_HOSPITALS).map(([name, info]) => ({ name, address: info.address, phone: info.phone, specialties: info.specialties }));
    return jsonResponse({ hospitals: fallbackResult, note: 'Προσωρινά μη διαθέσιμα live δεδομένα.' }, 60);
  }
}