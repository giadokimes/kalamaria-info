/* Καλαμαριά-info — js/core.js v1.2
 * Κοινή στρώση: utilities, ώρα Αθήνας (24h), store, API, scheduler, φωνή,
 * φρεσκάδα, αγαπημένες — και πλέον ΜΙΑ αρχή για τη θέση.
 *
 * Διόρθωση iPhone:
 *  - Το iOS απαιτεί αίτημα μέσα από ΠΑΤΗΜΑ χρήστη· η αυτόματη κλήση στη φόρτωση
 *    συχνά δεν εμφανίζει prompt και δεν καλεί ποτέ callback.
 *  - Η απόρριψη θυμάται: επιστρέφει PERMISSION_DENIED χωρίς νέα ερώτηση.
 *  - Σε home-screen PWA η άδεια δίνεται από τις Ρυθμίσεις.
 *  - Χωρίς HTTPS το API μπλοκάρεται.
 *  - Το getCurrentPosition μπορεί να κρεμάσει· το watchPosition δίνει fix.
 * Πριν: σιωπηλή επιστροφή στο κέντρο Καλαμαριάς σαν να ήταν η θέση του χρήστη.
 * Τώρα: ρητές καταστάσεις, αίτημα με πάτημα, δικό μας ρολόι, watch fallback,
 * έλεγχος άδειας, ηλικία τελευταίου fix, οδηγίες ανά συσκευή.
 */
(function (root) {
  'use strict';

  var KA = root.KA || (root.KA = {});
  KA.version = '3.2';
  KA.api_base = 'https://kalamaria-api.sinoriakos.workers.dev';
  KA.pages_base = 'https://kalamaria-info.pages.dev/';

  /* ---------- utilities ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function decodeEntities(s) {
    var t = document.createElement('textarea');
    t.innerHTML = String(s == null ? '' : s);
    return t.value;
  }
  function txt(s) { return esc(decodeEntities(s)); }
  function safeUrl(u) {
    try {
      var x = new URL(u, location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') ? esc(x.href) : '#';
    } catch (e) { return '#'; }
  }
  function safeTel(p) { return esc(String(p == null ? '' : p).replace(/[^0-9+]/g, '')); }
  function normGr(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  var G2L = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };
  function normLine(s) {
    var o = String(s || '').trim().split('').map(function (c) { return G2L[c] || c; }).join('');
    return o.replace(/^0+(?=\d)/, '');
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function shortName(s, n) {
    var t = String(s || '');
    return t.length > n ? t.slice(0, n - 1).replace(/\s+$/, '') + '…' : t;
  }
  function reduced() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---------- ώρα Αθήνας ---------- */
  var DAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function athensParts(d) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Athens', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d || new Date());
    function g(t) {
      for (var i = 0; i < parts.length; i++) { if (parts[i].type === t) return parts[i].value; }
      return '0';
    }
    var h = parseInt(g('hour'), 10) % 24;
    var m = parseInt(g('minute'), 10);
    return { day: DAYS[g('weekday')] || 0, hour: h, minute: m, minutes: h * 60 + m };
  }
  function hhmmAthens(d) {
    var a = athensParts(d);
    return pad2(a.hour) + ':' + pad2(a.minute);
  }
  function formatWhen(iso) {
    if (!iso) return '';
    var x = new Date(iso);
    if (isNaN(x.getTime())) return '';
    if (x.toDateString() === new Date().toDateString()) return hhmmAthens(x);
    return x.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + hhmmAthens(x);
  }
  function ageMin(iso) {
    if (!iso) return null;
    var t = Date.parse(iso);
    return isNaN(t) ? null : Math.round((Date.now() - t) / 60000);
  }

  /* ---------- γεωμετρία ---------- */
  function distKm(a, b, c, d) {
    if (a == null || b == null || c == null || d == null) return 9999;
    var R = 6371;
    var dLat = (c - a) * Math.PI / 180;
    var dLon = (d - b) * Math.PI / 180;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }
  function meters(a, b, c, d) { return distKm(a, b, c, d) * 1000; }
  function distText(km) {
    if (km === 9999) return 'άγνωστη απόστ.';
    return km < 1 ? Math.round(km * 1000) + ' μ.' : km.toFixed(1) + ' χλμ.';
  }
  function walkMin(m) { return Math.max(1, Math.round(m / 80)); }

  /* ---------- τοπική μνήμη ---------- */
  var local = {
    get: function (k, def) {
      try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); }
      catch (e) { return def; }
    },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------- store ---------- */
  var CENTER = { lat: 40.5816, lng: 22.9517 };
  var state = {
    pos: { lat: CENTER.lat, lng: CENTER.lng, inside: true, source: 'center', address: null },
    geo: { phase: 'idle', at: null, source: 'center', accuracy: null, message: '' },
    traffic: null, weather: null, metro: null,
    stops: [], selected: local.get('ka_stop', null),
    alerts: [], incidents: [], board: [], news: null,
    freshness: null, freshnessState: 'ok',
    voice: { supported: false, greek: false, name: null, count: 0 }
  };
  var subs = [];
  function set(patch) {
    var changed = false;
    Object.keys(patch).forEach(function (k) {
      if (JSON.stringify(state[k]) !== JSON.stringify(patch[k])) { state[k] = patch[k]; changed = true; }
    });
    if (changed) { subs.forEach(function (f) { try { f(state); } catch (e) {} }); }
    return changed;
  }
  function sub(f) {
    subs.push(f);
    return function () { subs = subs.filter(function (x) { return x !== f; }); };
  }

  /* ---------- API ---------- */
  function get(path, opts) {
    opts = opts || {};
    var url = /^https?:/.test(path) ? path : KA.api_base + path;
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, opts.timeout || 12000);
    return fetch(url, { signal: ctrl.signal, cache: 'no-store' })
      .then(function (r) {
        return r.text().then(function (body) {
          var j = null;
          try { j = JSON.parse(body); } catch (e) {}
          if (!r.ok || !j) {
            return { ok: false, status: 'error', data: j, error: (j && (j.error || j.message)) || ('HTTP ' + r.status) };
          }
          var st = j.status || (j.success === false ? 'error' : 'live');
          return { ok: st !== 'error', status: st, data: j, error: j.error || null };
        });
      })
      .catch(function (e) {
        return { ok: false, status: 'error', data: null, error: e.name === 'AbortError' ? 'timeout' : e.message };
      })
      .then(function (res) { clearTimeout(timer); return res; });
  }

  /* ---------- scheduler ---------- */
  var jobs = {};
  function start(key) {
    var j = jobs[key];
    if (!j || j.id || document.visibilityState === 'hidden') return;
    j.id = setInterval(function () { try { j.fn(); } catch (e) {} }, j.ms);
  }
  function stop(key) {
    var j = jobs[key];
    if (j && j.id) { clearInterval(j.id); j.id = 0; }
  }
  function every(key, ms, fn) {
    stop(key);
    jobs[key] = { ms: ms, fn: fn, id: 0 };
    start(key);
    return function () { stop(key); delete jobs[key]; };
  }
  document.addEventListener('visibilitychange', function () {
    Object.keys(jobs).forEach(function (k) {
      if (document.visibilityState === 'hidden') { stop(k); }
      else { try { jobs[k].fn(); } catch (e) {} start(k); }
    });
  });

  function stamp(el, iso, opts) {
    if (!el) return;
    opts = opts || {};
    if (!iso) { el.textContent = '—'; el.classList.remove('stale'); return; }
    el.textContent = (opts.stale ? 'παλαιό · ' : 'ενημ. ') + hhmmAthens(new Date(iso));
    el.classList.toggle('stale', !!opts.stale);
  }
  function say(text) {
    var el = document.getElementById('arr-announce');
    if (el) el.textContent = text || '';
  }

  /* ---------- φωνή ---------- */
  var voices = [];
  var speaking = false;
  var speakChain = 0;
  function refreshVoices() {
    try { voices = (root.speechSynthesis && root.speechSynthesis.getVoices()) || []; }
    catch (e) { voices = []; }
  }
  /* Προτίμηση: Google (Android) > enhanced/premium/Siri (iOS) > compact. */
  function voiceScore(v) {
    var n = String(v.name || '').toLowerCase();
    var s = 0;
    if (n.indexOf('google') >= 0) s += 4;
    if (n.indexOf('enhanced') >= 0 || n.indexOf('premium') >= 0 || n.indexOf('βελτιωμένη') >= 0) s += 3;
    if (n.indexOf('siri') >= 0 || n.indexOf('natural') >= 0 || n.indexOf('neural') >= 0) s += 3;
    if (n.indexOf('compact') >= 0 || n.indexOf('espeak') >= 0) s -= 2;
    return s;
  }
  function greekVoice() {
    var el = voices.filter(function (v) {
      return String(v.lang || '').toLowerCase().indexOf('el') === 0;
    });
    if (!el.length) return null;
    el.sort(function (a, b) { return voiceScore(b) - voiceScore(a); });
    return el[0];
  }
  function voiceInfo() {
    if (!('speechSynthesis' in root)) return { supported: false, greek: false, name: null, count: 0 };
    refreshVoices();
    var g = greekVoice();
    return { supported: true, greek: !!g, name: g ? g.name : null, count: voices.length };
  }
  function syncVoice() { set({ voice: voiceInfo() }); }
  function splitSentences(text) {
    var m = String(text || '').match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || [];
    return m.map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
  }
  function speak(text) {
    var info = voiceInfo();
    if (!info.supported || !info.greek) return false;
    try {
      root.speechSynthesis.cancel();
      clearTimeout(speakChain);
      if (speaking) { speaking = false; return false; }
      var v = greekVoice();
      if (!v) return false;
      var parts = splitSentences(text);
      if (!parts.length) return false;
      speaking = true;
      var i = 0;
      /* Πρόταση-πρόταση με μικρές παύσεις: ρυθμός ομιλητή + αποφυγή του
         Chrome bug που κόβει τις μεγάλες εκφωνήσεις. */
      function next() {
        if (!speaking) return;
        if (i >= parts.length) { speaking = false; return; }
        var u = new SpeechSynthesisUtterance(parts[i++]);
        u.voice = v;
        u.lang = v.lang || 'el-GR';
        u.rate = 1.03;
        u.onend = function () { if (speaking) speakChain = setTimeout(next, 180); };
        u.onerror = function () { speaking = false; };
        root.speechSynthesis.speak(u);
      }
      next();
      return true;
    } catch (e) { speaking = false; return false; }
  }
  function stopSpeak() {
    try { if ('speechSynthesis' in root) root.speechSynthesis.cancel(); } catch (e) {}
    clearTimeout(speakChain);
    speaking = false;
  }
  if ('speechSynthesis' in root) {
    try { root.speechSynthesis.addEventListener('voiceschanged', syncVoice); } catch (e) {}
    refreshVoices();
    setTimeout(syncVoice, 300);
    setTimeout(syncVoice, 1200);
  }

  /* ---------- φρεσκάδα ---------- */
  var freshPromise = null;
  function athensDateStr(d) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(d || new Date()); // YYYY-MM-DD
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  }
  function freshnessState(j) {
    var st = j.stale ? 'expired' : (j.expiring_soon ? 'soon' : 'ok');
    // Το stale/expiring_soon είναι παγωμένα τη στιγμή που έγραψε ο producer.
    // Αν ο producer έχει καιρό να τρέξει, ξαναϋπόλογισέ τα από το period.end.
    var end = j.period && j.period.end;
    if (end) {
      var days = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(athensDateStr() + 'T00:00:00Z')) / 86400000);
      if (!isNaN(days)) {
        if (days < 0) st = 'expired';
        else if (days <= 3 && st === 'ok') st = 'soon';
        var copy = {};
        for (var k in j) { if (Object.prototype.hasOwnProperty.call(j, k)) copy[k] = j[k]; }
        copy.stale = st === 'expired';
        copy.expiring_soon = st === 'soon';
        copy.expires_in_days = days;
        j = copy;
      }
    }
    return { state: st, data: j };
  }
  function freshness() {
    if (!freshPromise) {
      freshPromise = fetch(KA.pages_base + 'data/freshness.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (j) {
            var x = freshnessState(j);
            set({ freshness: x.data, freshnessState: x.state });
            return x.data;
          }
          return j;
        })
        .catch(function () { freshPromise = null; return null; });
    }
    return freshPromise;
  }
  function freshnessHtml() {
    var f = state.freshness;
    if (!f) return '';
    var end = (f.period && f.period.end) ? f.period.end.split('-').reverse().join('/') : '';
    if (f.stale) return '<div class="freshness expired">Τα δρομολόγια έληξαν στις ' + esc(end) + '. Οι ώρες μπορεί να μην ισχύουν.</div>';
    if (f.expiring_soon) return '<div class="freshness soon">Τα δρομολόγια ισχύουν έως ' + esc(end) + '.</div>';
    return '';
  }

  /* ---------- αγαπημένες ---------- */
  function favs() { return local.get('ka_favs', []) || []; }
  function isFav(code) { return favs().indexOf(String(code)) >= 0; }
  function toggleFav(code) {
    var f = favs(), k = String(code), i = f.indexOf(k);
    if (i >= 0) f.splice(i, 1); else f.unshift(k);
    local.set('ka_favs', f.slice(0, 8));
    return i < 0;
  }

  /* ===================== ΤΟΠΟΘΕΣΙΑ ===================== */
  var LS_POS = 'ka_pos_v2';
  var MAX_AGE_OK = 10 * 60 * 1000;
  var ua = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isStandalone = !!(navigator.standalone ||
    (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches));
  var watchId = null;
  var locBusy = false;
  var L = KA.location = {};

  function geoSet(patch) {
    var g = Object.assign({}, state.geo, patch);
    set({ geo: g });
    paintLoc();
  }
  function savedPos() {
    var v = local.get(LS_POS, null);
    if (!v || typeof v.lat !== 'number' || typeof v.lng !== 'number' || !v.at) return null;
    return v;
  }
  function ageText(ts) {
    if (!ts) return '';
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'μόλις τώρα';
    if (m === 1) return 'πριν 1 λεπτό';
    if (m < 60) return 'πριν ' + m + ' λεπτά';
    var h = Math.round(m / 60);
    return h === 1 ? 'πριν 1 ώρα' : 'πριν ' + h + ' ώρες';
  }
  function applyFix(lat, lng, acc, source) {
    var pos = { lat: lat, lng: lng, inside: true, source: source, address: null, accuracy: acc || null };
    if (root.KalamariaGeo && typeof root.KalamariaGeo.isInside === 'function') {
      try { pos.inside = !!root.KalamariaGeo.isInside(lat, lng); } catch (e) {}
    }
    set({ pos: pos });
    local.set(LS_POS, { lat: lat, lng: lng, at: Date.now(), acc: acc || null });
    geoSet({ phase: 'ok', at: Date.now(), source: source, accuracy: acc || null, message: '' });
    return pos;
  }
  function useCenter(reason) {
    set({ pos: { lat: CENTER.lat, lng: CENTER.lng, inside: true, source: 'center', address: null } });
    geoSet({ source: 'center', message: reason || '' });
  }
  function stopWatch() {
    if (watchId != null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
  }
  function afterFix() {
    if (KA.transit && KA.transit.refresh) KA.transit.refresh();
    if (KA.city && KA.city.loadTraffic) KA.city.loadTraffic();
    if (KA.services && KA.services.fetchWorkRoute) KA.services.fetchWorkRoute();
  }
  function helpText() {
    var p = state.geo.phase;
    if (p === 'insecure') return 'Η σελίδα δεν είναι σε HTTPS, οπότε ο browser μπλοκάρει την τοποθεσία. Άνοιξε https://kalamaria-info.pages.dev/';
    if (p === 'unavailable') return 'Η συσκευή δεν υποστηρίζει εντοπισμό θέσης.';
    if (p === 'denied') {
      if (isIOS && isStandalone) return 'Ρυθμίσεις → Απόρρητο & Ασφάλεια → Υπηρεσίες τοποθεσίας → η συντόμευση της εφαρμογής → «Κατά τη χρήση». Μετά ξανάνοιξε την εφαρμογή.';
      if (isIOS) return 'Ρυθμίσεις → Safari → Τοποθεσία → «Ερώτηση» ή «Αποδοχή». Επίσης Ρυθμίσεις → Απόρρητο → Υπηρεσίες τοποθεσίας: ενεργές. Μετά ξανάνοιξε τη σελίδα.';
      return 'Πάτα το εικονίδιο δίπλα στη διεύθυνση και επίτρεψε την τοποθεσία. Μετά πάτα «Επανάληψη».';
    }
    if (p === 'timeout') return 'Δεν ήρθε σήμα έγκαιρα. Δοκίμασε κοντά σε παράθυρο ή με ενεργό GPS και πάτα «Επανάληψη».';
    if (p === 'error') return 'Προσωρινό σφάλμα εντοπισμού. Πάτα «Επανάληψη».';
    return '';
  }

  L.request = function () {
    if (locBusy) return Promise.resolve(state.pos);
    if (!root.isSecureContext && location.protocol !== 'https:' && location.hostname !== 'localhost') {
      geoSet({ phase: 'insecure' });
      useCenter('Χωρίς HTTPS δεν επιτρέπεται εντοπισμός.');
      return Promise.resolve(state.pos);
    }
    if (!navigator.geolocation) {
      geoSet({ phase: 'unavailable' });
      useCenter('Η συσκευή δεν υποστηρίζει τοποθεσία.');
      return Promise.resolve(state.pos);
    }
    locBusy = true;
    geoSet({ phase: 'locating', message: '' });

    return new Promise(function (resolve) {
      var done = false;
      var timer = null;
      function finish(pos) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stopWatch();
        locBusy = false;
        resolve(pos);
        afterFix();
      }
      function ok(p) {
        var c = p.coords || {};
        if (typeof c.latitude !== 'number' || typeof c.longitude !== 'number') return;
        finish(applyFix(c.latitude, c.longitude, c.accuracy, 'gps'));
      }
      function fail(err) {
        if (done) return;
        if (err && err.code === 1) {
          done = true; clearTimeout(timer); stopWatch(); locBusy = false;
          geoSet({ phase: 'denied' });
          useCenter('Δεν δόθηκε άδεια τοποθεσίας.');
          resolve(state.pos);
          return;
        }
        if (watchId == null) {
          try {
            watchId = navigator.geolocation.watchPosition(ok, function (e2) {
              if (e2 && e2.code === 1) fail(e2);
            }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
          } catch (e) {}
        }
      }
      timer = setTimeout(function () {
        if (done) return;
        done = true; stopWatch(); locBusy = false;
        var s = savedPos();
        if (s && Date.now() - s.at < 60 * 60 * 1000) {
          applyFix(s.lat, s.lng, s.acc, 'cache');
          geoSet({ phase: 'timeout', message: 'Δεν ήρθε νέο σήμα· δείχνουμε την τελευταία γνωστή θέση.' });
        } else {
          geoSet({ phase: 'timeout' });
          useCenter('Δεν ήρθε σήμα· δείχνουμε στάσεις κοντά στο κέντρο Καλαμαριάς.');
        }
        resolve(state.pos);
      }, isIOS ? 22000 : 14000);
      try {
        navigator.geolocation.getCurrentPosition(ok, fail, {
          enableHighAccuracy: isIOS,
          maximumAge: 60000,
          timeout: isIOS ? 20000 : 12000
        });
      } catch (e) { fail({ code: 2 }); }
    });
  };

  L.useCenter = function () {
    stopWatch();
    geoSet({ phase: 'idle', message: '' });
    useCenter('Επιλέχθηκε το κέντρο Καλαμαριάς.');
    if (KA.transit && KA.transit.refresh) KA.transit.refresh();
    return Promise.resolve(state.pos);
  };

  L.init = function () {
    var s = savedPos();
    if (s && Date.now() - s.at < MAX_AGE_OK) {
      applyFix(s.lat, s.lng, s.acc, 'cache');
      geoSet({ message: 'Τελευταία γνωστή θέση (' + ageText(s.at) + '). Πάτα «Ενημέρωση θέσης» για νέα.' });
    } else {
      useCenter('Δεν υπάρχει θέση. Πάτα «Ενεργοποίηση τοποθεσίας» για στάσεις κοντά σου.');
      geoSet({ phase: 'idle' });
    }
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
        if (p.state === 'denied') { geoSet({ phase: 'denied' }); useCenter('Η άδεια τοποθεσίας είναι μπλοκαρισμένη.'); }
        p.onchange = function () {
          if (p.state === 'denied') { geoSet({ phase: 'denied' }); useCenter('Η άδεια τοποθεσίας είναι μπλοκαρισμένη.'); }
        };
      }).catch(function () {});
    }
    paintLoc();
    return Promise.resolve(state.pos);
  };

  /* Δεν ζητά ποτέ άδεια χωρίς πάτημα — επιστρέφει μόνο ό,τι είναι ήδη γνωστό. */
  function locate() {
    var p = state.pos;
    if (p && p.source === 'gps') return Promise.resolve(p);
    var s = savedPos();
    if (s && Date.now() - s.at < MAX_AGE_OK) return Promise.resolve(applyFix(s.lat, s.lng, s.acc, 'cache'));
    return Promise.resolve(p || CENTER);
  }

  /* ---------- UI τοποθεσίας (με δικά του στυλ, χωρίς αλλαγή CSS αρχείου) ---------- */
  function injectLocStyles() {
    if (document.getElementById('ka-loc-styles')) return;
    var s = document.createElement('style');
    s.id = 'ka-loc-styles';
    s.textContent = [
      '.loc-bar{border:1px solid var(--line);border-left:3px solid var(--t-muted);border-radius:var(--r-md,16px);',
      'background:var(--surface-2);padding:11px 13px;margin:0 0 12px}',
      '.loc-bar.ok{border-left-color:var(--good-text);background:var(--ok-100)}',
      '.loc-bar.warn{border-left-color:var(--warn-text);background:var(--warn-100)}',
      '.loc-bar.bad{border-left-color:var(--bad-text);background:var(--danger-100)}',
      '.loc-bar.wait{border-left-color:var(--info-text);background:var(--info-100)}',
      '.loc-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.loc-dot{width:9px;height:9px;border-radius:50%;background:var(--t-muted);flex:0 0 auto}',
      '.loc-bar.ok .loc-dot{background:var(--good-text)}',
      '.loc-bar.warn .loc-dot{background:var(--warn-text)}',
      '.loc-bar.bad .loc-dot{background:var(--bad-text)}',
      '.loc-bar.wait .loc-dot{background:var(--info-text);animation:ka-pulse 1.4s ease-in-out infinite}',
      '.loc-label{font-size:.78rem;font-weight:800;color:var(--t-strong)}',
      '.loc-acc{font-family:var(--mono);font-size:.64rem;color:var(--t-muted);margin-left:auto}',
      '.loc-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}',
      '.loc-btn{flex:1 1 auto;min-height:40px;border:1px solid var(--line-strong);border-radius:var(--r-pill,999px);',
      'background:var(--surface);color:var(--t-strong);font-weight:800;font-size:.76rem;cursor:pointer;padding:8px 14px}',
      '.loc-btn:active{transform:scale(.97)}',
      '.loc-btn.ghost{background:transparent;color:var(--t-body);font-weight:700}',
      '.loc-note{margin:8px 0 0;font-size:.7rem;line-height:1.5;color:var(--t-body)}',
      '.loc-help{margin-top:8px}',
      '.loc-help>summary{cursor:pointer;font-size:.7rem;font-weight:800;color:var(--t-body);list-style:none}',
      '.loc-help>summary::-webkit-details-marker{display:none}',
      '.loc-help>summary::before{content:"\\25B8  ";font-weight:900}',
      '.loc-help[open]>summary::before{content:"\\25BE  "}',
      '.loc-help p{margin:6px 0 0;font-size:.7rem;line-height:1.55;color:var(--t-body)}',
      '@media (prefers-reduced-motion:reduce){.loc-bar.wait .loc-dot{animation:none}}'
    ].join('');
    document.head.appendChild(s);
  }

  function locBarHtml() {
    var g = state.geo, p = state.pos || {};
    var label, cls, btn;
    if (g.phase === 'locating') { label = 'Εντοπισμός θέσης…'; cls = 'wait'; btn = 'Ακύρωση'; }
    else if (g.phase === 'ok' && p.source === 'gps') { label = 'Θέση ενημερώθηκε ' + ageText(g.at); cls = 'ok'; btn = 'Ενημέρωση θέσης'; }
    else if (g.phase === 'ok' && p.source === 'cache') { label = 'Τελευταία γνωστή θέση ' + ageText(g.at); cls = 'warn'; btn = 'Ενημέρωση θέσης'; }
    else if (g.phase === 'denied') { label = 'Η τοποθεσία είναι μπλοκαρισμένη'; cls = 'bad'; btn = 'Επανάληψη'; }
    else if (g.phase === 'timeout') { label = 'Δεν ήρθε σήμα τοποθεσίας'; cls = 'warn'; btn = 'Επανάληψη'; }
    else if (g.phase === 'insecure') { label = 'Χρειάζεται HTTPS για τοποθεσία'; cls = 'bad'; btn = 'Επανάληψη'; }
    else if (g.phase === 'unavailable') { label = 'Χωρίς υποστήριξη τοποθεσίας'; cls = 'bad'; btn = 'Επανάληψη'; }
    else { label = 'Χωρίς θέση — εμφανίζεται το κέντρο Καλαμαριάς'; cls = 'warn'; btn = 'Ενεργοποίηση τοποθεσίας'; }
    var help = helpText();
    var acc = (g.accuracy && p.source === 'gps') ? '<span class="loc-acc">±' + Math.round(g.accuracy) + ' μ</span>' : '';
    return '<div class="loc-bar ' + cls + '">' +
      '<div class="loc-top"><span class="loc-dot" aria-hidden="true"></span>' +
      '<span class="loc-label">' + esc(label) + '</span>' + acc + '</div>' +
      '<div class="loc-actions">' +
      '<button type="button" class="loc-btn" data-loc="go">' + esc(btn) + '</button>' +
      '<button type="button" class="loc-btn ghost" data-loc="center">Κέντρο Καλαμαριάς</button>' +
      '</div>' +
      (g.message ? '<p class="loc-note">' + esc(g.message) + '</p>' : '') +
      (help ? '<details class="loc-help"><summary>Τι να κάνω</summary><p>' + esc(help) + '</p></details>' : '') +
      '</div>';
  }

  function paintLoc() {
    var host = document.getElementById('view-transit');
    if (!host) return;
    injectLocStyles();
    var slot = document.getElementById('loc-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'loc-slot';
      var card = host.querySelector('.card');
      if (card && card.parentNode) card.parentNode.insertBefore(slot, card);
      else host.appendChild(slot);
    }
    var html = locBarHtml();
    if (slot.getAttribute('data-sig') === html) return;
    slot.setAttribute('data-sig', html);
    slot.innerHTML = html;
    var go = slot.querySelector('[data-loc="go"]');
    if (go) go.addEventListener('click', function () {
      if (state.geo.phase === 'locating') {
        stopWatch(); locBusy = false;
        geoSet({ phase: 'idle' });
        useCenter('Ακυρώθηκε.');
        return;
      }
      L.request();
    });
    var c = slot.querySelector('[data-loc="center"]');
    if (c) c.addEventListener('click', function () { L.useCenter(); });
  }

  sub(function () { paintLoc(); });
  document.addEventListener('DOMContentLoaded', function () { L.init(); });

  state.voice = voiceInfo();

  KA.esc = esc; KA.txt = txt; KA.decodeEntities = decodeEntities;
  KA.safeUrl = safeUrl; KA.safeTel = safeTel; KA.normGr = normGr; KA.normLine = normLine;
  KA.$ = $; KA.$$ = $$; KA.pad2 = pad2; KA.shortName = shortName; KA.reduced = reduced;
  KA.athensParts = athensParts; KA.hhmmAthens = hhmmAthens; KA.formatWhen = formatWhen; KA.ageMin = ageMin;
  KA.distKm = distKm; KA.meters = meters; KA.distText = distText; KA.walkMin = walkMin;
  KA.local = local; KA.state = state; KA.set = set; KA.sub = sub;
  KA.get = get; KA.every = every; KA.stamp = stamp; KA.say = say;
  KA.speak = speak; KA.stopSpeak = stopSpeak; KA.voiceInfo = voiceInfo;
  KA.isSpeaking = function () { return speaking; };
  KA.freshness = freshness; KA.freshnessHtml = freshnessHtml;
  KA.favs = favs; KA.isFav = isFav; KA.toggleFav = toggleFav; KA.locate = locate;
})(window);
