// Όψη Υγείας: εφημερίες (ποτέ κενό), νοσοκομεία, έκτακτα.
import { state, set } from '../lib/store';
import { athensNow, addDays, stampText } from '../lib/time';
import { esc, icon, toast } from '../ui/dom';
import { openNowRegular, isHolidayLike } from '../lib/data';
import { mapLinkAddress, mapLinkCoords, telHref } from './shared';
import { distText } from '../lib/geo';

let dirQuery = '';
export function setDirQuery(q: string) { dirQuery = q; }

function pharmCard(x: any, opts: { duty?: boolean; regular?: boolean } = {}): string {
  const hours = x.hours || (opts.regular ? 'Τυπικό ωράριο ΦΣΘ' : '');
  return `<div class="list-item">
    <div class="li-main"><div class="li-title">${esc(x.name)}</div>
      <div class="li-sub">${esc(x.address || '')}${hours ? '<br>' + esc(hours) : ''}</div>
      <div class="li-tags">${opts.duty ? '<span class="tag good">Εφημερεύον</span>' : ''}${opts.regular ? '<span class="tag info">Ανοιχτό τώρα (τυπικό)</span>' : ''}</div>
    </div>
    <div class="li-actions">
      ${x.phone ? `<a class="icon-btn call" href="${telHref(x.phone)}" aria-label="Κλήση ${esc(x.name)}">${icon('phone', 18)}</a>` : ''}
      <a class="icon-btn" href="${x.lat != null ? mapLinkCoords(x.lat, x.lon) : mapLinkAddress(x.address || '', x.name)}" target="_blank" rel="noopener" aria-label="Οδηγίες χάρτη">${icon('pin', 18)}</a>
    </div></div>`;
}

export function renderHealth() {
  const host = document.getElementById('view-health'); if (!host) return;
  const tab = state.healthTab || 'pharmacies';
  const ph = state.pharmacies; const now = athensNow();
  const tabs = `<div class="tabs-mini" role="tablist">
    <button class="tab-mini${tab === 'pharmacies' ? ' active' : ''}" data-health="pharmacies" role="tab" aria-selected="${tab === 'pharmacies'}">Φαρμακεία</button>
    <button class="tab-mini${tab === 'hospitals' ? ' active' : ''}" data-health="hospitals" role="tab" aria-selected="${tab === 'hospitals'}">Νοσοκομεία</button>
    <button class="tab-mini${tab === 'emergency' ? ' active' : ''}" data-health="emergency" role="tab" aria-selected="${tab === 'emergency'}">Έκτακτα</button>
  </div>`;

  let body = '';
  if (tab === 'pharmacies') {
    if (!ph) body = '<p class="loading-text">Φόρτωση εφημεριών…</p>';
    else {
      const holiday = isHolidayLike(now);
      let head = '';
      if (ph.published && ph.dutyToday.length) {
        head = `<div class="status-line good"><b>${ph.dutyToday.length} εφημερεύοντα σήμερα</b><span>${ph.live ? 'ζωντανή πηγή' : 'πρόγραμμα ΦΣΘ'}</span></div>` +
          ph.dutyToday.map((x: any) => pharmCard(x, { duty: true })).join('');
      } else {
        head = `<div class="state-block warn"><b>Δεν υπάρχει δημοσιευμένο πρόγραμμα εφημεριών για σήμερα</b>
          <span>${holiday ? 'Κυριακή/αργία: λειτουργούν μόνο εφημερεύοντα, και το πρόγραμμα δεν έχει αναρτηθεί ακόμη.' : 'Το πρόγραμμα της ημέρας δεν έχει αναρτηθεί ακόμη από τον ΦΣΘ.'} Μέχρι τότε:</span>
          <ul class="guide-list">
            <li>${icon('phone', 15)} Τηλεφώνησε πριν ξεκινήσεις — τα τηλέφωνα είναι παρακάτω.</li>
            <li>${icon('pin', 15)} Δες κοντινές περιοχές με εφημερία: ${ph.nearby.map((a: any) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)} (~${a.km} χλμ)</a>`).join(' · ')}</li>
            <li>${icon('external', 15)} <a href="${esc((ph.meta.source_urls || {}).map || 'https://open247.gr/map/?cat=pharmacies')}" target="_blank" rel="noopener">Ζωντανός χάρτης ανοιχτών φαρμακείων</a> · <a href="${esc((ph.meta.source_urls || {}).association || 'https://www.fsth.gr/')}" target="_blank" rel="noopener">ΦΣΘ (επίσημο)</a></li>
            <li>${icon('alert', 15)} Σε επείγον περιστατικό κάλεσε <a href="tel:166">166</a> ή <a href="tel:112">112</a> — μην περιμένεις φαρμακείο.</li>
          </ul></div>`;
        if (!holiday) {
          const dutyNames0 = new Set((ph.dutyToday || []).map((x: any) => (x.name || '').toUpperCase()));
          const openReg = ph.directory.filter((x: any) => !dutyNames0.has((x.name || '').toUpperCase()) && openNowRegular(ph.regular, now));
          if (openReg.length) head += `<div class="status-line info"><b>Ανοιχτά τώρα κατά τυπικό ωράριο ΦΣΘ</b><span>εκτός εφημερίας — επιβεβαίωσε τηλεφωνικά</span></div>` + openReg.slice(0, 6).map((x: any) => pharmCard(x, { regular: true })).join('');
        }
      }
      const q = dirQuery.trim().toUpperCase();
      // Ο κατάλογος δεν επαναλαμβάνει τα εφημερεύοντα που ήδη εμφανίζονται στην κορυφή.
      const dutyNames = new Set((ph.dutyToday || []).map((x: any) => (x.name || '').toUpperCase()));
      const dir = ph.directory.filter((x: any) => !dutyNames.has((x.name || '').toUpperCase()) && (!q || (x.name || '').toUpperCase().includes(q) || (x.address || '').toUpperCase().includes(q)));
      body = head + `
        <section class="card"><div class="card-head"><h3>${icon('health', 18)} Κατάλογος φαρμακείων Καλαμαριάς</h3><span class="count">${dir.length}</span></div>
          <input class="dir-search" id="dir-search" type="search" placeholder="Αναζήτηση ονόματος ή δρόμου…" value="${esc(dirQuery)}" aria-label="Αναζήτηση φαρμακείου">
          <div class="dir-list">${dir.map((x: any) => pharmCard(x)).join('') || '<p class="card-foot">Δεν βρέθηκε φαρμακείο.</p>'}</div>
          <p class="card-foot">${esc(ph.meta.directory_note || '')}${ph.dutyToday.length ? ' Τα εφημερεύοντα εμφανίζονται στην κορυφή και δεν επαναλαμβάνονται εδώ.' : ''} Πλήρης λίστα: <a href="${esc((ph.meta.source_urls || {}).duty || 'https://open247.gr/efimeries/kalamaria/')}" target="_blank" rel="noopener">open247 / ΦΣΘ</a>.</p>
        </section>`;
    }
  } else if (tab === 'hospitals') {
    const h = state.hospitals;
    // Η εφημερία αλλάζει στις 08:00 Αθήνας· πριν από αυτές ισχύει η χθεσινή.
    const dutyDay = now.minutes < 480 ? addDays(now.dateStr, -1) : now.dateStr;
    const meta = h && h.meta;
    const rosterLine = !h ? '' : meta && meta.date
      ? `<p class="card-foot" style="margin:0 0 12px">Πρόγραμμα εφημεριών για ${esc(meta.date)}${meta.fetched_at ? ' · ενημ. ' + stampText(meta.fetched_at) : ''}${meta.date !== dutyDay ? ' — παλαιότερο της σημερινής εφημερίας' : ''}.</p>`
      : '<p class="card-foot" style="margin:0 0 12px">Η ημερομηνία του προγράμματος εφημεριών είναι άγνωστη (παλαιό αρχείο) — επιβεβαίωσε τηλεφωνικά.</p>';
    body = !h ? '<p class="loading-text">Φόρτωση νοσοκομείων…</p>' :
      rosterLine +
      `<p class="li-sub" style="margin:0 0 12px">Τμήματα που εφημερεύουν σήμερα. Επιβεβαιώστε τηλεφωνικά. Σε έκτακτη ανάγκη 166 ή 112.</p>` +
      (h.list.length ? h.list.map((x: any) => `<div class="list-item"><div class="li-main"><div class="li-title">${esc(x.name)}</div><div class="li-sub">${esc(x.address || '')}<br>${esc((x.specialties || []).join(' · '))}</div></div>
        <div class="li-actions">${x.distance != null && x.distance < 9000 ? `<span class="dist-badge">${distText(x.distance)}</span>` : ''}${x.phone ? `<a class="icon-btn call" href="${telHref(x.phone)}" aria-label="Κλήση">${icon('phone', 18)}</a>` : ''}${x.lat != null ? `<a class="icon-btn" href="${mapLinkCoords(x.lat, x.lon)}" target="_blank" rel="noopener" aria-label="Χάρτης">${icon('pin', 18)}</a>` : ''}</div></div>`).join('')
        : '<div class="state-block none"><b>Δεν βρέθηκαν νοσοκομεία</b><span>Δοκίμασε αργότερα.</span></div>');
  } else {
    body = `<div class="emergency-grid">
      ${[['112', 'Ευρωπαϊκός αριθμός έκτακτης ανάγκης'], ['166', 'ΕΚΑΒ / ασθενοφόρο'], ['100', 'Αστυνομία'], ['199', 'Πυροσβεστική'], ['2107793777', 'Κέντρο Δηλητηριάσεων (24ω)'], ['1566', 'Ραντεβού / πληροφορίες νοσοκομείων (24ω)']].map(([n, l]) => `<a class="em-card" href="tel:${n}"><b>${n}</b><span>${l}</span></a>`).join('')}
    </div><p class="card-foot">Σε επείγον περιστατικό καλέστε αμέσως 112 ή 166.</p>`;
  }

  host.innerHTML = `<h2 class="view-title">Υγεία & εφημερίες</h2>${tabs}<div class="health-body">${body}</div>`;
  const ds = document.getElementById('dir-search');
  if (ds) ds.addEventListener('input', () => { dirQuery = (ds as HTMLInputElement).value; renderHealth(); bindHealth(); const again = document.getElementById('dir-search') as HTMLInputElement; if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); } });
}

export function bindHealth() {
  const host = document.getElementById('view-health'); if (!host) return;
  host.querySelectorAll('[data-health]').forEach((b: any) => b.addEventListener('click', () => { set({ healthTab: b.dataset.health }); renderHealth(); bindHealth(); }));
}
