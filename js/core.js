/* Καλαμαριά-info — js/core.js v1.1
 * Κοινή στρώση: utilities, ώρα Αθήνας (24h), store, API, scheduler, φωνή, φρεσκάδα.
 *
 * Νέο στη v1.1 — ΕΛΛΗΝΙΚΗ ΦΩΝΗ:
 *   Το speechSynthesis στο Android δανείζεται τη μηχανή TTS του συστήματος.
 *   Το u.lang είναι σύσταση, όχι εντολή: χωρίς ελληνική φωνή η μηχανή διαβάζει
 *   τα ελληνικά με αγγλική φωνητική. Τώρα ελέγχουμε getVoices()/voiceschanged,
 *   δένουμε ΡΗΤΑ ελληνική φωνή, και αν δεν υπάρχει δεν μιλάμε καθόλου.
 */
(function (root) {
  'use strict';

  var KA = root.KA || (root.KA = {});
  KA.version = '3.1';
  KA.api_base = 'https://kalamaria-api.sinoriakos.workers.dev';
  KA.pages_base = 'https://kalamaria-info.pages.dev/';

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

  var local = {
    get: function (k, def) {
      try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); }
      catch (e) { return def; }
    },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  var state = {
    pos: { lat: 40.5816, lng: 22.9517, inside: true, source: 'default', address: null },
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

  /* ---------- φωνή: μόνο με ελληνική μηχανή ---------- */
  var voices = [];
  var speaking = false;
  function refreshVoices() {
    try { voices = (root.speechSynthesis && root.speechSynthesis.getVoices()) || []; }
    catch (e) { voices = []; }
  }
  function greekVoice() {
    for (var i = 0; i < voices.length; i++) {
      var l = String(voices[i].lang || '').toLowerCase();
      if (l.indexOf('el') === 0) return voices[i];
    }
    return null;
  }
  function voiceInfo() {
    if (!('speechSynthesis' in root)) return { supported: false, greek: false, name: null, count: 0 };
    refreshVoices();
    var g = greekVoice();
    return { supported: true, greek: !!g, name: g ? g.name : null, count: voices.length };
  }
  function syncVoice() { set({ voice: voiceInfo() }); }
  function speak(text) {
    var info = voiceInfo();
    if (!info.supported || !info.greek) return false;
    try {
      root.speechSynthesis.cancel();
      if (speaking) { speaking = false; return false; }
      var v = greekVoice();
      if (!v) return false;
      var u = new SpeechSynthesisUtterance(text);
      u.voice = v;
      u.lang = v.lang || 'el-GR';
      u.rate = 0.98;
      u.onend = function () { speaking = false; };
      u.onerror = function () { speaking = false; };
      speaking = true;
      root.speechSynthesis.speak(u);
      return true;
    } catch (e) { speaking = false; return false; }
  }
  function stopSpeak() {
    try { if ('speechSynthesis' in root) root.speechSynthesis.cancel(); } catch (e) {}
    speaking = false;
  }
  if ('speechSynthesis' in root) {
    try { root.speechSynthesis.addEventListener('voiceschanged', syncVoice); } catch (e) {}
    refreshVoices();
    setTimeout(syncVoice, 300);
    setTimeout(syncVoice, 1200);
  }

  var freshPromise = null;
  function freshness() {
    if (!freshPromise) {
      freshPromise = fetch(KA.pages_base + 'data/freshness.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (j) { set({ freshness: j, freshnessState: j.stale ? 'expired' : (j.expiring_soon ? 'soon' : 'ok') }); }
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

  function favs() { return local.get('ka_favs', []) || []; }
  function isFav(code) { return favs().indexOf(String(code)) >= 0; }
  function toggleFav(code) {
    var f = favs(), k = String(code), i = f.indexOf(k);
    if (i >= 0) f.splice(i, 1); else f.unshift(k);
    local.set('ka_favs', f.slice(0, 8));
    return i < 0;
  }

  function locate(opts) {
    opts = opts || {};
    if (root.KalamariaGeo && typeof root.KalamariaGeo.detect === 'function') {
      return root.KalamariaGeo.detect({ address: !!opts.address }).then(function (r) {
        var pos = { lat: r.lat, lng: r.lng, inside: r.inside !== false, source: r.source || 'gps', address: r.address || null };
        set({ pos: pos });
        return pos;
      }).catch(function () { return state.pos; });
    }
    return new Promise(function (resolve) {
      if (!navigator.geolocation) { resolve(state.pos); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        var pos = { lat: p.coords.latitude, lng: p.coords.longitude, inside: true, source: 'gps', address: null };
        set({ pos: pos });
        resolve(pos);
      }, function () { resolve(state.pos); }, { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 });
    });
  }

  state.voice = voiceInfo();

  KA.esc = esc; KA.txt = txt; KA.decodeEntities = decodeEntities;
  KA.safeUrl = safeUrl; KA.safeTel = safeTel; KA.normGr = normGr; KA.normLine = normLine;
  KA.$ = $; KA.$$ = $$; KA.pad2 = pad2; KA.shortName = shortName; KA.reduced = reduced;
  KA.athensParts = athensParts; KA.hhmmAthens = hhmmAthens; KA.formatWhen = formatWhen; KA.ageMin = ageMin;
  KA.distKm = distKm; KA.meters = meters; KA.distText = distText; KA.walkMin = walkMin;
  KA.local = local; KA.state = state; KA.set = set; KA.sub = sub;
  KA.get = get; KA.every = every; KA.stamp = stamp; KA.say = say;
  KA.speak = speak; KA.stopSpeak = stopSpeak; KA.voiceInfo = voiceInfo;
  KA.freshness = freshness; KA.freshnessHtml = freshnessHtml;
  KA.favs = favs; KA.isFav = isFav; KA.toggleFav = toggleFav; KA.locate = locate;
})(window);
