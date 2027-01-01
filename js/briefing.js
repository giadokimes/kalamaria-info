/* Καλαμαριά-info — js/briefing.js v1
 * Φωνητική ενημέρωση εκκίνησης: ώρα, καιρός + τάση, επόμενο λεωφορείο,
 * χρόνος προς αγαπημένο προορισμό, Περιφερειακός.
 * Αρχές:
 *  - Ό,τι δεν φορτώθηκε έγκαιρα ΠΑΡΑΛΕΙΠΕΤΑΙ — ποτέ δεν επινοείται.
 *  - «Σε N λεπτά» μόνο με ζωντανή τηλεματική· αλλιώς ρητή ένδειξη.
 *  - Αυτόματη εκφώνηση όπου επιτρέπεται· αλλιώς κουμπί (iOS autoplay policy).
 *  - Το ίδιο κείμενο στην κάρτα και στη φωνή — προσβάσιμο και χωρίς ήχο.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;
  var B = KA.briefing = {};

  var busy = false;
  var lastText = '';
  var speakTimer = 0;
  var busPending = false;

  /* ---------- σύνθεση κειμένου (καθαρή συνάρτηση, ελέγξιμη χωρίς DOM) ---------- */
  function degWord(n) { return Math.abs(n) === 1 ? 'βαθμό' : 'βαθμούς'; }
  function minWord(n) { return n === 1 ? 'λεπτό' : 'λεπτά'; }

  function compose(c) {
    var parts = [];
    var greet = c.greeting || 'Καλημέρα!';
    parts.push(c.name ? greet.replace(/!$/, ', ' + c.name + '!') : greet);
    if (c.time) parts.push('Η ώρα στην Καλαμαριά είναι ' + c.time + '.');

    if (c.weather && c.weather.temp != null) {
      var w = c.weather;
      var feel = w.feels != null ? w.feels : w.temp;
      var mood = feel <= 5 ? 'κάνει αρκετό κρύο' :
        feel <= 12 ? 'κάνει λίγη ψύχρα' :
        feel >= 30 ? 'έχει αρκετή ζέστη' : 'ο καιρός είναι ήπιος';
      var s = 'Και ' + mood + ', με θερμοκρασία ' + w.temp + ' ' + degWord(w.temp);
      if (w.humidity != null) s += ' και ' + w.humidity + '% υγρασία';
      parts.push(s + '.');
      if (w.drop >= 2) {
        parts.push(feel <= 12
          ? 'Ντύσου καλά γιατί προβλέπεται να πέσει κι άλλο η θερμοκρασία.'
          : 'Προβλέπεται να πέσει αισθητά η θερμοκρασία τις επόμενες ώρες.');
      } else if (w.rise >= 3) {
        parts.push('Η θερμοκρασία θα ανέβει κι άλλο αργότερα.');
      }
      if (w.rain >= 50) parts.push('Κράτα ομπρέλα, υπάρχει πιθανότητα βροχής τις επόμενες ώρες.');
    }

    if (c.bus && c.bus.stopName) {
      var b = c.bus;
      if (b.live && b.line) {
        var when = b.minutes <= 0
          ? 'Το λεωφορείο γραμμή ' + b.line + ' φτάνει τώρα στη στάση ' + b.stopName
          : 'Σε ' + b.minutes + ' ' + minWord(b.minutes) + ' περνάει το λεωφορείο γραμμή ' + b.line + ' από τη στάση ' + b.stopName;
        if (b.toward) when += ', με κατεύθυνση προς ' + b.toward;
        parts.push(when + '.');
      } else {
        parts.push('Δεν υπάρχει ζωντανή άφιξη λεωφορείου τώρα στη στάση ' + b.stopName + '.');
      }
    }

    if (c.route && c.route.time_min != null) {
      var r = c.route;
      var head = 'Αν προτιμήσεις αυτοκίνητο για ' + r.label + ', ';
      if (r.delay_pct >= 25) {
        parts.push(head + 'θα πρέπει να έχεις υπομονή γιατί ο χρόνος διαδρομής είναι περισσότερο αυξημένος από το συνηθισμένο, περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
      } else if (r.delay_pct >= 10) {
        parts.push(head + 'ο χρόνος διαδρομής είναι κάπως αυξημένος, περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
      } else {
        parts.push(head + 'ο χρόνος διαδρομής είναι φυσιολογικός, περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
      }
    }

    if (c.ring && c.ring.ratio != null) {
      var g = c.ring;
      var tail = g.ratio < 0.35 ? 'είναι σχεδόν μπλοκαρισμένος.' :
        g.ratio < 0.5 ? 'έχει πολύ αυξημένη κίνηση.' :
        g.ratio < 0.8 ? 'έχει αυξημένη κίνηση.' : 'έχει ομαλή ροή.';
      parts.push('Ο Περιφερειακός προς ' + g.dir + ' ' + tail);
    }

    return parts.join(' ');
  }
  B._compose = compose;

  /* ---------- συλλογή δεδομένων ---------- */
  function withDeadline(promise, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } })
        .catch(function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
    });
  }

  function fetchWeather() {
    return KA.get('/api/weather').then(function (r) {
      if (!r.ok || !r.data || !r.data.current) return null;
      var cur = r.data.current;
      var out = {
        temp: Math.round(cur.temperature_2m),
        feels: cur.apparent_temperature != null ? Math.round(cur.apparent_temperature) : null,
        humidity: cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) : null,
        drop: 0, rise: 0, rain: 0
      };
      var h = r.data.hourly;
      if (h && Array.isArray(h.temperature_2m) && h.temperature_2m.length > 1) {
        var next = h.temperature_2m.slice(1, 4);
        var mn = Math.min.apply(null, next), mx = Math.max.apply(null, next);
        out.drop = cur.temperature_2m - mn;
        out.rise = mx - cur.temperature_2m;
      }
      if (h && Array.isArray(h.precipitation_probability) && h.precipitation_probability.length) {
        out.rain = Math.max.apply(null, h.precipitation_probability.slice(0, 4));
      }
      return out;
    });
  }

  function fetchRing(dir) {
    return KA.get('/api/traffic').then(function (r) {
      if (!r.ok || !r.data || !r.data.summary) return null;
      var ds = r.data.summary.details || [];
      var want = 'Περιφερειακος προς ' + dir;
      for (var i = 0; i < ds.length; i++) {
        if (KA.normGr(ds[i].name || '') === KA.normGr(want)) {
          var d = ds[i];
          var ff = Number(d.freeFlowSpeed) || 0;
          var ratio = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio);
          if (!isFinite(ratio)) return null;
          return { dir: dir, ratio: ratio, stale: KA.ageMin(r.data.fetchedAt) > 30 };
        }
      }
      return null;
    });
  }

  function fetchRoute(dest) {
    var p = KA.state.pos;
    return KA.get('/api/route-single?startLat=' + p.lat + '&startLng=' + p.lng +
      '&endLat=' + dest.lat + '&endLng=' + dest.lon).then(function (r) {
      if (!r.ok || !r.data || !r.data.success) return null;
      return { label: dest.label, time_min: r.data.time_min, delay_pct: Number(r.data.delay_pct) || 0 };
    });
  }

  function pickStop() {
    var stops = KA.state.stops || [];
    if (!stops.length) return null;
    var favs = KA.favs();
    for (var f = 0; f < favs.length; f++) {
      for (var i = 0; i < stops.length; i++) {
        if (String(stops[i].stop_code) === String(favs[f])) return stops[i];
      }
    }
    var sel = KA.state.selected;
    for (var j = 0; j < stops.length; j++) {
      if (String(stops[j].stop_code) === String(sel)) return stops[j];
    }
    return stops[0];
  }

  function waitForStops(ms) {
    return new Promise(function (resolve) {
      var waited = 0;
      (function tick() {
        var s = pickStop();
        if (s || waited >= ms) return resolve(s);
        waited += 400;
        setTimeout(tick, 400);
      })();
    });
  }

  function busInfo(s) {
    if (!s) return null;
    var arr = (s.arrivals || []).slice().sort(function (a, b) { return a.minutes - b.minutes; });
    if (s.arrivals_status === 'live' && arr.length) {
      var a = arr[0];
      var toward = a.toward || (a.compass === 'W' ? 'Κέντρο' : a.compass === 'E' ? 'Ανατολικά' : '');
      return { stopName: s.stopName, live: true, line: a.line, minutes: a.minutes, toward: toward };
    }
    return { stopName: s.stopName, live: false };
  }

  function greeting() {
    var h = KA.athensParts().hour;
    if (h >= 5 && h < 12) return 'Καλημέρα!';
    if (h >= 12 && h < 17) return 'Καλό μεσημέρι!';
    if (h >= 17 && h < 21) return 'Καλό απόγευμα!';
    return 'Καλό βράδυ!';
  }

  /* ---------- UI ---------- */
  function setNote(t) {
    var el = document.getElementById('briefing-note');
    if (el) el.textContent = t || '';
  }
  function addNote(t) {
    var el = document.getElementById('briefing-note');
    if (!el) return;
    var cur = el.textContent || '';
    el.textContent = cur ? cur + ' ' + t : t;
  }
  function setSpeakingUI(on) {
    var btn = document.getElementById('btn-briefing-speak');
    var lbl = document.getElementById('btn-briefing-speak-label');
    if (btn) btn.classList.toggle('speaking', on);
    if (lbl) lbl.textContent = on ? 'Σταμάτα' : 'Άκου την ενημέρωση';
  }
  function watchSpeech() {
    clearInterval(speakTimer);
    speakTimer = setInterval(function () {
      var ss = root.speechSynthesis;
      if (!ss || (!ss.speaking && !ss.pending)) {
        clearInterval(speakTimer);
        speakTimer = 0;
        setSpeakingUI(false);
      }
    }, 600);
  }

  function trySpeak(auto) {
    var vi = KA.voiceInfo();
    if (!vi.supported) { addNote('Η συσκευή δεν υποστηρίζει ανάγνωση κειμένου — η ενημέρωση παραμένει ως κείμενο.'); return; }
    if (!vi.greek) { addNote('Δεν βρέθηκε ελληνική φωνή στη συσκευή. Εγκατέστησε ελληνική μηχανή ομιλίας για ακουστική ενημέρωση.'); return; }
    var on = KA.speak(lastText);
    if (!on) { setSpeakingUI(false); return; }
    setSpeakingUI(true);
    watchSpeech();
    if (auto) {
      setTimeout(function () {
        var ss = root.speechSynthesis;
        if (ss && !ss.speaking && !ss.pending) {
          setSpeakingUI(false);
          addNote('Η συσκευή μπλόκαρε την αυτόματη εκφώνηση — πάτα «Άκου την ενημέρωση».');
        }
      }, 1500);
    }
  }

  function render(text, meta) {
    lastText = text;
    var el = document.getElementById('briefing-text');
    if (el) el.textContent = text;
    KA.stamp(document.getElementById('briefing-updated'), new Date().toISOString());
    var notes = [];
    if (meta.missing.length) notes.push('Χωρίς: ' + meta.missing.join(', ') + '.');
    if (meta.ringStale) notes.push('Τα δεδομένα κίνησης είναι παλαιότερα των 30 λεπτών.');
    setNote(notes.join(' '));
  }

  /* ---------- κύκλος ενημέρωσης ---------- */
  B.refresh = function (auto) {
    if (busy) return Promise.resolve();
    busy = true;
    var el = document.getElementById('briefing-text');
    if (el && !lastText) el.textContent = 'Ετοιμάζω την ενημέρωση…';
    var S = KA.settings;
    var dest = S ? S.dest() : { label: 'το Κέντρο', lat: 40.6320, lon: 22.9408, ring: 'Δυτικά' };
    var name = S ? S.name() : '';

    return Promise.all([
      withDeadline(fetchWeather(), 8000),
      withDeadline(fetchRing(dest.ring), 8000),
      withDeadline(fetchRoute(dest), 8000),
      waitForStops(8000)
    ]).then(function (res) {
      var a = KA.athensParts();
      var ctx = {
        name: name,
        greeting: greeting(),
        time: KA.pad2(a.hour) + ':' + KA.pad2(a.minute),
        weather: res[0],
        ring: res[1],
        route: res[2],
        bus: busInfo(res[3])
      };
      var missing = [];
      if (!ctx.weather) missing.push('καιρός');
      if (!ctx.bus) missing.push('αφίξεις λεωφορείων');
      if (!ctx.route) missing.push('χρόνος διαδρομής');
      if (!ctx.ring) missing.push('Περιφερειακός');
      render(compose(ctx), { missing: missing, ringStale: !!(ctx.ring && ctx.ring.stale) });
      busPending = !ctx.bus;
      busy = false;
      if (auto && (!S || S.autoSpeak())) trySpeak(true);
    }).catch(function () {
      busy = false;
      if (el) el.textContent = 'Η ενημέρωση δεν ήταν διαθέσιμη τώρα. Δοκίμασε ξανά σε λίγο.';
    });
  };

  function init() {
    var btn = document.getElementById('btn-briefing-speak');
    if (btn) {
      btn.addEventListener('click', function () {
        var ss = root.speechSynthesis;
        if (ss && (ss.speaking || ss.pending)) {
          KA.stopSpeak();
          setSpeakingUI(false);
          return;
        }
        if (lastText) trySpeak(false);
      });
    }
    var rf = document.getElementById('btn-briefing-refresh');
    if (rf) rf.addEventListener('click', function () { KA.stopSpeak(); setSpeakingUI(false); B.refresh(false); });
    B.refresh(true);
  }
  document.addEventListener('DOMContentLoaded', init);
  /* Αν οι στάσεις άργησαν στην πρώτη ενημέρωση, ξαναφτιάχνεται μόλις έρθουν. */
  KA.sub(function () {
    if (busPending && !busy && (KA.state.stops || []).length) {
      busPending = false;
      B.refresh(false);
    }
  });
})(window);
