// Όψη ΜΜΜ: στάσεις, ζωντανές ή κατά-πρόγραμμα αφίξεις, γραμμές, φωνή.
import { state, set, local } from '../lib/store';
import { athensNow, humanMin, stampText } from '../lib/time';
import { esc, icon, openModal, toast } from '../ui/dom';
import { currentPos, requestLocation, walkMin, distText, CENTER } from '../lib/geo';
import { localData } from '../lib/api';
import { loadStops, selectedStop, computeNextBus } from '../lib/data';
import { loadIndex, loadTimetable, nextDepartures, indexEntryForDisplay, normLine } from '../lib/gtfs';
import { speak, stopSpeak, voiceInfo, speakCloud, unlockAudio } from '../lib/voice';
import * as prefs from '../lib/prefs';
import { freshnessBanner } from './shared';

let schedArr: any[] = []; let schedLast: number | null = null;

export async function refreshSchedule() {
  const s = selectedStop(); if (!s) { schedArr = []; schedLast = null; return; }
  const now = athensNow(); const merged: any[] = []; let last: number | null = null;
  for (const rt of (s.routes || []).slice(0, 10)) {
    const entry = await indexEntryForDisplay(rt.route_short_name || rt.display || '');
    if (!entry) continue;
    for (const dir of (entry.directions || []).slice(0, 2)) {
      const { next, last: l } = await nextDepartures(entry.file, s.stop_code, dir.direction_id, now, 3);
      if (l != null && (last == null || l > last)) last = l;
      for (const d of next) merged.push({ line: entry.display, toward: dir.toward, minutes: d.abs - now.minutes, hhmm: d.hhmm, plus: d.plus, file: entry.file, dir: dir.direction_id });
    }
  }
  merged.sort((a, b) => a.minutes - b.minutes);
  schedArr = merged.slice(0, 8); schedLast = last;
}

function locBar(): string {
  const g = state.geo || {}; const p = state.pos || {};
  let label = 'Χωρίς θέση — εμφανίζεται το κέντρο Καλαμαριάς', cls = 'warn', btn = 'Ενεργοποίηση τοποθεσίας';
  if (g.phase === 'locating') { label = 'Εντοπισμός θέσης…'; cls = 'wait'; btn = 'Ακύρωση'; }
  else if (g.phase === 'ok' && p.source === 'gps') { label = 'Θέση ενημερώθηκε'; cls = 'ok'; btn = 'Ενημέρωση θέσης'; }
  else if (p.source === 'cache') { label = 'Τελευταία γνωστή θέση'; cls = 'warn'; btn = 'Ενημέρωση θέσης'; }
  else if (g.phase === 'denied') { label = 'Η τοποθεσία είναι μπλοκαρισμένη'; cls = 'bad'; btn = 'Επανάληψη'; }
  else if (g.phase === 'timeout') { label = 'Δεν ήρθε σήμα τοποθεσίας'; cls = 'warn'; btn = 'Επανάληψη'; }
  else if (g.phase === 'insecure') { label = 'Χρειάζεται HTTPS για τοποθεσία'; cls = 'bad'; btn = 'Επανάληψη'; }
  return `<div class="loc-bar ${cls}"><span class="loc-dot"></span><span class="loc-label">${esc(label)}</span>
    <div class="loc-actions"><button class="btn small" data-loc="go">${esc(btn)}</button><button class="btn small ghost" data-loc="center">Κέντρο Καλαμαριάς</button></div></div>`;
}

function chip(s: any, active: boolean): string {
  const fav = (local.get<string[]>('favs', []) || []).includes(String(s.stop_code));
  const mark = s.arrivals_status === 'live' ? '<span class="dot live" title="ζωντανά"></span>' : s.arrivals_status === 'schedule' ? '<span class="dot sched" title="κατά πρόγραμμα"></span>' : '';
  return `<button class="stop-chip${active ? ' active' : ''}" data-code="${esc(s.stop_code)}" aria-pressed="${active}">${fav ? '★ ' : ''}${esc(s.stopName || s.stop_name)}${mark}</button>`;
}

function arrivalRow(a: any, live: boolean): string {
  const soon = a.minutes <= 3 ? ' soon' : '';
  return `<div class="arr-row"><span class="line-badge">${esc(a.line)}</span><div class="arr-dest">${esc(a.toward || 'κυκλική διαδρομή')}</div><span class="arr-min${soon}">${a.minutes}′</span></div>`;
}

export function renderTransit() {
  const host = document.getElementById('view-transit'); if (!host) return;
  const stops = state.stops || []; const s = selectedStop();
  const favs = local.get<string[]>('favs', []);
  const ordered = stops.slice().sort((a: any, b: any) => {
    const fa = favs.includes(String(a.stop_code)) ? 0 : 1, fb = favs.includes(String(b.stop_code)) ? 0 : 1;
    return fa !== fb ? fa - fb : (a.distance || 0) - (b.distance || 0);
  });
  const vi = voiceInfo();
  let arrivalsHtml = '';
  if (!s) arrivalsHtml = `<div class="state-block err"><b>Δεν φορτώθηκαν στάσεις</b><span>Δοκίμασε ανανέωση ή ενεργοποίησε τοποθεσία.</span><button class="btn small" data-retry="1">Ανανέωση</button></div>`;
  else if (s.arrivals_status === 'live' && (s.arrivals || []).length) {
    arrivalsHtml = `<div class="live-tag"><i></i>ΖΩΝΤΑΝΕΣ ΑΦΙΞΕΙΣ</div>` + s.arrivals.slice().sort((a: any, b: any) => a.minutes - b.minutes).map((a: any) => arrivalRow(a, true)).join('');
  } else if (schedArr.length) {
    arrivalsHtml = `<div class="live-tag sched"><i></i>ΚΑΤΑ ΠΡΟΓΡΑΜΜΑ (GTFS)</div>` + schedArr.map((a) => arrivalRow(a, false)).join('');
  } else {
    const nb = state.nextBus;
    const hint = nb && s && nb.stop !== (s.stopName || s.stop_name)
      ? `<div class="state-block warn"><b>Η στάση αυτή δεν έχει υπηρεσία τώρα</b><span>Κοντινότερη αναχώρηση στο δίκτυο: <strong>${esc(nb.line)}</strong> από «${esc(nb.stop)}» σε <strong>${nb.minutes}′</strong>${nb.toward ? ' προς ' + esc(nb.toward) : ''}.</span><button class="btn small" data-go="now">Δες στην Αρχική</button></div>`
      : `<div class="state-block none"><b>Δεν υπάρχει επόμενη αναχώρηση τώρα</b><span>Η εξυπηρέτηση μπορεί να ολοκληρώθηκε για σήμερα.</span></div>`;
    arrivalsHtml = hint;
  }
  const lastHtml = schedLast != null ? `<p class="last-bus">Τελευταία αναχώρηση: <strong>${esc(fmt(schedLast))}</strong> · κατά πρόγραμμα</p>` : '';
  const linesHtml = (s && s.routes || []).slice(0, 12).map((rt: any) => `<button class="line-pill" data-line="${esc(rt.route_short_name || rt.display || '')}">${esc(rt.route_short_name || rt.display || '')}</button>`).join('');

  host.innerHTML = `
    <h2 class="view-title">Λεωφορεία ΟΑΣΘ</h2>
    ${freshnessBanner()}
    ${locBar()}
    <div class="stop-chips">${ordered.map((x: any) => chip(x, s && String(x.stop_code) === String(s.stop_code))).join('')}</div>
    ${s ? `<div class="stop-head"><span class="nm">${esc(s.stopName || s.stop_name)}</span>
        <button class="fav-btn" data-fav="${esc(s.stop_code)}" aria-pressed="${favs.includes(String(s.stop_code))}" aria-label="Αγαπημένη στάση">${favs.includes(String(s.stop_code)) ? '★' : '☆'}</button></div>
      <p class="stop-meta">${s.distance != null ? Math.round(s.distance) + ' μ · ' + walkMin(s.distance) + '′ περπάτημα' : ''}</p>` : ''}
    <section class="card">${arrivalsHtml}${lastHtml}
      <div class="arr-tools">
        <button class="btn small" data-retry="1">${icon('refresh', 15)} Ανανέωση</button>
        <button class="btn small" data-voice="1" ${vi.greek || prefs.cloudVoice() ? '' : 'disabled'}>${icon('voice', 15)} Διάβασέ τις</button>
      </div>
      ${vi.greek ? '' : `<p class="voice-note">Δεν βρέθηκε ελληνική μηχανή ομιλίας στη συσκευή.${prefs.cloudVoice() ? '' : ' <button class="link-btn" data-action="briefing-settings">Ενεργοποίησε «φυσική φωνή (cloud)» στις ρυθμίσεις</button>'}</p>`}
    </section>
    ${s ? `<section class="card"><div class="card-head"><h3>${icon('bus', 18)} Γραμμές στη στάση</h3></div><div class="line-pills">${linesHtml || '<span class="card-foot">—</span>'}</div><p class="card-foot">Πάτα μια γραμμή για πλήρη διαδρομή & ωράριο.</p></section>` : ''}
  `;
}
function fmt(min: number) { const m = ((min % 1440) + 1440) % 1440; const p = (n: number) => (n < 10 ? '0' + n : '' + n); return p(Math.floor(m / 60)) + ':' + p(m % 60); }

export async function openLineModal(display: string) {
  const entry = await indexEntryForDisplay(display);
  const s = selectedStop();
  if (!entry) {
    // Γραμμή χωρίς στατικό ωράριο ΟΣΕΘ (π.χ. διερχόμενη): δείχνουμε ζωντανά + επίσημες πηγές, όχι dead-end.
    const liveRows = ((s && s.arrivals) || []).filter((a: any) => normLine(a.line) === normLine(display));
    openModal('Γραμμή ' + display, `
      <div class="state-block warn"><b>Δεν υπάρχει στατικό ωράριο ΟΣΕΘ για αυτή τη γραμμή</b>
        <span>Η γραμμή ${esc(display)} δεν περιλαμβάνεται στον κατάλογο γραμμών Καλαμαριάς του ΟΣΕΘ. Δες ζωντανές αφίξεις ή την επίσημη ενημέρωση.</span></div>
      ${liveRows.length ? `<div class="live-tag"><i></i>ΖΩΝΤΑΝΕΣ ΑΦΙΞΕΙΣ</div>` + liveRows.map((a: any) => arrivalRow(a, true)).join('') : '<p class="card-foot">Δεν υπάρχει ζωντανή άφιξη τώρα.</p>'}
      <div class="news-links">
        <a class="news-link" href="https://oseth.com.gr/" target="_blank" rel="noopener"><b>ΟΣΕΘ</b><small>Επίσημο δίκτυο & ωράρια</small></a>
        <a class="news-link" href="https://telematics.oasth.gr/" target="_blank" rel="noopener"><b>ΟΑΣΘ Τηλεματική</b><small>Ζωντανές αφίξεις</small></a>
      </div>`);
    return;
  }
  const dirs = entry.directions || [];
  const linesData = (await localData('data/' + entry.file)).data;
  const patterns = (linesData && linesData.patterns) || [];
  let dirIdx = 0;
  if (s && dirs.length > 1) { /* prefer direction containing stop */ const i = dirs.findIndex((d: any) => (patterns.find((p: any) => p.direction_id === d.direction_id) || {}).stops?.some((st: any) => String(st.stop_code) === String(s.stop_code))); if (i >= 0) dirIdx = i; }
  const draw = async (i: number) => {
    const d = dirs[i] || {};
    const pat = patterns.find((p: any) => String(p.direction_id) === String(d.direction_id)) || patterns[0] || {};
    const seq = pat.stops || pat.stop_sequence || [];
    const now = athensNow();
    const { next } = s ? await nextDepartures(entry.file, s.stop_code, d.direction_id, now, 8) : { next: [] };
    const body = `
      <div class="lm-tabs">${dirs.map((dd: any, k: number) => `<button class="tab-mini${k === i ? ' active' : ''}" data-dir="${k}" aria-selected="${k === i}">${esc(dd.toward || dd.headsign || 'Κατεύθυνση ' + (k + 1))}</button>`).join('')}</div>
      <div class="lm-next"><h4>Επόμενες αναχωρήσεις ${s ? 'από ' + esc(s.stopName || s.stop_name) : ''}</h4>
        ${next.length ? `<div class="time-chips">${next.map((t) => `<span class="time-chip${t.plus ? ' plus' : ''}">${esc(t.hhmm)}${t.plus ? ' +1' : ''}</span>`).join('')}</div>` : '<p class="card-foot">Δεν υπάρχουν επόμενες αναχωρήσεις σήμερα.</p>'}
        <p class="card-foot">Στατικό ωράριο ΟΣΕΘ — όχι ζωντανές αφίξεις.</p></div>
      <div class="lm-seq"><h4>Διαδρομή (${seq.length} στάσεις)</h4><ol class="seq-list">${seq.map((st: any) => `<li class="${s && String(st.stop_code) === String(s.stop_code) ? 'here' : ''}">${esc(st.stop_name || st.name || st.stop_code)}</li>`).join('')}</ol></div>`;
    const mb = document.getElementById('modal-body'); if (mb) mb.innerHTML = body;
    mb?.querySelectorAll('[data-dir]').forEach((b: any) => b.addEventListener('click', () => draw(parseInt(b.dataset.dir, 10))));
  };
  openModal('Γραμμή ' + entry.display + ' — ' + (entry.long_name || ''), '<p class="card-foot">Φόρτωση…</p>');
  await draw(dirIdx);
}

export function bindTransit() {
  const host = document.getElementById('view-transit'); if (!host) return;
  host.querySelectorAll('[data-code]').forEach((b: any) => b.addEventListener('click', async () => {
    set({ selected: b.dataset.code }); local.set('stop', b.dataset.code); stopSpeak();
    await refreshSchedule(); await computeNextBus(); renderTransit(); bindTransit();
  }));
  host.querySelectorAll('[data-fav]').forEach((b: any) => b.addEventListener('click', () => {
    const f = local.get<string[]>('favs', []); const c = b.dataset.fav; const i = f.indexOf(c);
    if (i >= 0) f.splice(i, 1); else f.unshift(c); local.set('favs', f.slice(0, 8)); renderTransit(); bindTransit();
  }));
  host.querySelectorAll('[data-line]').forEach((b: any) => b.addEventListener('click', () => openLineModal(b.dataset.line)));
  host.querySelectorAll('[data-retry]').forEach((b: any) => b.addEventListener('click', async () => { await loadStops(); await refreshSchedule(); renderTransit(); bindTransit(); }));
  host.querySelectorAll('[data-loc="go"]').forEach((b: any) => b.addEventListener('click', async () => { await requestLocation(); await loadStops(); await refreshSchedule(); renderTransit(); bindTransit(); }));
  host.querySelectorAll('[data-loc="center"]').forEach((b: any) => b.addEventListener('click', async () => { set({ pos: { ...CENTER, source: 'center' }, geo: { phase: 'idle' } }); await loadStops(); await refreshSchedule(); renderTransit(); bindTransit(); }));
  host.querySelectorAll('[data-voice]').forEach((b: any) => b.addEventListener('click', () => {
    const s = selectedStop(); if (!s) return;
    const rows = (s.arrivals_status === 'live' ? s.arrivals : schedArr).slice(0, 3);
    const text = (s.stopName || s.stop_name) + '. ' + (rows.length ? rows.map((a: any) => 'Γραμμή ' + a.line + ', σε ' + a.minutes + ' λεπτά' + (a.toward ? ', προς ' + a.toward : '')).join('. ') + '.' : 'Δεν υπάρχει επόμενη αναχώρηση τώρα.');
    const cloud = prefs.cloudVoice();
    if (voiceInfo().greek) {
      if (!speak(text)) toast('Δεν βρέθηκε ελληνική φωνή.');
    } else if (cloud) {
      unlockAudio();
      speakCloud(text, cloud).then((ok) => { if (!ok) toast('Η φυσική φωνή δεν ήταν διαθέσιμη — δοκίμασε ξανά.'); });
    } else {
      toast('Δεν βρέθηκε ελληνική φωνή — δες τις ρυθμίσεις ενημέρωσης.');
    }
  }));
}
