/* Καλαμαριά-info — js/city.js v1.2
 * Κίνηση, καιρός, «Τώρα», Μετρό, banner κίνησης, ΕΚΤΑΚΤΟ, ειδοποιήσεις.
 * Χρησιμοποιεί την ΥΠΑΡΧΟΥΣΑ alert-card του HTML — καμία παράλληλη υποδομή.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;
  var C = KA.city = {};
  var nowHtml = '';

  var ICO_ROAD = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
  var ICO_TRANSIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/></svg>';
  var ICO_OK = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var ICO_REFRESH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';

  function ratioLevel(d) {
    var ff = Number(d.freeFlowSpeed) || 0;
    var r = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio);
    if (!isFinite(r)) return 'medium';
    if (r >= 0.8) return 'low';
    if (r >= 0.5) return 'medium';
    return 'high';
  }
  function setRoad(id, d, lvl) {
    var el = document.getElementById(id);
    if (!el || !d || d.currentSpeed == null) return;
    el.textContent = Math.round(d.currentSpeed) + ' χλμ/ώ';
    el.className = 'road-speed ' + ({ low: 'good', medium: 'medium', high: 'bad' }[lvl] || 'medium');
  }
  function tagFor(x) {
    var d = (x && typeof x.delay_pct === 'number') ? x.delay_pct : null;
    if (d === null) return { text: '—', cls: 'tag-medium' };
    if (d >= 25) return { text: 'Αυξημένη', cls: 'tag-high' };
    if (d >= 10) return { text: 'Μέτρια', cls: 'tag-medium' };
    return { text: 'Ομαλή', cls: 'tag-low' };
  }
  function setW(id, v) { var e = document.getElementById(id); if (e) e.style.width = v + '%'; }
  function setT(id, v) { var e = document.getElementById(id); if (e) e.textContent = v + '%'; }

  C.loadTraffic = function () {
    var bar = document.getElementById('traffic-bar');
    var btn = document.getElementById('btn-refresh-traffic');
    if (bar) bar.classList.add('loading');
    if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    var p = KA.state.pos;
    return Promise.all([
      KA.get('/api/traffic'),
      KA.get('/api/routes?lat=' + p.lat + '&lng=' + p.lng)
    ]).then(function (res) {
      var tr = res[0], rr = res[1];
      var level = 'Μη διαθέσιμο', tone = 'medium', avg = 0, g = 0, y = 0, r = 0, tot = 0;
      var uSum = 0, uN = 0, iso = null, stale = false;
      if (tr.ok && tr.data && tr.data.summary && Array.isArray(tr.data.summary.details)) {
        var ds = tr.data.summary.details;
        var hc = 0, mc = 0;
        ds.forEach(function (d) {
          var lv = ratioLevel(d);
          tot++;
          if (lv === 'low') g++;
          else if (lv === 'medium') { y++; mc++; }
          else { r++; hc++; }
          if ((Number(d.freeFlowSpeed) || 0) < 70) { uSum += Number(d.currentSpeed) || 0; uN++; }
          var n = KA.normGr(d.name || '');
          if (n.indexOf('πασσαλιδη') >= 0) setRoad('speed-passalidi', d, lv);
          else if (n.indexOf('αντιστασεως') >= 0) setRoad('speed-antistaseos', d, lv);
          else if (n.indexOf('ανδριανουπολεως') >= 0) setRoad('speed-andrianoupoleos', d, lv);
          else if (n.indexOf('ολγας') >= 0) setRoad('speed-olgass', d, lv);
          else if (n.indexOf('γεωργικης') >= 0) setRoad('speed-georgikis', d, lv);
          else if (n.indexOf('περιφερειακος') >= 0 && n.indexOf('δυτικα') >= 0) setRoad('speed-ring-west', d, lv);
          else if (n.indexOf('περιφερειακος') >= 0 && n.indexOf('ανατολικα') >= 0) setRoad('speed-ring-east', d, lv);
        });
        avg = uN ? Math.round(uSum / uN) : (tot ? Math.round(ds.reduce(function (s, d) { return s + (Number(d.currentSpeed) || 0); }, 0) / tot) : 0);
        var ov = hc >= 2 ? 'high' : (hc === 1 || mc >= 2 ? 'medium' : 'low');
        level = ov === 'high' ? 'Αυξημένη κίνηση' : ov === 'medium' ? 'Μέτρια κίνηση' : 'Ομαλή ροή';
        tone = ov === 'high' ? 'bad' : ov === 'medium' ? 'medium' : 'good';
        iso = tr.data.fetchedAt || tr.data.updatedAt || null;
        stale = KA.ageMin(iso) > 30;
        if (stale) { level = 'Παλαιά δεδομένα κίνησης'; tone = 'medium'; }
      }
      var le = document.getElementById('traffic-level-text');
      if (le) { le.textContent = level; le.className = 'level-text ' + tone; }
      var av = document.getElementById('traffic-avg-speed');
      if (av) av.textContent = tot ? avg : '—';
      var gp = tot ? Math.round(g / tot * 100) : 0;
      var yp = tot ? Math.round(y / tot * 100) : 0;
      var rp = tot ? Math.round(r / tot * 100) : 0;
      setW('bar-green', gp); setW('bar-yellow', yp); setW('bar-orange', rp);
      setT('label-green', gp); setT('label-yellow', yp); setT('label-orange', rp);
      var card = KA.$('.traffic-status-card .card-title-row');
      if (card) {
        var st = document.getElementById('traffic-updated');
        if (!st) {
          st = document.createElement('span');
          st.id = 'traffic-updated';
          st.className = 'timestamp';
          card.appendChild(st);
        }
        KA.stamp(st, iso, { stale: stale });
      }
      KA.set({ traffic: tot ? { text: level, tone: tone, avg: avg } : null });

      if (rr.ok && rr.data && Array.isArray(rr.data.routes)) {
        rr.data.routes.forEach(function (x) {
          if (x.error) return;
          var isCenter = /Αριστοτέλους|Κέντρο/.test(x.name);
          var isAir = /Αεροδρόμιο/.test(x.name);
          if (isCenter) {
            var t = document.getElementById('time-center');
            var tg = document.getElementById('tag-center');
            if (t) t.textContent = x.time_min + ' λεπτά';
            if (tg) { var t1 = tagFor(x); tg.textContent = t1.text; tg.className = 'tag ' + t1.cls; }
          }
          if (isAir) {
            var t2 = document.getElementById('time-airport');
            var tg2 = document.getElementById('tag-airport');
            if (t2) t2.textContent = x.time_min + ' λεπτά';
            if (tg2) { var t2 = tagFor(x); tg2.textContent = t2.text; tg2.className = 'tag ' + t2.cls; }
          }
        });
      }
      C.renderNow();
    }).then(function () {
      if (bar) bar.classList.remove('loading');
      if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
    }).catch(function () {
      if (bar) bar.classList.remove('loading');
      if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
    });
  };

  function weatherIcon(code) {
    var sun = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#C98A2B" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
    var cloud = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2" aria-hidden="true"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>';
    var rain = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1273B8" stroke-width="2" aria-hidden="true"><path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/></svg>';
    if (code === 0) return { icon: sun, text: 'Αίθριος' };
    if (code <= 3) return { icon: cloud.replace('#6B7280', '#C98A2B'), text: 'Μερικώς συννεφιασμένο' };
    if (code <= 48) return { icon: cloud, text: 'Ομίχλη' };
    if (code <= 67) return { icon: rain, text: 'Βροχή' };
    if (code <= 77) return { icon: rain.replace('#1273B8', '#9AA5B1'), text: 'Χιόνι' };
    if (code <= 82) return { icon: rain, text: 'Μπόρες' };
    if (code <= 86) return { icon: rain.replace('#1273B8', '#9AA5B1'), text: 'Χιονοπτώσεις' };
    if (code <= 99) return { icon: rain.replace('#1273B8', '#C0392B'), text: 'Καταιγίδα' };
    return { icon: cloud, text: '—' };
  }

  C.loadWeather = function () {
    return KA.get('/api/weather').then(function (r) {
      var c = r.ok && r.data ? r.data.current : null;
      var txtEl = document.getElementById('weather-text');
      if (!c) {
        if (txtEl) txtEl.textContent = 'Μη διαθέσιμο';
        KA.set({ weather: null });
        C.renderNow();
        return;
      }
      var w = weatherIcon(c.weather_code);
      var t = document.getElementById('weather-temp');
      var i = document.getElementById('weather-icon');
      if (t) t.textContent = Math.round(c.temperature_2m) + '°';
      if (i) i.innerHTML = w.icon;
      if (txtEl) txtEl.textContent = w.text;
      var h = document.getElementById('weather-humidity');
      var wd = document.getElementById('weather-wind');
      if (h) h.textContent = c.relative_humidity_2m != null ? c.relative_humidity_2m : '--';
      if (wd) wd.textContent = Math.round(c.wind_speed_10m || 0);
      var meta = KA.$('#weather-card .weather-meta');
      if (meta) {
        var st = document.getElementById('weather-updated');
        if (!st) {
          st = document.createElement('span');
          st.id = 'weather-updated';
          st.className = 'timestamp';
          meta.appendChild(st);
        }
        var wt = String(c.time || '');
        var wm = wt.match(/T(\d{2}:\d{2})/);
        st.textContent = wm ? ('\u03b5\u03bd\u03b7\u03bc. ' + wm[1]) : '\u2014';
        st.classList.remove('stale');
      }
      KA.set({ weather: { temp: Math.round(c.temperature_2m) + '°', text: w.text } });
      C.renderNow();
    });
  };

  C.greeting = function () {
    var h = KA.athensParts().hour;
    var t = 'Καλημέρα!';
    if (h >= 12 && h < 17) t = 'Καλό μεσημέρι!';
    else if (h >= 17 && h < 21) t = 'Καλό απόγευμα!';
    else if (h >= 21 || h < 5) t = 'Καλό βράδυ!';
    var n = KA.settings && KA.settings.name();
    if (n) t = t.replace(/!$/, ', ' + n + '!');
    var el = document.getElementById('greeting-text');
    if (el && el.textContent !== t) el.textContent = t;
  };

  function slotOf(minutes) {
    if (minutes >= 300 && minutes < 720) return 'morning';
    if (minutes >= 720 && minutes < 1020) return 'noon';
    if (minutes >= 1020 && minutes < 1260) return 'evening';
    return 'night';
  }

  C.renderNow = function () {
    var M = root.KalamariaMetro;
    var list = document.getElementById('now-list');
    if (!M || !list) return;
    var a = KA.athensParts();
    var slot = slotOf(a.minutes);
    var label = { morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Βράδυ' }[slot];
    var rows = [];
    var d = M.describe(M.status(a.day, a.minutes));
    rows.push({ k: 'Μετρό', v: d.headline + ', ' + d.short, tone: d.tone });
    if (KA.state.traffic) rows.push({ k: 'Κίνηση', v: KA.state.traffic.text, tone: KA.state.traffic.tone });
    else rows.push({ k: 'Κίνηση', v: 'Μη διαθέσιμο', tone: '' });
    if (KA.state.weather) rows.push({ k: 'Καιρός', v: KA.state.weather.temp + ' · ' + KA.state.weather.text, tone: '' });
    if (slot === 'night') rows.push({ k: 'Εφημερίες', v: 'Φαρμακεία και νοσοκομεία που εφημερεύουν απόψε', tone: '' });
    if (KA.state.pos && KA.state.pos.inside === false) rows.push({ k: 'Θέση', v: 'Βρίσκεσαι εκτός Καλαμαριάς', tone: '' });

    var html = rows.map(function (r) {
      return '<li><span class="k">' + KA.esc(r.k) + '</span><span class="v ' + KA.esc(r.tone || '') + '">' + KA.esc(r.v) + '</span></li>';
    }).join('');
    if (html !== nowHtml) { list.innerHTML = html; nowHtml = html; }

    var lb = document.getElementById('now-label');
    if (lb) lb.textContent = label + ' · ' + KA.pad2(a.hour) + ':' + KA.pad2(a.minute);

    var acts = {
      night: [['Εφημερεύοντα φαρμακεία', 'health', ''], ['Νοσοκομεία', 'health', 'hospitals'], ['Έκτακτη ανάγκη', '', 'emergency']],
      morning: [['Λεωφορεία', 'transit', ''], ['Μετρό', 'metro', '']],
      noon: [['Φαρμακείο τώρα', 'health', ''], ['Λεωφορεία', 'transit', '']],
      evening: [['Λεωφορεία', 'transit', ''], ['Φαρμακείο τώρα', 'health', '']]
    }[slot];
    var ac = document.getElementById('now-actions');
    if (ac) {
      var ah = acts.map(function (x, i) {
        var cls = 'now-action' + (i === 0 ? '' : ' secondary');
        if (x[2] === 'emergency') return '<button class="' + cls + '" data-action="emergency">' + KA.esc(x[0]) + '</button>';
        return '<button class="' + cls + '" data-view="' + KA.esc(x[1]) + '"' +
          (x[2] ? ' data-health="' + KA.esc(x[2]) + '"' : '') + '>' + KA.esc(x[0]) + '</button>';
      }).join('');
      if (ac.innerHTML !== ah) ac.innerHTML = ah;
    }
  };

  C.renderMetro = function () {
    var M = root.KalamariaMetro;
    if (!M) return;
    var a = KA.athensParts();
    var d = M.describe(M.status(a.day, a.minutes));
    var se = document.getElementById('metro-status');
    if (se) se.innerHTML = '<div class="metro-status ' + KA.esc(d.tone) + '"><strong>' + KA.esc(d.headline) + '</strong><span>' + KA.esc(d.detail) + '</span></div>';
    var he = document.getElementById('metro-hours');
    if (he) he.innerHTML = M.HOURS_TABLE.map(function (r) {
      return '<div class="metro-row"><span>' + KA.esc(r[0]) + '</span><strong>' + KA.esc(r[1]) + '</strong></div>';
    }).join('') + '<p class="helper-text">Οι ώρες αφορούν πρώτη και τελευταία αναχώρηση από τους τερματικούς. Στους ενδιάμεσους διαφέρουν λίγα λεπτά.</p>';
    var st = document.getElementById('metro-stations');
    if (st) st.innerHTML = M.STATIONS.map(function (n) {
      return '<a class="metro-station" href="' + KA.esc(M.mapsUrl(n)) + '" target="_blank" rel="noopener">' +
        '<span class="metro-dot"></span><span class="metro-name">' + KA.esc(n) + '</span><small>Οδηγίες περπατήματος</small></a>';
    }).join('');
    var ie = document.getElementById('metro-info');
    if (ie) ie.innerHTML = '<p>Συχνότητα (ενδεικτικά): κάθε ' + KA.esc(M.HEADWAY_MAIN) + '′ στο κεντρικό τμήμα και κάθε ' +
      KA.esc(M.HEADWAY_KALAMARIA) + '′ προς Καλαμαριά.</p>' +
      '<p><a class="inline-link" href="' + KA.esc(M.OFFICIAL_URL) + '" target="_blank" rel="noopener">Επίσημη ενημέρωση Μετρό</a></p>';
  };

  /* ---------- notices / board / ΕΚΤΑΚΤΟ ---------- */

  function renderAlert() {
    var card = document.getElementById('main-alert-card');
    if (!card) return;
    var items = KA.state.alerts || [];
    if (!items.length) { card.hidden = true; return; }
    var a = items[0];
    var crit = a.level !== 'warning';
    card.className = 'card alert-card ' + (crit ? 'critical' : 'warning');
    var t = document.getElementById('alert-title');
    var d = document.getElementById('alert-desc');
    var tm = document.getElementById('alert-time');
    if (t) t.textContent = a.title || '';
    if (d) d.textContent = crit ? 'Επίσημη ανακοίνωση. Έλεγξε πριν μετακινηθείς.' : 'Προσοχή κατά τη μετακίνηση.';
    if (tm) tm.textContent = (a.source || '') + (a.published_at ? ' · ' + KA.formatWhen(a.published_at) : '');
    card.hidden = false;
  }

  function renderBoard() {
    var items = KA.state.board || [];
    var head = '<div class="board-head"><h3>' + ICO_ROAD + '<span>Κίνηση &amp; Μεταφορές</span></h3>' +
      '<button class="refresh-btn" data-action="board-refresh" aria-label="Ανανέωση">' + ICO_REFRESH + '</button></div>';
    var body;
    if (!items.length) {
      body = '<div class="board-clear">' + ICO_OK + ' Ομαλή ροή — κανένα ενεργό συμβάν.</div>';
    } else {
      body = items.map(function (it, i) {
        return '<div class="board-item' + (i >= 3 ? ' board-hidden' : '') + '">' +
          '<span class="board-ico ' + it.kind + '">' + (it.kind === 'transit' ? ICO_TRANSIT : ICO_ROAD) + '</span>' +
          '<div class="board-body"><div class="board-kind ' + it.kind + '">' +
          (it.kind === 'transit' ? 'ΜΜΜ' : 'Οδική κυκλοφορία') + '</div>' +
          '<div class="board-title">' + (it.url
            ? '<a href="' + KA.safeUrl(it.url) + '" target="_blank" rel="noopener">' + KA.txt(it.title) + '</a>'
            : KA.txt(it.title)) + '</div>' +
          '<div class="board-meta">' + KA.esc(it.source || '') + (it.when ? ' · ' + KA.esc(KA.formatWhen(it.when)) : '') + '</div>' +
          '</div></div>';
      }).join('');
      if (items.length > 3) body += '<button class="board-more" data-action="board-more">Περισσότερα (' + (items.length - 3) + ')</button>';
    }
    var html = '<section class="card board-card">' + head + body + '</section>';
    KA.$$('.notice-slot').forEach(function (el) { el.innerHTML = html; el.hidden = false; });
  }

  function badge() {
    var n = (KA.state.alerts || []).length + (KA.state.incidents || []).length + (KA.state.board || []).length;
    var b = document.getElementById('notif-badge');
    if (b) b.hidden = n === 0;
    var btn = document.getElementById('btn-notifications');
    if (btn) btn.setAttribute('aria-label', n ? ('Ειδοποιήσεις, ' + n + ' ενεργές') : 'Ειδοποιήσεις, καμία ενεργή');
  }

  function notifHtml() {
    var out = '';
    var alerts = KA.state.alerts || [];
    var inc = KA.state.incidents || [];
    var board = KA.state.board || [];
    function block(title, arr, kindKey) {
      if (!arr.length) return '';
      return '<h3 class="section-title">' + KA.esc(title) + '</h3><ul class="eq-list" style="margin-bottom:18px">' +
        arr.map(function (a) {
          var t = a.title || a.text || '';
          var when = a.published_at || a.when || null;
          var u = a.url || null;
          return '<li><div class="eq-info"><strong>' + KA.txt(t) + '</strong><br><small>' +
            KA.esc(a.source || (kindKey === 'transit' ? 'ΜΜΜ' : kindKey === 'road' ? 'Οδική κυκλοφορία' : '')) +
            (when ? ' · ' + KA.esc(KA.formatWhen(when)) : '') + '</small>' +
            (u ? '<br><a class="inline-link" href="' + KA.safeUrl(u) + '" target="_blank" rel="noopener">Άνοιγμα</a>' : '') +
            '</div></li>';
        }).join('') + '</ul>';
    }
    out += block('Σημαντικές ανακοινώσεις', alerts, '');
    out += block('Τροχαία στην περιοχή', inc, '');
    out += block('Κίνηση & Μεταφορές', board, '');
    return out || '<div class="empty-state">Δεν υπάρχουν ενεργές ειδοποιήσεις.</div>';
  }

  C.loadNotices = function () {
    var now = Date.now();
    var manual = [], critical = [];
    return fetch('notices.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { notices: [] }; })
      .catch(function () { return { notices: [] }; })
      .then(function (j) {
        var live = (j.notices || []).filter(function (n) {
          return n && n.text && (!n.from || now >= Date.parse(n.from)) && (!n.to || now <= Date.parse(n.to));
        });
        critical = live.filter(function (n) { return n.level === 'critical'; }).map(function (n) {
          return { title: n.text, url: n.url || null, published_at: n.from || null, source: n.source || 'Επίσημη ανακοίνωση', level: 'critical' };
        });
        manual = live.filter(function (n) { return n.category === 'traffic' || n.category === 'transit'; }).map(function (n) {
          return { kind: n.category === 'transit' ? 'transit' : 'road', title: n.text, url: n.url || null, when: n.from || null, source: n.source || 'Επίσημη ανακοίνωση' };
        });
        return Promise.all([KA.get('/api/alerts'), KA.get('/api/traffic/incidents'), KA.get('/api/traffic/board')]);
      })
      .then(function (res) {
        var alerts = critical.concat((res[0].data && res[0].data.alerts) || []);
        var incidents = (res[1].data && res[1].data.incidents) || [];
        var b = res[2].data || {};
        var items = manual.slice();
        (b.transit || []).forEach(function (t) {
          items.push({ kind: 'transit', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' });
        });
        (b.road || []).forEach(function (t) {
          items.push({ kind: 'road', title: t.title, url: t.url, when: t.published_at, source: t.source || 'rthess.gr' });
        });
        items.sort(function (x, y) { return (Date.parse(y.when) || 0) - (Date.parse(x.when) || 0); });
        KA.set({ alerts: alerts, incidents: incidents, board: items });
        renderAlert();
        renderBoard();
        badge();
        var modal = document.getElementById('notifications-modal');
        if (modal && !modal.classList.contains('hidden')) {
          var ct = document.getElementById('notifications-content');
          if (ct) ct.innerHTML = notifHtml();
        }
      });
  };

  C.openNotifications = function () {
    var modal = document.getElementById('notifications-modal');
    var ct = document.getElementById('notifications-content');
    if (!modal || !ct) return;
    ct.innerHTML = notifHtml();
    modal.classList.remove('hidden');
    C.loadNotices();
  };

  root.closeNotifications = function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var m = document.getElementById('notifications-modal');
    if (m) m.classList.add('hidden');
  };

  C.init = function () {
    C.greeting();
    C.renderNow();
    C.renderMetro();
    C.loadTraffic();
    C.loadWeather();
    C.loadNotices();
    KA.every('now', 60000, function () { C.greeting(); C.renderNow(); });
    KA.every('traffic', 300000, C.loadTraffic);
    KA.every('weather', 600000, C.loadWeather);
    KA.every('notices', 300000, C.loadNotices);
  };
})(window);
