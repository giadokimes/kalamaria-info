/* Καλαμαριά-info — js/transit.js v2
 * Λεωφορεία με ταυτότητα στάσης από ΟΣΕΘ (worker v1.17+).
 *
 * Νέο στη v2 — ΖΩΝΤΑΝΕΣ ΤΟΠΙΚΕΣ ΓΡΑΜΜΕΣ:
 *   Οι 06A/06B/07T/04A/04B/04E/04M έχουν live στην τηλεματική ΟΑΣΘ
 *   (επαληθευμένο: αφίξεις «6B» σε ΠΑΛΙΟ ΔΗΜΑΡΧΕΙΟ / ΤΑΧΥΔΡΟΜΕΙΟ).
 *   Εμφανίζονται σε ξεχωριστή ενότητα με επόμενη άφιξη ΚΑΙ ζωντανή θέση
 *   οχήματος από το dedomeno (/api/oasth/nearby), ανά 60" και μόνο όταν
 *   η καρτέλα είναι ορατή — σεβασμός στα όρια των API.
 *
 * Διατηρούνται: επιλογή με κωδικό, αφίξεις πρώτα, διατήρηση προηγούμενων
 * δεδομένων, ρητές καταστάσεις, τελευταία αναχώρηση, φωνή, αγαπημένες.
 */
(function (root) {
  'use strict';

  var KA = root.KA;
  if (!KA) return;

  var T = KA.transit = {};
  var busy = false;
  var lastError = '';
  var localLive = {};
  var localAt = null;
  var renderSig = '';

  var LOCAL_CODES = { '6A': 1, '6B': 1, '7T': 1, '4A': 1, '4B': 1, '4E': 1, '4M': 1 };

  var STREET_BY_DIR = {
    'ιερα μητροπολη ν κρηνησ και καλαμαριασ': { E: 'Χηλής', W: 'Κερασούντος' }
  };

  function nameKey(s) {
    return KA.normGr(s).replace(/\./g, '').replace(/\s+/g, ' ').trim();
  }
  function streetOf(stop) {
    var m = STREET_BY_DIR[nameKey(stop.stopName)];
    var dirs = stop.dirs || [];
    if (m && dirs.length === 1) return m[dirs[0]] || '';
    return '';
  }
  function suffixOf(stop) {
    return streetOf(stop) || stop.label_suffix || '';
  }
  function dirLabel(c) {
    if (c === 'E') return 'Ανατολικά';
    if (c === 'W') return 'Κέντρο';
    if (c === 'C') return 'κυκλική';
    return '—';
  }
  function groupLabel(c) {
    if (c === 'E') return 'Προς Ανατολικά';
    if (c === 'W') return 'Προς Κέντρο';
    if (c === 'C') return 'Κυκλικές διαδρομές';
    return 'Χωρίς κατεύθυνση';
  }
  function selectedStop() {
    var stops = KA.state.stops || [];
    if (!stops.length) return null;
    var code = KA.state.selected;
    for (var i = 0; i < stops.length; i++) {
      if (String(stops[i].stop_code) === String(code)) return stops[i];
    }
    return stops[0];
  }
  function orderStops(stops) {
    var f = KA.favs();
    return stops.slice().sort(function (a, b) {
      var fa = f.indexOf(String(a.stop_code)) >= 0 ? 0 : 1;
      var fb = f.indexOf(String(b.stop_code)) >= 0 ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return (a.distance || 0) - (b.distance || 0);
    });
  }
  function viewActive() {
    var v = document.getElementById('view-transit');
    return !!(v && v.classList.contains('active'));
  }

  /* ---------- HTML ---------- */
  function chipHtml(s, activeCode) {
    var code = String(s.stop_code);
    var active = code === String(activeCode);
    var mark = '';
    if (s.arrivals_status === 'error') mark = '<span class="warn" title="αποτυχία λήψης"></span>';
    else if (s.arrivals_status === 'nocoverage') mark = '<span class="nolive" title="χωρίς ζωντανή κάλυψη"></span>';
    var suf = suffixOf(s);
    var star = KA.isFav(code) ? '★ ' : '';
    return '<button class="stop-chip' + (active ? ' active' : '') + '" data-code="' + KA.esc(code) + '"' +
      ' aria-pressed="' + (active ? 'true' : 'false') + '" title="' + KA.esc(s.stopName) + '">' +
      '<span class="nm">' + KA.esc(star + KA.shortName(s.stopName, 20)) + '</span>' +
      (suf ? '<span class="st">' + KA.esc(suf) + '</span>' : '') + mark +
      '<span class="dir">' + Math.round(s.distance || 0) + 'μ</span></button>';
  }

  function arrivalRow(a) {
    var c = a.compass || '';
    var chip = (c === 'E' || c === 'W' || c === 'C')
      ? '<span class="cmp ' + c + '">' + KA.esc(dirLabel(c)) + '</span>' : '';
    var soon = a.minutes <= 3 ? ' soon' : '';
    var dest = a.toward || (a.circular ? 'κυκλική διαδρομή' : 'Προορισμός άγνωστος');
    return '<div class="arr-row">' +
      '<span class="line-badge">' + KA.esc(a.line || '?') + '</span>' +
      '<div class="arr-dest">' + KA.esc(dest) + chip + '</div>' +
      '<span class="arr-min' + soon + '">' + a.minutes + '′</span></div>';
  }

  function lastBusHtml(s) {
    var last = s.last || {};
    var nd = s.last_next_day || {};
    var keys = Object.keys(last);
    if (!keys.length) return '';
    var parts = keys.map(function (k) {
      var t = last[k];
      if (!t) return '';
      return '<strong>' + KA.esc(t) + (nd[k] ? ' (+1)' : '') + '</strong> ' + KA.esc(dirLabel(k));
    }).filter(Boolean);
    if (!parts.length) return '';
    return '<p class="last-bus">Τελευταία αναχώρηση: ' + parts.join(' · ') +
      ' <span>· κατά πρόγραμμα</span></p>';
  }

  function stateBlock(kind, title, detail, retry) {
    return '<div class="arr-state ' + kind + '"><div><b>' + KA.esc(title) + '</b>' +
      KA.esc(detail) + (retry ? '<br><button class="arr-retry" data-retry="1">Ανανέωση</button>' : '') +
      '</div></div>';
  }

  function arrivalsHtml(s) {
    var st = s.arrivals_status || 'empty';
    if (st === 'error') {
      return stateBlock('err', 'Δεν φορτώθηκαν οι αφίξεις', s.arrivals_note || 'Δοκίμασε ξανά σε λίγο.', true);
    }
    if (st === 'nocoverage') {
      return stateBlock('none', 'Χωρίς ζωντανή κάλυψη',
        'Η στάση δεν έχει αντιστοιχισμένο κωδικό τηλεματικής. Δες την απέναντι στάση.', false) + lastBusHtml(s);
    }
    if (st === 'empty' || !(s.arrivals || []).length) {
      return stateBlock('none', 'Δεν υπάρχει ζωντανή άφιξη τώρα',
        'Δεν δηλώνεται όχημα σε προσέγγιση.', true) + lastBusHtml(s);
    }
    var arr = s.arrivals.slice().sort(function (a, b) { return a.minutes - b.minutes; });
    return '<div class="arr-live-tag"><i></i>ΖΩΝΤΑΝΕΣ ΑΦΙΞΕΙΣ</div>' +
      arr.map(arrivalRow).join('') + lastBusHtml(s);
  }

  function groupsHtml(s) {
    var lines = s.lines || [];
    if (!lines.length) return '';
    var buckets = { W: [], E: [], C: [], U: [] };
    lines.forEach(function (l) {
      var c = l.circular ? 'C' : (l.compass === 'E' || l.compass === 'W' ? l.compass : 'U');
      buckets[c].push(l);
    });
    var order = ['W', 'E', 'C', 'U'].filter(function (k) { return buckets[k].length; });
    if (!order.length) return '';
    return '<div class="dir-groups">' + order.map(function (k) {
      var chips = buckets[k].map(function (l) {
        var sparse = (l.trips != null && l.trips <= 3) ? '<span class="sparse-tag">αραιά</span>' : '';
        return '<span class="sl-chip"><b>' + KA.esc(l.line) + '</b>' +
          KA.esc(KA.shortName(l.toward || '', 26)) + sparse + '</span>';
      }).join('');
      return '<div class="dir-group ' + k + '"><span class="dg-label">' +
        KA.esc(groupLabel(k)) + '</span><span class="dg-lines">' + chips + '</span></div>';
    }).join('') + '</div>';
  }

  function localHtml(s) {
    var lines = (s.lines || []).filter(function (l) { return LOCAL_CODES[KA.normLine(l.line)]; });
    if (!lines.length) return '';
    var seen = {};
    var uniq = [];
    lines.forEach(function (l) {
      var k = KA.normLine(l.line);
      if (seen[k]) return;
      seen[k] = 1;
      uniq.push(l);
    });
    var arr = s.arrivals || [];
    var rows = uniq.map(function (l) {
      var code = KA.normLine(l.line);
      var next = null;
      arr.forEach(function (a) {
        if (KA.normLine(a.line) !== code) return;
        if (next == null || a.minutes < next) next = a.minutes;
      });
      var veh = localLive[code];
      var bits = [];
      if (next != null) bits.push('<b class="ll-next">' + next + '′</b> επόμενη');
      if (veh != null) bits.push('όχημα ' + (veh < 1000 ? veh + ' μ' : (veh / 1000).toFixed(1) + ' χλμ'));
      if (!bits.length) bits.push('κανένα όχημα σε προσέγγιση');
      var name = l.circular ? ('Κυκλική · ' + (l.toward || 'τοπική διαδρομή')) : (l.toward || 'τοπική διαδρομή');
      var sparse = (l.trips != null && l.trips <= 3) ? '<span class="ll-tag">αραιά</span>' : '';
      return '<div class="ll-row">' +
        '<span class="line-badge">' + KA.esc(l.line) + '</span>' +
        '<div class="ll-body"><div class="ll-name">' + KA.esc(KA.shortName(name, 40)) + '</div>' +
        '<div class="ll-meta">' + bits.join(' · ') + '</div></div>' + sparse + '</div>';
    }).join('');
    var stamp = localAt ? '<span class="ll-stamp">θέσεις ' + KA.esc(KA.hhmmAthens(new Date(localAt))) + '</span>' : '';
    return '<div class="local-lines"><div class="ll-head"><i></i>ΤΟΠΙΚΕΣ ΓΡΑΜΜΕΣ · ΖΩΝΤΑΝΑ' + stamp + '</div>' +
      rows + '</div>';
  }

  function twinHtml(s) {
    if (!s.twin) return '';
    var twin = null;
    (KA.state.stops || []).forEach(function (x) {
      if (String(x.stop_code) === String(s.twin)) twin = x;
    });
    var label = twin ? (suffixOf(twin) || KA.shortName(twin.stopName, 22)) : 'η απέναντι στάση';
    var live = twin && twin.arrivals_status === 'live' ? ' (με ζωντανές αφίξεις)' : '';
    return '<p class="twin-hint">Άλλη στάση ίδιου ονόματος: <b>' + KA.esc(label) + '</b>' + KA.esc(live) +
      ' <button class="twin-btn" data-code="' + KA.esc(String(s.twin)) + '">Εναλλαγή</button></p>';
  }

  function render() {
    var host = document.getElementById('oasth-live-content');
    if (!host) return;
    var fresh = document.getElementById('freshness-slot');
    if (fresh) fresh.innerHTML = KA.freshnessHtml();

    var stops = KA.state.stops || [];
    if (!stops.length) {
      host.innerHTML = stateBlock('err', 'Δεν φορτώθηκαν στάσεις',
        lastError || 'Δεν ήταν δυνατή η λήψη από τον ΟΑΣΘ.', true);
      renderSig = '';
      bind(host);
      return;
    }
    var s = selectedStop();
    if (!s) return;
    if (String(KA.state.selected) !== String(s.stop_code)) KA.set({ selected: String(s.stop_code) });

    var sig = JSON.stringify([s.stop_code, s.arrivals, s.arrivals_status, s.fetchedAt, localLive, KA.favs()]);
    if (sig === renderSig) return;
    renderSig = sig;

    var ordered = orderStops(stops);
    var suf = suffixOf(s);
    var walk = KA.walkMin(s.distance || 0);
    var fav = KA.isFav(s.stop_code);

    var head = '<div class="stop-head"><span class="nm">' + KA.esc(s.stopName) +
      (suf ? '<span class="stop-street">' + KA.esc(suf) + '</span>' : '') + '</span>' +
      '<span class="ds">' + Math.round(s.distance || 0) + ' μ · ' + walk + '′ περπάτημα</span></div>';

    var voice = '<button class="voice-btn" data-voice="1" aria-pressed="false">' +
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
      '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>' +
      'Διάβασέ τις</button>';
    var favBtn = '<button class="voice-btn" data-fav="' + KA.esc(String(s.stop_code)) + '" aria-pressed="' +
      (fav ? 'true' : 'false') + '">' + (fav ? '★ Αγαπημένη' : '☆ Αγαπημένη') + '</button>';

    host.innerHTML =
      '<div class="stop-chips">' + ordered.map(function (x) { return chipHtml(x, s.stop_code); }).join('') + '</div>' +
      head + twinHtml(s) + arrivalsHtml(s) + localHtml(s) +
      '<div class="now-actions">' + voice + favBtn + '</div>' +
      groupsHtml(s);

    KA.stamp(document.getElementById('oasth-updated'), s.fetchedAt, { stale: KA.ageMin(s.fetchedAt) > 5 });
    bind(host);
    announce(s);
  }

  function announce(s) {
    var arr = s.arrivals || [];
    if (s.arrivals_status === 'live' && arr.length) {
      var first = arr.slice().sort(function (a, b) { return a.minutes - b.minutes; })[0];
      KA.say(s.stopName + ': ' + first.line + ' σε ' + first.minutes + ' λεπτά' +
        (first.toward ? ', προς ' + first.toward : '') + '.');
    } else if (s.arrivals_status === 'error') {
      KA.say('Προσωρινή αποτυχία λήψης αφίξεων.');
    } else {
      KA.say(s.stopName + ': δεν υπάρχει ζωντανή άφιξη τώρα.');
    }
  }

  function speechText(s) {
    var arr = (s.arrivals || []).slice().sort(function (a, b) { return a.minutes - b.minutes; }).slice(0, 3);
    if (!arr.length) return s.stopName + '. Δεν υπάρχει ζωντανή άφιξη τώρα.';
    return s.stopName + '. ' + arr.map(function (a) {
      return 'Γραμμή ' + a.line + ', σε ' + a.minutes + ' λεπτά' + (a.toward ? ', προς ' + a.toward : '');
    }).join('. ') + '.';
  }

  function bind(host) {
    KA.$$('.stop-chip, .twin-btn', host).forEach(function (b) {
      b.addEventListener('click', function () { T.select(b.dataset.code); });
    });
    KA.$$('[data-retry]', host).forEach(function (b) {
      b.addEventListener('click', function () { T.pollSelected(true); T.loadLocal(); });
    });
    var v = KA.$('[data-voice]', host);
    if (v) {
      v.addEventListener('click', function () {
        var s = selectedStop();
        if (!s) return;
        var on = KA.speak(speechText(s));
        v.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    var f = KA.$('[data-fav]', host);
    if (f) {
      f.addEventListener('click', function () {
        var on = KA.toggleFav(f.dataset.fav);
        f.setAttribute('aria-pressed', on ? 'true' : 'false');
        f.textContent = on ? '★ Αγαπημένη' : '☆ Αγαπημένη';
        renderSig = '';
        render();
      });
    }
  }

  /* ---------- δεδομένα ---------- */
  function loadAll() {
    if (busy) return Promise.resolve();
    busy = true;
    var p = KA.state.pos;
    return KA.get('/api/oasth/live?lat=' + p.lat + '&lng=' + p.lng, { timeout: 14000 })
      .then(function (r) {
        if (r.ok && r.data && Array.isArray(r.data.stops) && r.data.stops.length) {
          lastError = '';
          var sel = KA.state.selected;
          var codes = r.data.stops.map(function (s) { return String(s.stop_code); });
          if (!sel || codes.indexOf(String(sel)) < 0) sel = String(r.data.stops[0].stop_code);
          KA.set({ stops: r.data.stops, selected: sel });
          KA.local.set('ka_stop', sel);
        } else {
          lastError = (r.data && r.data.error) || r.error || 'Άγνωστο σφάλμα';
          if (!(KA.state.stops || []).length) KA.set({ stops: [] });
        }
        renderSig = '';
        render();
      })
      .then(function () { busy = false; })
      .catch(function () { busy = false; renderSig = ''; render(); });
  }

  T.loadLocal = function () {
    if (document.visibilityState === 'hidden' || !viewActive()) return Promise.resolve();
    var p = KA.state.pos;
    return KA.get('/api/oasth/nearby?lat=' + p.lat + '&lng=' + p.lng, { timeout: 9000 })
      .then(function (r) {
        if (!r.ok || !r.data || !Array.isArray(r.data.buses)) return;
        var map = {};
        r.data.buses.forEach(function (b) {
          var code = KA.normLine(b.line);
          if (!LOCAL_CODES[code]) return;
          if (map[code] == null || b.distance_m < map[code]) map[code] = b.distance_m;
        });
        localLive = map;
        localAt = r.data.updatedAt || new Date().toISOString();
        render();
      })
      .catch(function () {});
  };

  T.pollSelected = function (force) {
    var s = selectedStop();
    if (!s) return loadAll();
    if (document.visibilityState === 'hidden') return Promise.resolve();
    if (!force && !viewActive()) return Promise.resolve();
    var p = KA.state.pos;
    return KA.get('/api/oasth/stop?code=' + encodeURIComponent(s.stop_code) + '&lat=' + p.lat + '&lng=' + p.lng,
      { timeout: 10000 }).then(function (r) {
      if (r.ok && r.data && r.data.stop) {
        var stops = (KA.state.stops || []).slice();
        for (var i = 0; i < stops.length; i++) {
          if (String(stops[i].stop_code) === String(s.stop_code)) { stops[i] = r.data.stop; break; }
        }
        KA.set({ stops: stops });
        render();
      }
    });
  };

  T.select = function (code) {
    if (!code) return;
    KA.set({ selected: String(code) });
    KA.local.set('ka_stop', String(code));
    KA.stopSpeak();
    renderSig = '';
    render();
    T.pollSelected(true);
    T.loadLocal();
  };

  T.refresh = function () {
    return loadAll().then(function () { return T.loadLocal(); });
  };

  T.init = function () {
    KA.freshness();
    return KA.locate().then(function () { return loadAll(); }).then(function () {
      T.loadLocal();
      KA.every('transit-selected', 30000, function () { T.pollSelected(false); });
      KA.every('transit-local', 60000, function () { T.loadLocal(); });
    });
  };

  KA.sub(function () {
    if (viewActive()) render();
  });
})(window);
