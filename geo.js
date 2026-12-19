/**
 * geo.js – Γεωεντοπισμός Καλαμαριάς
 * Βασισμένο στο σύστημα ota.js του KOK2025 (απλοποιημένο για 1 δήμο)
 * Version 1.0
 */
(function () {
  'use strict';

  const GEO_FILE = './geo/kalamaria-geo.json';
  const LS_POS   = 'kal_last_pos';
  const LS_ADDR  = 'kal_last_addr';
  const LS_IN    = 'kal_inside';
  const BORDER_M = 180;          // μέτρα για «κοντά σε όριο»
  const MIN_GAP  = 1200;         // ms μεταξύ reverse calls
  const DEFAULT_CENTER = { lat: 40.5816, lng: 22.9517 };

  // Worker reverse (ίδιο pattern με KOK) – άλλαξε αν έχεις δικό σου
  const WORKER_REVERSE = 'https://kok-geocode-proxy.sinoriakos.workers.dev/reverse';
  const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';

  let geo = null;          // decoded polygon
  let geoPromise = null;
  let lastNet = 0;
  let busy = false;

  // ---------- helpers ----------
  function $(s) { return document.querySelector(s); }
  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
    else console.log('[geo]', msg);
  }
  function nz(s) {
    return String(s || '').toUpperCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-ZΑ-Ω0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // ---------- load polygon ----------
  function decodeRing(flat) {
    const pts = [[flat[0] / 10000, flat[1] / 10000]];
    let x = flat[0], y = flat[1];
    for (let i = 2; i < flat.length; i += 2) {
      x += flat[i]; y += flat[i + 1];
      pts.push([x / 10000, y / 10000]);
    }
    return pts;
  }

  function loadGeo() {
    if (geo) return Promise.resolve(geo);
    if (geoPromise) return geoPromise;
    geoPromise = fetch(GEO_FILE, { cache: 'force-cache' })
      .then(r => { if (!r.ok) throw new Error('geo http ' + r.status); return r.json(); })
      .then(doc => {
        const m = (doc && doc.m && doc.m[0]) || null;
        if (!m) throw new Error('no polygon');
        geo = {
          c: m.c,
          n: m.n,
          b: m.b,
          rings: (m.p || []).map(decodeRing)
        };
        return geo;
      })
      .catch(e => { geoPromise = null; throw e; });
    return geoPromise;
  }

  // ---------- geometry ----------
  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) &&
          lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function pointInKalamaria(lon, lat) {
    if (!geo) return false;
    if (lon < geo.b[0] || lon > geo.b[2] || lat < geo.b[1] || lat > geo.b[3]) return false;
    for (let i = 0; i < geo.rings.length; i++) {
      if (pointInRing(lon, lat, geo.rings[i])) return true;
    }
    return false;
  }

  function metersPerDeg(lat) {
    return { mx: 111320 * Math.cos(lat * Math.PI / 180), my: 110574 };
  }

  function distToRingM(lon, lat, ring, k) {
    let best = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[j][0], ay = ring[j][1];
      const bx = ring[i][0], by = ring[i][1];
      const dx = (bx - ax) * k.mx, dy = (by - ay) * k.my;
      const px = (lon - ax) * k.mx, py = (lat - ay) * k.my;
      const l2 = dx * dx + dy * dy;
      let t = l2 ? (px * dx + py * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(t * dx - px, t * dy - py);
      if (d < best) best = d;
    }
    return best;
  }

  function distToBorderM(lon, lat) {
    if (!geo) return 9999;
    const k = metersPerDeg(lat);
    let best = Infinity;
    for (const ring of geo.rings) {
      const d = distToRingM(lon, lat, ring, k);
      if (d < best) best = d;
    }
    return best;
  }

  // ---------- GPS ----------
  function getPos() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Η συσκευή δεν υποστηρίζει εντοπισμό.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 20000
      });
    });
  }

  // ---------- reverse (μόνο για οδό) ----------
  function throttle() {
    const wait = MIN_GAP - (Date.now() - lastNet);
    lastNet = Date.now() + Math.max(0, wait);
    return wait > 0 ? new Promise(r => setTimeout(r, wait)) : Promise.resolve();
  }

  function parseReverse(json) {
    if (!json || typeof json !== 'object') return null;
    const a = json.address || json;
    const road = a.road || a.pedestrian || a.footway || a.path || a.street || a.square || '';
    const num  = a.house_number || '';
    const area = a.suburb || a.quarter || a.neighbourhood || a.city_district || '';
    if (!road && !area && !json.display_name) return null;
    return { road, num, area, display: json.display_name || '' };
  }

  function reverseGeocode(lat, lon) {
    const urls = [
      WORKER_REVERSE + '?lat=' + lat + '&lon=' + lon,
      NOMINATIM + '?format=jsonv2&lat=' + lat + '&lon=' + lon + '&zoom=18&addressdetails=1&accept-language=el'
    ];
    let chain = Promise.resolve(null);
    urls.forEach(u => {
      chain = chain.then(res => {
        if (res) return res;
        return throttle()
          .then(() => fetch(u, { mode: 'cors', cache: 'no-store' }))
          .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(parseReverse)
          .catch(() => null);
      });
    });
    return chain;
  }

  // ---------- public API ----------
  /**
   * Κύρια συνάρτηση. Επιστρέφει:
   * {
   *   lat, lng, accuracy,
   *   inside: true/false,
   *   nearBorder: true/false,
   *   distanceToBorder: number (m),
   *   address: string | null,
   *   source: 'gps' | 'cached' | 'default'
   * }
   */
  async function detect(options = {}) {
    const wantAddress = options.address !== false;
    if (busy) return getCachedOrDefault();
    busy = true;

    try {
      await loadGeo();
      const pos = await getPos();
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = pos.coords.accuracy || 0;

      const inside = pointInKalamaria(lng, lat);
      const dist = distToBorderM(lng, lat);
      const nearBorder = inside && dist < BORDER_M + accuracy;

      let address = null;
      if (wantAddress) {
        const rv = await reverseGeocode(lat, lng);
        if (rv) {
          const road = rv.road ? (rv.road + (rv.num ? ' ' + rv.num : '')) : '';
          address = [road, rv.area || (inside ? 'Καλαμαριά' : '')].filter(Boolean).join(', ');
        }
      }

      const result = {
        lat, lng, accuracy,
        inside, nearBorder,
        distanceToBorder: Math.round(dist),
        address,
        source: 'gps'
      };

      // cache
      try {
        localStorage.setItem(LS_POS, JSON.stringify({ lat, lng, t: Date.now() }));
        localStorage.setItem(LS_IN, inside ? '1' : '0');
        if (address) localStorage.setItem(LS_ADDR, address);
      } catch (e) {}

      return result;
    } catch (e) {
      console.warn('geo detect failed', e);
      return getCachedOrDefault();
    } finally {
      busy = false;
    }
  }

  function getCachedOrDefault() {
    try {
      const raw = localStorage.getItem(LS_POS);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.lat && p.lng && (Date.now() - (p.t || 0)) < 30 * 60 * 1000) {
          return {
            lat: p.lat, lng: p.lng, accuracy: 0,
            inside: localStorage.getItem(LS_IN) === '1',
            nearBorder: false,
            distanceToBorder: 0,
            address: localStorage.getItem(LS_ADDR) || null,
            source: 'cached'
          };
        }
      }
    } catch (e) {}
    return {
      lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng, accuracy: 0,
      inside: true, nearBorder: false, distanceToBorder: 0,
      address: null, source: 'default'
    };
  }

  // Γρήγορος έλεγχος χωρίς GPS (μόνο αν έχεις ήδη συντεταγμένες)
  function isInside(lat, lng) {
    if (!geo) return null; // όχι ακόμα φορτωμένο
    return pointInKalamaria(lng, lat);
  }

  // Εύρεση οδού από τον τοπικό κατάλογο (για autocomplete)
  function findStreet(query) {
    const list = (window.ANAF_DATA && window.ANAF_DATA.odoi) || [];
    if (!query || !list.length) return [];
    const q = nz(query);
    const hits = [];
    for (const s of list) {
      if (nz(s.name).includes(q) || (s.norm && s.norm.includes(q.toLowerCase()))) {
        hits.push(s);
        if (hits.length >= 12) break;
      }
      if (s.aliases) {
        for (const a of s.aliases) {
          if (nz(a).includes(q)) { hits.push(s); break; }
        }
        if (hits.length >= 12) break;
      }
    }
    return hits;
  }

  // ---------- expose ----------
  window.KalamariaGeo = {
    detect,
    isInside,
    findStreet,
    loadGeo,
    getCached: getCachedOrDefault,
    DEFAULT_CENTER
  };
})();
