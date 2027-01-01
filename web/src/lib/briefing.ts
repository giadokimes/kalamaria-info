// ΑΠΟΚΛΕΙΣΤΙΚΑ ΦΩΝΗΤΙΚΗ ενημέρωση μέσω κουμπιού στην όψη «ΤΩΡΑ».
// Προφορικό ύφος (σύντομες προτάσεις, aliases στάσεων, ποικιλία χαιρετισμών),
// προαιρετική φυσική φωνή cloud (Google Chirp3-HD μέσω /api/tts) με fallback στη συσκευή.
// Αρχές: ό,τι δεν φορτώθηκε έγκαιρα ΠΑΡΑΛΕΙΠΕΤΑΙ· «σε N λεπτά» μόνο ζωντανά.
// Το κείμενο υπάρχει αόρατο (sr-only) για αναγνώστες οθόνης. Καμία αυτόματη εκφώνηση.
import { state, set } from './store';
import { api, API_BASE } from './api';
import { athensNow, ageMin, pad, slot, stampText } from './time';
import { normGr, normLine } from './text';
import { voiceInfo, speak, stopSpeak, isSpeaking } from './voice';
import { currentPos } from './geo';
import * as prefs from './prefs';
import { esc, icon, $, openModal } from '../ui/dom';

let busy = false;
let lastText = '';
let note = '';
let updatedTs: number | null = null;
let speakTimer: any = 0;
let audio: HTMLAudioElement | null = null;
let audioUrl: string | null = null;
/* Σιωπηλό WAV για ξεκλείδωμα του Audio element στο iOS μέσα στο πάτημα. */
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const DEFAULT_NOTE = 'Πάτα το κουμπί για να ακούσεις ώρα, καιρό, λεωφορείο και κίνηση.';

/* ---------- ονόματα για το αυτί ---------- */
const STOP_ALIASES: Record<string, string> = {
  'ιερα μητροπολη ν κρηνησ και καλαμαριασ': 'Μητρόπολη',
  'παλιο δημαρχειο': 'Παλιό Δημαρχείο'
};
const TOWARD_ALIASES: Record<string, string> = {
  'τ σ ε α κ μικρασ': 'Μίκρα',
  'σ μ νεασ ελβετιασ': 'Νέα Ελβετία',
  'τ σ ικεα': 'ΙΚΕΑ'
};
function normKey(s: any): string { return normGr(s).replace(/ς/g, 'σ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim(); }
function spokenStop(name: any): string {
  const k = normKey(name);
  if (STOP_ALIASES[k]) return STOP_ALIASES[k];
  return String(name || '').replace(/^Τ\.Σ\.\s*/, '').replace(/^Σ\.Μ\.?\s*/, '');
}
function spokenToward(t: any): string {
  if (!t) return '';
  const k = normKey(t);
  if (TOWARD_ALIASES[k]) return TOWARD_ALIASES[k];
  return String(t).replace(/^Τ\.Σ\.\s*/, '').replace(/^Σ\.Μ\.?\s*/, '');
}

/* ---------- σύνθεση κειμένου (καθαρή συνάρτηση, ελέγξιμη χωρίς DOM) ---------- */
function degWord(n: number): string { return Math.abs(n) === 1 ? 'βαθμό' : 'βαθμούς'; }
function minWord(n: number): string { return n === 1 ? 'λεπτό' : 'λεπτά'; }

export function compose(c: any): string {
  const parts: string[] = [];
  const greet = c.greeting || 'Καλημέρα!';
  parts.push(c.name ? greet.replace(/!$/, ', ' + c.name + '!') : greet);

  const w = c.weather;
  const feel = w && w.feels != null ? w.feels : (w ? w.temp : null);
  let head = c.time ? 'Είναι ' + c.time : '';
  if (w && w.temp != null) {
    const mood = feel <= 5 ? 'και κάνει αρκετό κρύο έξω' :
      feel <= 12 ? 'και έχει λίγο ψύχρα έξω' :
      feel >= 30 ? 'και έχει αρκετή ζέστη έξω' : 'και ο καιρός έξω είναι ήπιος';
    const hum = w.humidity != null ? (w.humidity >= 70 ? 'με αρκετή υγρασία' : 'με ' + w.humidity + '% υγρασία') : '';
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
    const b = c.bus;
    const stop = spokenStop(b.stopName);
    if (b.live && b.line) {
      const toward = spokenToward(b.toward);
      let s = b.minutes <= 0
        ? 'Το ' + b.line + ' φτάνει τώρα στη στάση ' + stop
        : 'Το ' + b.line + ' περνάει σε ' + b.minutes + ' ' + minWord(b.minutes) + ' από τη στάση ' + stop;
      if (toward) s += ', προς ' + toward;
      parts.push(s + '.');
    } else {
      parts.push('Ζωντανή άφιξη δεν υπάρχει τώρα στη στάση ' + stop + '.');
    }
  }

  if (c.route && c.route.time_min != null) {
    const r = c.route;
    const head2 = 'Αν πάρεις το αυτοκίνητο για ' + r.label + ', ';
    if (r.delay_pct >= 25) {
      parts.push(head2 + 'θέλει υπομονή — η κίνηση είναι αρκετά αυξημένη, υπολόγιζε περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
    } else if (r.delay_pct >= 10) {
      parts.push(head2 + 'η κίνηση είναι κάπως αυξημένη — υπολόγιζε περίπου ' + r.time_min + ' ' + minWord(r.time_min) + '.');
    } else {
      parts.push(head2 + 'θα κάνεις περίπου ' + r.time_min + ' ' + minWord(r.time_min) + ' — η κίνηση κυλάει ομαλά.');
    }
  }

  if (c.ring && c.ring.ratio != null) {
    const g = c.ring;
    const tail = g.ratio < 0.35 ? 'είναι σχεδόν μπλοκαρισμένος.' :
      g.ratio < 0.5 ? 'έχει πολύ κίνηση.' :
      g.ratio < 0.8 ? 'έχει αυξημένη κίνηση.' : 'τρέχει κανονικά.';
    parts.push('Και ο Περιφερειακός προς ' + g.dir + ' ' + tail);
  }

  return parts.join(' ');
}

/* ---------- συλλογή δεδομένων ---------- */
function withDeadline(promise: Promise<any>, ms: number): Promise<any> {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, ms);
    promise.then((v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } })
      .catch(() => { if (!done) { done = true; clearTimeout(t); resolve(null); } });
  });
}

const SNOW_CODES: Record<number, number> = { 71: 1, 73: 1, 75: 1, 77: 1, 85: 1, 86: 1 };
function isRainCode(c: number): boolean { return (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95; }

function fetchWeather() {
  return api('/api/weather').then((r) => {
    if (!r.ok || !r.data || !r.data.current) return null;
    const cur = r.data.current;
    const out: any = {
      temp: Math.round(cur.temperature_2m),
      feels: cur.apparent_temperature != null ? Math.round(cur.apparent_temperature) : null,
      humidity: cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) : null,
      drop: 0, rise: 0, rain: 0, snow: false, rainCode: false,
      minNext: null, maxNext: null, hasHourly: false
    };
    const h = r.data.hourly;
    if (h && Array.isArray(h.temperature_2m) && h.temperature_2m.length > 1) {
      const next = h.temperature_2m.slice(1, 4);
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
      const codes = h.weather_code.slice(1, 5);
      const probs = (h && Array.isArray(h.precipitation_probability)) ? h.precipitation_probability.slice(1, 5) : [];
      for (let i = 0; i < codes.length; i++) {
        const p = probs[i] != null ? probs[i] : out.rain;
        if (SNOW_CODES[codes[i]] && p >= 30) out.snow = true;
        if (isRainCode(codes[i])) out.rainCode = true;
      }
    }
    return out;
  });
}

function fetchRing(dir: string) {
  return api('/api/traffic').then((r) => {
    if (!r.ok || !r.data || !r.data.summary) return null;
    const ds = r.data.summary.details || [];
    const want = 'Περιφερειακος προς ' + dir;
    for (let i = 0; i < ds.length; i++) {
      if (normGr(ds[i].name || '') === normGr(want)) {
        const d = ds[i];
        const ff = Number(d.freeFlowSpeed) || 0;
        const ratio = ff > 0 ? (Number(d.currentSpeed) || 0) / ff : Number(d.ratio);
        if (!isFinite(ratio)) return null;
        return { dir: dir, ratio: ratio, stale: ageMin(r.data.fetchedAt) > 30 };
      }
    }
    return null;
  });
}

function fetchRoute(dest: prefs.Dest) {
  if (dest.lat == null || dest.lon == null) return Promise.resolve(null);
  const p = currentPos();
  return api('/api/route-single?startLat=' + p.lat + '&startLng=' + p.lng +
    '&endLat=' + dest.lat + '&endLng=' + dest.lon).then((r) => {
    if (!r.ok || !r.data || !r.data.success) return null;
    return { label: dest.label, time_min: r.data.time_min, delay_pct: Number(r.data.delay_pct) || 0 };
  });
}

function pickStop(): any {
  const stops = state.stops || [];
  if (!stops.length) return null;
  const favs = state.favs || [];
  for (const f of favs) {
    for (const s of stops) if (String(s.stop_code) === String(f)) return s;
  }
  for (const s of stops) if (String(s.stop_code) === String(state.selected)) return s;
  return stops[0];
}
function waitForStops(ms: number): Promise<any> {
  return new Promise((resolve) => {
    let waited = 0;
    (function tick() {
      const s = pickStop();
      if (s || waited >= ms) return resolve(s);
      waited += 400;
      setTimeout(tick, 400);
    })();
  });
}
function busInfo(s: any): any {
  if (!s) return null;
  const arr = (s.arrivals || []).slice().sort((a: any, b: any) => a.minutes - b.minutes);
  if (s.arrivals_status === 'live' && arr.length) {
    const a = arr[0];
    const toward = a.toward || (a.compass === 'W' ? 'Κέντρο' : a.compass === 'E' ? 'Ανατολικά' : '');
    return { stopName: s.stopName, live: true, line: normLine(a.line), minutes: a.minutes, toward: toward };
  }
  return { stopName: s.stopName, live: false };
}

/* Ποικιλία ανά ημέρα ώστε να μη μυρίζει «κονσέρβα». */
const GREETINGS: Record<string, string[]> = {
  morning: ['Καλημέρα!', 'Καλημέρα σου!'],
  noon: ['Καλό μεσημέρι!', 'Καλή συνέχεια!'],
  evening: ['Καλό απόγευμα!', 'Καλό απόγευμα σου!'],
  night: ['Καλό βράδυ!', 'Καλή συνέχεια!']
};
function greeting(): string {
  const arr = GREETINGS[slot(athensNow().minutes)];
  return arr[Math.floor(Date.now() / 86400000) % arr.length];
}

/* ---------- UI ---------- */
function setNote(t: string) {
  note = t || '';
  const el = $('#briefing-note');
  if (el) el.textContent = note || DEFAULT_NOTE;
}
function addNote(t: string) { setNote(note ? note + ' ' + t : t); }
function setBtn(busyState: boolean, speaking: boolean) {
  const btn = $('#btn-briefing-speak');
  if (!btn) return;
  btn.disabled = !!busyState;
  btn.classList.toggle('speaking', !!speaking);
  const lbl = $('#btn-briefing-speak-label');
  if (lbl) lbl.textContent = busyState ? 'Ετοιμάζω την ενημέρωση…' : speaking ? 'Σταμάτα' : 'Άκου την ενημέρωση';
}
function isPlaying(): boolean {
  const ss = 'speechSynthesis' in window ? speechSynthesis : null;
  return isSpeaking() || !!(ss && (ss.speaking || ss.pending)) || !!(audio && !audio.paused && !audio.ended);
}
export function stopAll() {
  stopSpeak();
  if (audio) { try { audio.pause(); } catch (e) {} }
  clearInterval(speakTimer);
  speakTimer = 0;
  busy = false;
  setBtn(false, false);
}
function watchPlayback() {
  clearInterval(speakTimer);
  speakTimer = setInterval(() => {
    if (!isPlaying()) {
      clearInterval(speakTimer);
      speakTimer = 0;
      setBtn(false, false);
    }
  }, 600);
}

/* ---------- εκφώνηση: cloud ή συσκευή ---------- */
function speakDevice(fallbackNote: string) {
  const on = speak(lastText);
  if (!on) {
    setBtn(false, false);
    addNote('Η εκφώνηση δεν ξεκίνησε. Δοκίμασε ξανά.');
    return;
  }
  if (fallbackNote) addNote(fallbackNote);
  setBtn(false, true);
  watchPlayback();
  let started = false;
  const probe = setInterval(() => { if (isPlaying()) { started = true; clearInterval(probe); } }, 150);
  setTimeout(() => {
    clearInterval(probe);
    if (!started && !isPlaying()) {
      setBtn(false, false);
      addNote('Η συσκευή δεν ξεκίνησε την ομιλία — δοκίμασε ξανά.');
    }
  }, 1500);
}

function speakCloud(voiceKey: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  return fetch(API_BASE + '/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: lastText, voice: voiceKey }),
    signal: ctrl.signal
  }).then((r) => {
    clearTimeout(timer);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.blob();
  }).then((blob) => {
    if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) {} }
    audioUrl = URL.createObjectURL(blob);
    (audio as HTMLAudioElement).src = audioUrl;
    return (audio as HTMLAudioElement).play();
  }).then(() => {
    setBtn(false, true);
    watchPlayback();
  }).catch(() => {
    clearTimeout(timer);
    speakDevice('Η φυσική φωνή δεν ήταν διαθέσιμη — ακούγεται η φωνή της συσκευής.');
  });
}

/* ---------- κύκλος: πάτημα → φρέσκα δεδομένα → ομιλία ---------- */
export function play(): Promise<void> {
  if (busy) return Promise.resolve();
  const cloudKey = prefs.cloudVoice();
  const vi = voiceInfo();
  if (!cloudKey && (!vi.supported || !vi.greek)) { voiceNote(); return Promise.resolve(); }
  busy = true;
  setBtn(true, false);
  setNote('');
  /* Ξεκλείδωμα του Audio μέσα στο πάτημα (απαραίτητο σε iOS). */
  if (cloudKey) {
    try {
      if (!audio) audio = new Audio();
      audio.src = SILENT_WAV;
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { audio = null; }
  }
  const dest = prefs.dest();
  const userName = prefs.name();

  return Promise.all([
    withDeadline(fetchWeather(), 8000),
    withDeadline(fetchRing(dest.ring), 8000),
    withDeadline(fetchRoute(dest), 8000),
    waitForStops(8000)
  ]).then((res) => {
    const a = athensNow();
    const ctx: any = {
      name: userName,
      greeting: greeting(),
      time: pad(a.hh) + ':' + pad(a.mm),
      weather: res[0],
      ring: res[1],
      route: res[2],
      bus: busInfo(res[3])
    };
    const missing: string[] = [];
    if (!ctx.weather) missing.push('καιρός');
    if (!ctx.bus) missing.push('αφίξεις λεωφορείων');
    if (!ctx.route) missing.push('χρόνος διαδρομής');
    if (!ctx.ring) missing.push('Περιφερειακός');
    lastText = compose(ctx);
    updatedTs = Date.now();
    const el = $('#briefing-text');
    if (el) el.textContent = lastText;
    const up = $('#briefing-updated');
    if (up) up.textContent = 'ενημ. ' + stampText(updatedTs);
    const notes: string[] = [];
    if (missing.length) notes.push('Χωρίς: ' + missing.join(', ') + '.');
    if (ctx.ring && ctx.ring.stale) notes.push('Τα δεδομένα κίνησης είναι παλαιότερα των 30 λεπτών.');
    setNote(notes.join(' '));
    busy = false;
    if (cloudKey && audio) return speakCloud(cloudKey);
    speakDevice('');
  }).catch(() => {
    busy = false;
    setBtn(false, false);
    setNote('Η ενημέρωση δεν ήταν διαθέσιμη τώρα. Δοκίμασε ξανά σε λίγο.');
  });
}

export function toggle() {
  if (isPlaying()) { stopAll(); return; }
  play();
}

function voiceNote() {
  const vi = voiceInfo();
  const btn = $('#btn-briefing-speak');
  const cloudKey = prefs.cloudVoice();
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

export function init() {
  voiceNote();
  // Οι ρυθμίσεις/φωνή μπορεί να αλλάξουν μετά το boot (voiceschanged, settings).
  setInterval(() => { if (document.visibilityState === 'visible' && !busy && !isPlaying()) voiceNote(); }, 5000);
}

/* ---------- κάρτα στην όψη «ΤΩΡΑ» ---------- */
export function briefingCard(): string {
  const speaking = isPlaying();
  const label = busy ? 'Ετοιμάζω την ενημέρωση…' : speaking ? 'Σταμάτα' : 'Άκου την ενημέρωση';
  return `<section class="card reveal briefing-card">
    <div class="card-head"><h3>${icon('voice', 18)} Η ενημέρωσή σου</h3><button class="link-btn" data-action="briefing-settings">${icon('sliders', 15)} Ρυθμίσεις</button></div>
    <p class="sr-only" id="briefing-text" aria-live="polite">${esc(lastText)}</p>
    <div class="briefing-actions">
      <button type="button" class="btn-briefing${speaking ? ' speaking' : ''}" id="btn-briefing-speak" data-action="briefing"${busy ? ' disabled' : ''}>
        ${icon('voice', 17)}<span id="btn-briefing-speak-label">${label}</span>
      </button>
    </div>
    <p class="briefing-note" id="briefing-note">${esc(note || DEFAULT_NOTE)}</p>
    <p class="card-foot" id="briefing-updated">${updatedTs ? 'ενημ. ' + stampText(updatedTs) : ''}</p>
  </section>`;
}

/* ---------- ρυθμίσεις (μόνο στη συσκευή) ---------- */
export function openSettings() {
  const w = prefs.work();
  const html = `<div class="settings-form">
    <div class="field">
      <label for="work-address-input">Διεύθυνση Εργασίας</label>
      <div class="field-row">
        <input type="text" id="work-address-input" placeholder="π.χ. Τσιμισκή 100" autocomplete="off" value="${esc(w ? w.address : '')}">
        <button id="btn-save-work" type="button" class="btn-small">Αποθήκευση</button>
      </div>
      <p class="helper-text" id="work-address-status"></p>
    </div>
    <div class="field">
      <label for="set-name">Το όνομά σου (για την ενημέρωση)</label>
      <input type="text" id="set-name" placeholder="π.χ. Γιάννης" autocomplete="off" maxlength="40" value="${esc(prefs.name())}">
    </div>
    <div class="field">
      <label for="set-dest">Αγαπημένος προορισμός</label>
      <select id="set-dest">${prefs.DEST_OPTIONS.map(([k, t]) => `<option value="${k}"${prefs.destKey() === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <p class="helper-text">Χρησιμοποιείται στη φωνητική ενημέρωση. Όλα τα στοιχεία μένουν μόνο στη συσκευή σου.</p>
    </div>
    <div class="field">
      <label for="set-voice">Φωνή ενημέρωσης</label>
      <select id="set-voice">${prefs.VOICE_OPTIONS.map(([k, t]) => `<option value="${k}"${(prefs.cloudVoice() || 'device') === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <p class="helper-text">Οι «φυσικές φωνές» είναι πολύ πιο ανθρώπινες, αλλά το κείμενο της ενημέρωσης (μαζί με το όνομά σου, αν το έχεις βάλει) στέλνεται στην Google για σύνθεση ήχου. Αν δεν θέλεις να φεύγει τίποτα, κράτα τη φωνή συσκευής. Σε iPhone η φωνή συσκευής βελτιώνεται πολύ με τις «Βελτιωμένες» ελληνικές φωνές: Ρυθμίσεις → Προσβασιμότητα → Εκφωνούμενο περιεχόμενο → Φωνές → Ελληνικά.</p>
    </div>
  </div>`;
  openModal('Ρυθμίσεις ενημέρωσης', html);
  const nameInp = $('#set-name');
  if (nameInp) nameInp.addEventListener('change', () => { prefs.setName(nameInp.value); set({ prefsTs: Date.now() }); });
  const sel = $('#set-dest');
  if (sel) sel.addEventListener('change', () => { prefs.setDestKey(sel.value); set({ prefsTs: Date.now() }); });
  const cv = $('#set-voice');
  if (cv) cv.addEventListener('change', () => { prefs.setCloudVoice(cv.value); set({ prefsTs: Date.now() }); voiceNote(); });
  const save = $('#btn-save-work');
  if (save) save.addEventListener('click', () => {
    const inp = $('#work-address-input');
    const st = $('#work-address-status');
    const q = (inp && inp.value || '').trim();
    if (!q) return;
    st.textContent = 'Αναζήτηση...';
    const p = currentPos();
    api('/api/geocode?q=' + encodeURIComponent(q) + '&lat=' + p.lat + '&lon=' + p.lng + '&radius=15000').then((r) => {
      if (r.ok && r.data && r.data.success) {
        prefs.setWork({ lat: r.data.lat, lon: r.data.lon, address: r.data.address });
        inp.value = r.data.address;
        st.textContent = 'Αποθηκεύτηκε!';
        set({ prefsTs: Date.now() });
      } else {
        st.textContent = 'Δεν βρέθηκε. Δοκίμασε πιο συγκεκριμένη διεύθυνση.';
      }
    });
  });
}
