/* Καλαμαριά-info — js/briefing.js v3
 * ΑΠΟΚΛΕΙΣΤΙΚΑ ΦΩΝΗΤΙΚΗ ενημέρωση μέσω κουμπιού στην αρχική.
 * v3: προφορικό ύφος (σύντομες προτάσεις, aliases στάσεων, ποικιλία χαιρετισμών),
 *     προαιρετική φυσική φωνή cloud (Google Chirp3-HD μέσω /api/tts) με
 *     fallback στη φωνή της συσκευής. Καμία αυτόματη εκφώνηση.
 * Αρχές: ό,τι δεν φορτώθηκε έγκαιρα ΠΑΡΑΛΕΙΠΕΤΑΙ· «σε N λεπτά» μόνο ζωντανά.
 * Το κείμενο υπάρχει αόρατο (sr-only) για αναγνώστες οθόνης.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;
  var B = KA.briefing = {};

  var busy = false;
  var lastText = '';
  var speakTimer = 0;
  var audio = null;
  var audioUrl = null;
  /* Σιωπηλό WAV για ξεκλείδωμα του Audio element στο iOS μέσα στο πάτημα. */
  var SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

  /* ---------- ονόματα για το αυτί ---------- */
  var STOP_ALIASES = {
    'ιερα μητροπολη ν κρηνησ και καλαμαριασ': 'Μητρόπολη',
    'παλιο δημαρχειο': 'Παλιό Δημαρχείο'
  };
  var TOWARD_ALIASES = {
    'τ σ ε α κ μικρασ': 'Μίκρα',
    'σ μ νεασ ελβετιασ': 'Νέα Ελβετία',
    'τ σ ικεα': 'ΙΚΕΑ'
  };
  function normKey(s) { return KA.normGr(s).replace(/ς/g, 'σ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function spokenStop(name) {
    var k = normKey(name);
    if (STOP_ALIASES[k]) return STOP_ALIASES[k];
    return String(name || '').replace(/^Τ\.Σ\.\s*/, '').replace(/^Σ\.Μ\.?\s*/, '');
  }
  function spokenToward(t) {
    if (!t) return '';
    var k = normKey(t);
    if (TOWARD_ALIASES[k]) return TOWARD_ALIASES[k];
    return String(t).replace(/^Τ\.Σ\.\s*/, '').replace(/^Σ\.Μ\.?\s*/, '');
  }

  /* ---------- σύνθεση κειμένου (καθαρή συνάρτηση, ελέγξιμη χωρίς DOM) ---------- */
  function degWord(n) { return Math.abs(n) === 1 ? 'βαθμό' : 'βαθμούς'; }
  function minWord(n) { return n === 1 ? 'λεπτό' : 'λεπτά'; }

  function compose(c) {
    var parts = [];
    var greet = c.greeting || 'Καλημέρα!';
    parts.push(c.name ? greet.replace(/!$/, ', ' + c.name + '!') : greet);

    var w = c.weather;
    var feel = w && w.feels != null ? w.feels : (w ? w.temp : null);
    var head = c.time ? 'Είναι ' + c.time : '';
    if (w && w.temp != null) {
      var mood = feel <= 5 ? 'και κάνει αρκετό κρύο έξω' :
        feel <= 12 ? 'και έχει λίγο ψύχρα έξω' :
        feel >= 30 ? 'και έχει αρκετή ζέστη έξω' : 'και ο καιρός έξω είναι ήπιος';
      var hum = w.humidity != null ? (w.humidity >= 70 ? 'με αρκετή υγρασία' : 'με ' + w.humidity + '% υγρασία') : '';
      head += (head ? ' ' : '') + mood + ' — ' + w.temp + ' ' + degWord(w.temp) + (hum ? ', ' + hum : '');
      if (w.feels != null && Math.abs(w.feels - w.temp) >= 2) head += ', αλλά αισθάνεται σαν ' + w.feels + ' ' + degWord(w.feels);
    }
    if (head) parts.push(head + '.');

    if (w && w.temp != null) {
      if (w.drop >= 2) {
        parts.push(feel <= 12
          ? 'Ντύσου καλά, γιατί τις επόμενες ώρες πέφτει κι άλλο' + (w.minNext != null ? ' — έως τους ' + w.minNext + ' ' + degWord(w.minNext) : '') + '.'
          : 'Τις επόμενες ώρες η θερμοκρασία πέφτει αισθητά.');
      } else if (w.rise >= 3) {
        parts.push('Αργότερα θα ανέβει κι άλλο' + (w.maxNext != null ? ' — έως τους ' + w.maxNext + ' ' + degWord(w.maxNext) : '') + '.');
      } else if (w.hasHourly) {
        parts.push('Τις επόμενες ώρες δεν αλλάζει κάτι.');
      }
      if (w.snow) parts.push('Προσοχή: προβλέπονται χιονοπτώσεις τις επόμενες ώρες.');
      else if (w.rain >= 50 || (w.rainCode && w.rain >= 30)) {
        parts.push('Κράτα ομπρέλα — υπάρχει πιθανότητα βροχής τις επόμενες ώρες.');
      }
    }

    if (c.bus && c.bus.stopName) {
      var b = c.bus;
      var stop = spokenStop(b.stopName);
      if (b.live && b.line) {
        var toward = spokenToward(b.toward);
        var s = b.minutes <= 0
          ? 'Το ' + b.line + ' φτάνει τώρα στη στάση ' + stop
          : 'Το ' + b.line + ' περνάει σε ' + b.minutes + ' ' + minWord(b.minutes) + ' από τη στάση ' + stop;
        if (toward) s += ', προς ' + toward;
        parts.push(s + '.');
      } else {
        parts.push('Ζωντανή άφιξη δεν υπάρχει τώρα στη στάση ' + stop + '.');
      }
    }

    if (c.route && c.route.time_min != null) {
      var r = c.route;
      var head2 = 'Αν πάρεις το αυτοκίνητο για ' + r.label + ', ';
      if (r.delay_pct >= 25) {
        parts.push(head2 + 'θέλει υπομονή — η κίνηση είναι αρκετά αυξημένη, υπολόγιζε περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
      } else if (r.delay_pct >= 10) {
        parts.push(head2 + 'η κίνηση είναι κάπως αυξημένη — υπολόγιζε περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
      } else {
        parts.push(head2 + 'θα κάνεις περίπου ' + r.time_min + ' ' + minWord(r.time_min) + ' — η κίνηση κυλάει ομαλά.');
      }
    }

    if (c.ring && c.ring.ratio != null) {
      var g = c.ring;
      var tail = g.ratio < 0.35 ? 'είναι σχεδόν μπλοκαρισμένος.' :
        g.ratio < 0.5 ? 'έχει πολύ κίνηση.' :
        g.ratio < 0.8 ? 'έχει αυξημένη κίνηση.' : 'τρέχει κανονικά.';
      parts.push('Και ο Περιφερειακός προς ' + g.dir + ' ' + tail);
    }

    return parts.join(' ');
  }
  B._compose = compose;
  B._spokenStop = spokenStop;
  B._spokenToward = spokenToward;

  /* ---------- συλλογή δεδομένων ---------- */
  function withDeadline(promise, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } })
        .catch(function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
    });
  }

  var SNOW_CODES = { 71: 1, 73: 1, 75: 1, 77: 1, 85: 1, 86: 1 };
  function isRainCode(c) { return (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95; }

  function fetchWeather() {
    return KA.get('/api/weather').then(function (r) {
      if (!r.ok || !r.data || !r.data.current) return null;
      var cur = r.data.current;
      var out = {
        temp: Math.round(cur.temperature_2m),
        feels: cur.apparent_temperature != null ? Math.round(cur.apparent_temperature) : null,
        humidity: cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) : null,
        drop: 0, rise: 0, rain: 0, snow: false, rainCode: false,
        minNext: null, maxNext: null, hasHourly: false
      };
      var h = r.data.hourly;
      if (h && Array.isArray(h.temperature_2m) && h.temperature_2m.length > 1) {
        var next = h.temperature_2m.slice(1, 4);
        out.hasHourly = true;
        out.minNext = Math.round(Math.min.apply(null, next));
        out.maxNext = Math.round(Math.max.apply(null, next));
        out.drop = cur.temperature_2m - Math.min.apply(null, next);
        out.rise = Math.max.apply(null, next) - cur.temperature_2m;
      }
      if (h && Array.isArray(h.precipitation_probability) && h.precipitation_probability.length > 1) {
        out.rain = Math.max.apply(null, h.precipitation_probability.slice(1, 5));
      }
      if (h && Array.isArray(h.weather_code)) {
        var codes = h.weather_code.slice(1, 5);
        var probs = (h && Array.isArray(h.precipitation_probability)) ? h.precipitation_probability.slice(1, 5) : [];
        for (var i = 0; i < codes.length; i++) {
          var p = probs[i] != null ? probs[i] : out.rain;
          if (SNOW_CODES[codes[i]] && p >= 30) out.snow = true;
          if (isRainCode(codes[i])) out.rainCode = true;
        }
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
      return { stopName: s.stopName, live: true, line: KA.normLine(a.line), minutes: a.minutes, toward: toward };
    }
    return { stopName: s.stopName, live: false };
  }

  /* Ποικιλία ανά ημέρα ώστε να μη μυρίζει «κονσέρβα». */
  var GREETINGS = {
    morning: ['Καλημέρα!', 'Καλημέρα σου!'],
    noon: ['Καλό μεσημέρι!', 'Καλή συνέχεια!'],
    evening: ['Καλό απόγευμα!', 'Καλό απόγευμα σου!'],
    night: ['Καλό βράδυ!', 'Καλή συνέχεια!']
  };
  function greeting() {
    var a = KA.athensParts();
    var slot = a.hour >= 5 && a.hour < 12 ? 'morning' :
      a.hour >= 12 && a.hour < 17 ? 'noon' :
      a.hour >= 17 && a.hour < 21 ? 'evening' : 'night';
    var day = Math.floor(Date.now() / 86400000);
    var arr = GREETINGS[slot];
    return arr[day % arr.length];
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
  function setBtn(busyState, speaking) {
    var btn = document.getElementById('btn-briefing-speak');
    if (!btn) return;
    btn.disabled = !!busyState;
    btn.classList.toggle('speaking', !!speaking);
    var lbl = document.getElementById('btn-briefing-speak-label');
    if (lbl) lbl.textContent = busyState ? 'Ετοιμάζω την ενημέρωση…' : speaking ? 'Σταμάτα' : 'Άκου την ενημέρωση';
  }
  function isPlaying() {
    var ss = root.speechSynthesis;
    return !!(KA.isSpeaking && KA.isSpeaking()) || !!(ss && (ss.speaking || ss.pending)) ||
      !!(audio && !audio.paused && !audio.ended);
  }
  function stopAll() {
    KA.stopSpeak();
    if (audio) { try { audio.pause(); } catch (e) {} }
    clearInterval(speakTimer);
    speakTimer = 0;
    setBtn(false, false);
  }
  function watchPlayback() {
    clearInterval(speakTimer);
    speakTimer = setInterval(function () {
      if (!isPlaying()) {
        clearInterval(speakTimer);
        speakTimer = 0;
        setBtn(false, false);
      }
    }, 600);
  }

  /* ---------- εκφώνηση: cloud ή συσκευή ---------- */
  function speakDevice(fallbackNote) {
    var on = KA.speak(lastText);
    if (!on) {
      setBtn(false, false);
      addNote('Η εκφώνηση δεν ξεκίνησε. Δοκίμασε ξανά.');
      return;
    }
    if (fallbackNote) addNote(fallbackNote);
    setBtn(false, true);
    watchPlayback();
    var started = false;
    var probe = setInterval(function () { if (isPlaying()) { started = true; clearInterval(probe); } }, 150);
    setTimeout(function () {
      clearInterval(probe);
      if (!started && !isPlaying()) {
        setBtn(false, false);
        addNote('Η συσκευή δεν ξεκίνησε την ομιλία — δοκίμασε ξανά.');
      }
    }, 1500);
  }

  function speakCloud(voiceKey) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 15000);
    return fetch(KA.api_base + '/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: lastText, voice: voiceKey }),
      signal: ctrl.signal
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    }).then(function (blob) {
      if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) {} }
      audioUrl = URL.createObjectURL(blob);
      audio.src = audioUrl;
      return audio.play();
    }).then(function () {
      setBtn(false, true);
      watchPlayback();
    }).catch(function () {
      clearTimeout(timer);
      speakDevice('Η φυσική φωνή δεν ήταν διαθέσιμη — ακούγεται η φωνή της συσκευής.');
    });
  }

  /* ---------- κύκλος: πάτημα → φρέσκα δεδομένα → ομιλία ---------- */
  B.play = function () {
    if (busy) return Promise.resolve();
    var S = KA.settings;
    var cloudKey = S && S.cloudVoice ? S.cloudVoice() : '';
    var vi = KA.voiceInfo();
    if (!cloudKey && (!vi.supported || !vi.greek)) { voiceNote(); return Promise.resolve(); }
    busy = true;
    setBtn(true, false);
    setNote('');
    /* Ξεκλείδωμα του Audio μέσα στο πάτημα (απαραίτητο σε iOS). */
    if (cloudKey) {
      try {
        if (!audio) audio = new Audio();
        audio.src = SILENT_WAV;
        var p = audio.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) { audio = null; }
    }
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
      lastText = compose(ctx);
      var el = document.getElementById('briefing-text');
      if (el) el.textContent = lastText;
      KA.stamp(document.getElementById('briefing-updated'), new Date().toISOString());
      var notes = [];
      if (missing.length) notes.push('Χωρίς: ' + missing.join(', ') + '.');
      if (ctx.ring && ctx.ring.stale) notes.push('Τα δεδομένα κίνησης είναι παλαιότερα των 30 λεπτών.');
      setNote(notes.join(' '));
      busy = false;
      if (cloudKey && audio) return speakCloud(cloudKey);
      speakDevice('');
    }).catch(function () {
      busy = false;
      setBtn(false, false);
      setNote('Η ενημέρωση δεν ήταν διαθέσιμη τώρα. Δοκίμασε ξανά σε λίγο.');
    });
  };

  function voiceNote() {
    var vi = KA.voiceInfo();
    var btn = document.getElementById('btn-briefing-speak');
    var S = KA.settings;
    var cloudKey = S && S.cloudVoice ? S.cloudVoice() : '';
    if (cloudKey) { if (btn) btn.disabled = false; return; }
    if (!vi.supported) {
      if (btn) btn.disabled = true;
      setNote('Η συσκευή δεν υποστηρίζει ανάγνωση κειμένου.');
    } else if (!vi.greek) {
      if (btn) btn.disabled = true;
      setNote('Δεν βρέθηκε ελληνική φωνή στη συσκευή. Εγκατέστησε ελληνική μηχανή ομιλίας ή ενεργοποίησε τη «Φυσική φωνή (cloud)» στις ρυθμίσεις.');
    } else if (btn) {
      btn.disabled = false;
    }
  }

  function init() {
    var btn = document.getElementById('btn-briefing-speak');
    if (btn) {
      btn.addEventListener('click', function () {
        if (isPlaying()) { stopAll(); return; }
        B.play();
      });
    }
    voiceNote();
    if (KA.sub) KA.sub(function () { voiceNote(); });
  }
  document.addEventListener('DOMContentLoaded', init);
})(window);
