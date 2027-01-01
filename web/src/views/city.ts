// Όψη Πόλη: κίνηση, καιρός, μετρό, νέα, ανακοινώσεις.
import { state } from '../lib/store';
import { athensNow, stampText } from '../lib/time';
import { esc, icon } from '../ui/dom';
import { metroStatus, METRO_STATIONS, weatherIcon, loadTraffic, loadWeather, loadNews, loadNotices } from '../lib/data';
import { loadAirport, airportTab, setAirportTab, airportRows } from '../lib/airport';
import { mapLinkCoords } from './shared';

const HOURS = [['Δευτέρα – Πέμπτη', '05:15 – 00:30'], ['Παρασκευή – Σάββατο', '05:15 – 02:00'], ['Κυριακή', '05:15 – 00:30']];

export function renderCity() {
  const host = document.getElementById('view-city'); if (!host) return;
  const tr = state.traffic; const w = state.weather; const metro = metroStatus(athensNow()); const news = state.news;
  const roads = (tr && tr.roads || []).slice(0, 8);
  const trafficCard = `<section class="card reveal"><div class="card-head"><h3>${icon('road', 18)} Κίνηση</h3><button class="link-btn" data-refresh="traffic">${icon('refresh', 15)} Ανανέωση</button></div>
    <div class="status-line ${tr && tr.ok ? tr.tone : 'medium'}"><b>${esc(tr && tr.ok ? tr.level : 'Μη διαθέσιμο')}</b><span>${tr && tr.ok ? 'μέση ταχύτητα ' + tr.avg + ' χλμ/ώ' : ''}</span></div>
    ${tr && tr.ok ? `<div class="mini-bar big"><i class="g" style="width:${tr.pct.g}%"></i><i class="y" style="width:${tr.pct.y}%"></i><i class="r" style="width:${tr.pct.r}%"></i></div>
      <div class="pct-labels"><span class="g">Ομαλή ${tr.pct.g}%</span><span class="y">Μέτρια ${tr.pct.y}%</span><span class="r">Αυξημένη ${tr.pct.r}%</span></div>
      <ul class="road-list">${roads.map((r: any) => `<li><span>${esc(r.name)}</span><b class="speed ${r.level === 'low' ? 'good' : r.level === 'medium' ? 'medium' : 'bad'}">${r.speed} χλμ/ώ</b></li>`).join('')}</ul>
      <div class="route-times">${tr.routes && tr.routes.center ? `<div class="rt"><span>Προς Κέντρο</span><b>${tr.routes.center.time_min}′</b></div>` : ''}${tr.routes && tr.routes.airport ? `<div class="rt"><span>Προς Αεροδρόμιο</span><b>${tr.routes.airport.time_min}′</b></div>` : ''}</div>` : '<p class="card-foot">Δεν υπάρχουν δεδομένα κίνησης αυτή τη στιγμή.</p>'}
    <p class="card-foot">${tr && tr.ts ? 'ενημ. ' + stampText(tr.ts) + (tr.stale ? ' (παλαιά)' : '') : ''}</p></section>`;

  const ap = state.airport; const apTab = airportTab();
  const flightsCard = `<section class="card reveal"><div class="card-head"><h3>${icon('plane', 18)} Πτήσεις SKG</h3><button class="link-btn" data-refresh="airport">${icon('refresh', 15)} Ανανέωση</button></div>
    <div class="tabs-mini" role="tablist">
      <button class="tab-mini${apTab === 'arrivals' ? ' active' : ''}" data-airport-tab="arrivals" role="tab" aria-selected="${apTab === 'arrivals'}">Αφίξεις</button>
      <button class="tab-mini${apTab === 'departures' ? ' active' : ''}" data-airport-tab="departures" role="tab" aria-selected="${apTab === 'departures'}">Αναχωρήσεις</button>
    </div>
    ${ap && ap.ok ? airportRows(apTab) : '<p class="card-foot">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</p>'}
    <p class="card-foot">Πηγή: skg-airport.gr${ap && ap.ts ? ' · ενημ. ' + stampText(ap.ts) + (ap.stale ? ' (παλαιά)' : '') : ''}</p></section>`;

  const weatherCard = `<section class="card reveal"><div class="card-head"><h3>${icon(weatherIcon(w), 18)} Καιρός</h3><button class="link-btn" data-refresh="weather">${icon('refresh', 15)}</button></div>
    <div class="weather-now big"><span class="w-temp">${w && w.temp != null ? Math.round(w.temp) + '°' : '—'}</span><span class="w-desc">${esc(w && w.desc ? w.desc : 'Μη διαθέσιμο')}</span></div>
    <p class="card-foot">${w && w.humidity != null ? 'Υγρασία ' + w.humidity + '% · Άνεμος ' + Math.round(w.wind || 0) + ' χλμ/ώ' : ''}${w && w.stale ? ' · τελευταία ενημ. ' + stampText(w.ts) : ''}</p></section>`;

  const metroCard = `<section class="card reveal"><div class="card-head"><h3>${icon('metro', 18)} Μετρό Θεσσαλονίκης</h3></div>
    <div class="status-line ${metro.tone}"><b>${esc(metro.headline)}</b><span>${esc(metro.short)}</span></div>
    <p class="card-foot">${esc(metro.detail)}</p>
    <table class="hours-table">${HOURS.map(([d, h]) => `<tr><td>${d}</td><td>${h}</td></tr>`).join('')}</table>
    <div class="station-chips">${METRO_STATIONS.map((s) => `<a class="station-chip" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${encodeURIComponent('Σταθμός Μετρό ' + s + ', Θεσσαλονίκη')}" target="_blank" rel="noopener">${icon('pin', 14)} ${s}</a>`).join('')}</div>
    <p class="card-foot">Συχνότητα ενδεικτικά: κάθε 3′ κεντρικό, κάθε 4,5′ προς Καλαμαριά. <a href="https://www.thessmetro.gr/" target="_blank" rel="noopener">Επίσημη ενημέρωση</a>.</p></section>`;

  const newsCard = `<section class="card reveal"><div class="card-head"><h3>${icon('news', 18)} Νέα Καλαμαριάς</h3><button class="link-btn" data-refresh="news">${icon('refresh', 15)}</button></div>
    ${(news && news.items || []).slice(0, 10).map((n: any) => `<a class="news-card" href="${esc(n.link)}" target="_blank" rel="noopener"><b>${esc(n.title)}</b>${n.summary ? `<span>${esc(n.summary)}</span>` : ''}<small>${esc(news.source || '')}</small></a>`).join('') || '<p class="card-foot">Δεν υπάρχουν πρόσφατα άρθρα.</p>'}
    <div class="news-links">${[['kalamaria.gr', 'Δήμος Καλαμαριάς', 'https://kalamaria.gr'], ['ekalamaria.gr', 'Τοπική ενημέρωση', 'https://ekalamaria.gr'], ['ΟΣΕΘ', 'Αλλαγές δικτύου', 'https://oseth.com.gr/']].map(([n, d, u]) => `<a class="news-link" href="${u}" target="_blank" rel="noopener"><b>${n}</b><small>${d}</small></a>`).join('')}</div></section>`;

  // Τα critical εμφανίζονται ήδη στο alert-banner· εδώ μόνο τα υπόλοιπα, χωρίς διπλότυπα.
  const alerts = (state.alerts || []).filter((a: any) => a.level !== 'critical'); const board = state.notices || [];
  const noticesCard = `<section class="card reveal"><div class="card-head"><h3>${icon('alert', 18)} Ανακοινώσεις & ειδοποιήσεις</h3><button class="link-btn" data-refresh="notices">${icon('refresh', 15)}</button></div>
    ${alerts.length ? alerts.map((a: any) => `<div class="state-block warn"><b>${esc(a.title || a.text)}</b><span>${esc(a.source || '')}</span></div>`).join('') : ''}
    <ul class="board-list">${board.map((n: any) => `<li class="board-item ${n.kind}"><span class="b-ico">${icon(n.kind === 'transit' ? 'bus' : 'road', 15)}</span><div><b>${esc(n.title)}</b><small>${esc(n.source || '')}${n.url ? ` · <a href="${esc(n.url)}" target="_blank" rel="noopener">Άνοιγμα</a>` : ''}</small></div></li>`).join('') || '<li class="card-foot">Δεν υπάρχουν ενεργές ανακοινώσεις.</li>'}</ul></section>`;

  host.innerHTML = `<h2 class="view-title">Πόλη & μεταφορές</h2><div class="card-stack">${trafficCard}${flightsCard}${weatherCard}${metroCard}${noticesCard}${newsCard}</div>`;
}

export function bindCity() {
  const host = document.getElementById('view-city'); if (!host) return;
  host.querySelectorAll('[data-refresh]').forEach((b: any) => b.addEventListener('click', async () => {
    const k = b.dataset.refresh;
    if (k === 'traffic') await loadTraffic();
    if (k === 'weather') await loadWeather();
    if (k === 'news') await loadNews();
    if (k === 'notices') await loadNotices();
    if (k === 'airport') await loadAirport();
    renderCity(); bindCity();
  }));
  host.querySelectorAll('[data-airport-tab]').forEach((b: any) => b.addEventListener('click', () => {
    setAirportTab(b.dataset.airportTab);
    renderCity(); bindCity();
  }));
}
