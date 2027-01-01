// Όψη «ΤΩΡΑ»: glanceable hero + ενότητες ανά ώρα της ημέρας.
import { state, set } from '../lib/store';
import { athensNow, slot, greeting, humanMin, stampText } from '../lib/time';
import { esc, icon } from '../ui/dom';
import { metroStatus, weatherIcon, selectedStop } from '../lib/data';
import { briefingCard } from '../lib/briefing';
import { freshnessBanner } from './shared';

export function renderNow() {
  const host = document.getElementById('view-now'); if (!host) return;
  const now = athensNow(); const s = slot(now.minutes);
  const nb = state.nextBus; const metro = metroStatus(now); const w = state.weather; const tr = state.traffic;
  const ph = state.pharmacies;

  const selStop = selectedStop();
  const selName = selStop ? (selStop.stopName || selStop.stop_name) : '';
  const altStop = nb && selName && nb.stop !== selName;
  const heroBus = nb
    ? `<div class="hero-bus">
         <div class="hb-count"><span class="hb-num">${nb.minutes <= 0 ? 'Τώρα' : nb.minutes}</span>${nb.minutes <= 0 ? '' : '<span class="hb-unit">λεπτά</span>'}</div>
         <div class="hb-info">
           <div class="hb-line"><span class="line-badge">${esc(nb.line)}</span><span class="hb-toward">${esc(nb.toward || '')}</span></div>
           <div class="hb-stop">${icon('pin', 14)} ${esc(nb.stop || '')}</div>
           ${altStop ? '<div class="hb-alt">Αναχώρηση από άλλη στάση — η επιλεγμένη δεν έχει υπηρεσία τώρα</div>' : ''}
           <div class="hb-tag ${nb.live ? 'live' : 'sched'}">${nb.live ? 'ΖΩΝΤΑΝΗ ΑΦΙΞΗ' : 'ΚΑΤΑ ΠΡΟΓΡΑΜΜΑ' + (nb.hhmm ? ' · ' + esc(nb.hhmm) + (nb.plus ? ' (+1)' : '') : '')}</div>
         </div>
       </div>`
    : `<div class="hero-bus empty"><div class="hb-info"><div class="hb-line"><span class="hb-toward">Δεν υπάρχει επόμενη αναχώρηση τώρα</span></div><div class="hb-stop">Δες τα τελευταία δρομολόγια στην καρτέλα ΜΜΜ.</div></div></div>`;

  const chips = `
    <div class="hero-chips">
      <button class="chip ${metro.tone}" data-go="city">${icon('metro', 16)}<span><b>Μετρό</b> ${esc(metro.headline)}</span></button>
      <button class="chip ${w && w.ok ? 'info' : 'medium'}" data-go="city">${icon(weatherIcon(w), 16)}<span><b>${w && w.temp != null ? Math.round(w.temp) + '°' : '—'}</b> ${esc(w && w.desc ? w.desc : 'καιρός')}</span></button>
      <button class="chip ${tr && tr.ok ? tr.tone : 'medium'}" data-go="city">${icon('road', 16)}<span><b>Κίνηση</b> ${esc(tr && tr.ok ? tr.level : '—')}</span></button>
    </div>`;

  const quick = `
    <div class="quick-grid">
      <button class="qa" data-go="health" data-health="pharmacies">${icon('health', 22)}<span>Φαρμακείο τώρα</span></button>
      <button class="qa" data-go="health" data-health="hospitals">${icon('hospital', 22)}<span>Νοσοκομεία</span></button>
      <button class="qa" data-go="transit">${icon('bus', 22)}<span>Λεωφορεία</span></button>
      <button class="qa" data-go="city">${icon('metro', 22)}<span>Μετρό</span></button>
      <button class="qa danger" data-action="emergency">${icon('phone', 22)}<span>Έκτακτη ανάγκη</span></button>
    </div>`;

  const pharmLine = ph
    ? (ph.published && ph.dutyToday.length
        ? `${ph.dutyToday.length} εφημερεύοντα σήμερα`
        : 'Δεν υπάρχει δημοσιευμένη εφημερία σήμερα — δες εναλλακτικές')
    : 'Φόρτωση εφημεριών…';

  const cards: string[] = [];
  const cardTransit = `<section class="card reveal"><div class="card-head"><h3>${icon('bus', 18)} Επόμενα λεωφορεία</h3><button class="link-btn" data-go="transit">Όλα ${icon('chevron', 14)}</button></div>${heroBus}<p class="card-foot">${esc(state.selected ? '' : '')}${state.stopsLive ? 'Ζωντανή τηλεματική ΟΑΣΘ' : 'Στατικό ωράριο ΟΣΕΘ (GTFS)'}</p></section>`;
  const cardMetro = `<section class="card reveal"><div class="card-head"><h3>${icon('metro', 18)} Μετρό Θεσσαλονίκης</h3><button class="link-btn" data-go="city">Ωράριο ${icon('chevron', 14)}</button></div><div class="status-line ${metro.tone}"><b>${esc(metro.headline)}</b><span>${esc(metro.short)}</span></div><p class="card-foot">${esc(metro.detail)}</p></section>`;
  const cardWeather = `<section class="card reveal"><div class="card-head"><h3>${icon(weatherIcon(w), 18)} Καιρός</h3><button class="link-btn" data-go="city">Λεπτομέρειες ${icon('chevron', 14)}</button></div><div class="weather-now"><span class="w-temp">${w && w.temp != null ? Math.round(w.temp) + '°' : '—'}</span><span class="w-desc">${esc(w && w.desc ? w.desc : 'Μη διαθέσιμο')}</span></div><p class="card-foot">${w && w.humidity != null ? 'Υγρασία ' + w.humidity + '% · Άνεμος ' + Math.round(w.wind || 0) + ' χλμ/ώ' : ''}${w && w.stale ? ' · τελευταία ενημέρωση ' + stampText(w.ts) : ''}</p></section>`;
  const cardTraffic = `<section class="card reveal"><div class="card-head"><h3>${icon('road', 18)} Κίνηση στους δρόμους</h3><button class="link-btn" data-go="city">Δρόμοι ${icon('chevron', 14)}</button></div><div class="status-line ${tr && tr.ok ? tr.tone : 'medium'}"><b>${esc(tr && tr.ok ? tr.level : 'Μη διαθέσιμο')}</b><span>${tr && tr.ok ? 'μέση ταχύτητα ' + tr.avg + ' χλμ/ώ' : ''}</span></div>${tr && tr.ok ? `<div class="mini-bar"><i class="g" style="width:${tr.pct.g}%"></i><i class="y" style="width:${tr.pct.y}%"></i><i class="r" style="width:${tr.pct.r}%"></i></div>` : ''}</section>`;
  const cardHealth = `<section class="card reveal"><div class="card-head"><h3>${icon('health', 18)} Φαρμακεία & υγεία</h3><button class="link-btn" data-go="health">Άνοιγμα ${icon('chevron', 14)}</button></div><div class="status-line ${ph && ph.published && ph.dutyToday.length ? 'good' : 'medium'}"><b>${esc(pharmLine)}</b></div><p class="card-foot">Σε έκτακτη ανάγκη κάλεσε 166 ή 112.</p></section>`;
  const cardNews = `<section class="card reveal"><div class="card-head"><h3>${icon('news', 18)} Νέα Καλαμαριάς</h3><button class="link-btn" data-go="city">Όλα ${icon('chevron', 14)}</button></div>${(state.news && state.news.items || []).slice(0, 2).map((n: any) => `<a class="news-mini" href="${esc(n.link)}" target="_blank" rel="noopener"><b>${esc(n.title)}</b><small>${esc(n.source || '')}</small></a>`).join('') || '<p class="card-foot">Φόρτωση νέων…</p>'}</section>`;

  const order: Record<string, string[]> = {
    morning: [cardTransit, cardWeather, cardTraffic, cardHealth, cardMetro, cardNews],
    noon: [cardHealth, cardTraffic, cardTransit, cardWeather, cardNews, cardMetro],
    evening: [cardTransit, cardHealth, cardTraffic, cardNews, cardMetro, cardWeather],
    night: [cardTransit, cardMetro, cardHealth, cardTraffic, cardNews, cardWeather]
  };
  cards.push(...order[s]);

  const notices = (state.notices || []).slice(0, 3);
  const boardHtml = notices.length ? `<section class="card reveal"><div class="card-head"><h3>${icon('alert', 18)} Σημαντικά σήμερα</h3><button class="link-btn" data-action="alerts">Όλα ${icon('chevron', 14)}</button></div><ul class="board-list">${notices.map((n: any) => `<li class="board-item ${n.kind}"><span class="b-ico">${icon(n.kind === 'transit' ? 'bus' : 'road', 15)}</span><div><b>${esc(n.title)}</b><small>${esc(n.source || '')}</small></div></li>`).join('')}</ul></section>` : '';

  host.innerHTML = `
    <div class="hero reveal">
      <div class="hero-top"><h2>${greeting(s)}</h2><span class="hero-slot">${{ morning: 'Πρωί', noon: 'Μεσημέρι', evening: 'Απόγευμα', night: 'Βράδυ' }[s]} · ${now.hhmm}</span></div>
      <p class="hero-sub">Η Καλαμαριά σου με μια ματιά — επόμενο λεωφορείο, μετρό, καιρός, κίνηση.</p>
      ${heroBus}
      ${chips}
    </div>
    ${briefingCard()}
    ${freshnessBanner()}
    ${quick}
    ${boardHtml}
    <div class="card-stack">${cards.join('')}</div>
    <p class="source-note">Πηγές: ΟΑΣΘ (τηλεματική), ΟΣΕΘ (GTFS), Open-Meteo, TomTom, ΦΣΘ/open247, rthess.gr. Οι ώρες «κατά πρόγραμμα» δεν είναι ζωντανές αφίξεις.</p>
  `;
}
