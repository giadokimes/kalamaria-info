// Shell: πλοήγηση, ρολόι, προσβασιμότητα, alerts, scheduler, PWA.
import './style.css';
import { state, set, sub, local } from './lib/store';
import { athensNow, stampText } from './lib/time';
import { initPos, requestLocation } from './lib/geo';
import { icon, $, $$, openModal, closeModal, trapFocus, toast } from './ui/dom';
import { openSearch, closeSearch, bindSearch } from './ui/search';
import { renderNow } from './views/now';
import { renderTransit, bindTransit, refreshSchedule, openLineModal } from './views/transit';
import { renderHealth, bindHealth, setDirQuery } from './views/health';
import { renderCity, bindCity } from './views/city';
import { loadFreshness } from './views/shared';
import { loadStops, computeNextBus, loadWeather, loadTraffic, loadNotices, loadPharmacies, loadHospitals, loadNews, metroStatus } from './lib/data';
import { loadAirport } from './lib/airport';
import { toggle as briefingToggle, openSettings as openBriefingSettings, stopAll as briefingStop, init as briefingInit } from './lib/briefing';
import { stopSpeak } from './lib/voice';

let current = 'now';
let renderQueued = false;

function applyPrefs() {
  document.documentElement.classList.toggle('text-large', !!state.textLarge);
  document.documentElement.classList.toggle('high-contrast', !!state.highContrast);
  const t = $('#btn-textsize'); if (t) t.setAttribute('aria-pressed', String(!!state.textLarge));
  const c = $('#btn-contrast'); if (c) c.setAttribute('aria-pressed', String(!!state.highContrast));
}

function renderActive() {
  if (current === 'now') renderNow();
  else if (current === 'transit') { renderTransit(); bindTransit(); }
  else if (current === 'health') { renderHealth(); bindHealth(); }
  else if (current === 'city') { renderCity(); bindCity(); }
  observeReveals();
}
function queueRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderActive(); }); }

export async function showView(v: string, opts: any = {}) {
  current = v; stopSpeak(); briefingStop();
  $$('.view').forEach((x: any) => x.classList.toggle('active', x.id === 'view-' + v));
  $$('.nav-item').forEach((n: any) => { const on = n.dataset.view === v; n.classList.toggle('active', on); if (on) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current'); });
  window.scrollTo({ top: 0, behavior: 'auto' });
  if (opts.health) set({ healthTab: opts.health });
  if (v === 'transit') { await refreshSchedule(); await computeNextBus(); }
  if (v === 'health') { if (!state.pharmacies) await loadPharmacies(); if (!state.hospitals) await loadHospitals(); }
  if (v === 'city') { if (!state.traffic) await loadTraffic(); if (!state.weather) await loadWeather(); if (!state.news) await loadNews(); if (!state.notices) await loadNotices(); if (!state.airport) await loadAirport(); }
  renderActive();
  const main = $('#main'); if (main) main.focus({ preventScroll: true });
}

function tickClock() {
  const n = athensNow();
  const t = $('.hc-time'); if (t) t.textContent = n.hhmm;
  const d = $('.hc-date'); if (d) d.textContent = new Date(n.dateStr + 'T12:00:00Z').toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'short' });
}

function renderBanner() {
  const b = $('#alert-banner'); if (!b) return;
  const crit = (state.alerts || []).filter((a: any) => a.level === 'critical');
  if (!crit.length) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = icon('alert', 18) + '<span>' + crit.map((a: any) => esc(a.title || a.text)).join(' · ') + '</span>';
}
function esc(s: any) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string)); }

function renderBadge() {
  const n = (state.alerts || []).length + (state.notices || []).length;
  const b = $('#alerts-badge'); if (!b) return;
  b.hidden = n === 0; b.textContent = String(n);
}

function openAlerts() {
  const alerts = state.alerts || []; const board = state.notices || [];
  const html = (alerts.length ? alerts.map((a: any) => `<div class="state-block warn"><b>${esc(a.title || a.text)}</b><span>${esc(a.source || '')}</span></div>`).join('') : '') +
    (board.length ? `<ul class="board-list">${board.map((n: any) => `<li class="board-item ${n.kind}"><span class="b-ico">${icon(n.kind === 'transit' ? 'bus' : 'road', 15)}</span><div><b>${esc(n.title)}</b><small>${esc(n.source || '')}${n.url ? ` · <a href="${esc(n.url)}" target="_blank" rel="noopener">Άνοιγμα</a>` : ''}</small></div></li>`).join('')}</ul>` : '<p class="card-foot">Δεν υπάρχουν ενεργές ειδοποιήσεις.</p>');
  openModal('Ειδοποιήσεις & ανακοινώσεις', html);
}

let io: IntersectionObserver | null = null;
function observeReveals() {
  if (!('IntersectionObserver' in window)) { $$('.reveal').forEach((x: any) => x.classList.add('in')); return; }
  if (!io) io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io!.unobserve(e.target); } }, { threshold: 0.08 });
  $$('.reveal:not(.in)').forEach((x: any) => io!.observe(x));
}

function every(ms: number, fn: () => void) {
  setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
}

async function boot() {
  // prefs
  set({ textLarge: local.get('textLarge', false), highContrast: local.get('highContrast', false), favs: local.get('favs', []) });
  applyPrefs();
  // header icons
  $('#btn-search').innerHTML = icon('search', 20);
  $('#btn-alerts').insertAdjacentHTML('afterbegin', icon('bell', 20));
  $('#btn-contrast').innerHTML = icon('contrast', 20);
  $('#btn-install').innerHTML = icon('install', 20);
  $('#modal-close').innerHTML = icon('close', 20);
  $('#search-close').innerHTML = icon('close', 20);
  const navIcons: Record<string, string> = { now: 'now', transit: 'bus', health: 'health', city: 'city' };
  $$('.nav-item').forEach((n: any) => { const i = $('.nav-ico', n); if (i) i.innerHTML = icon(navIcons[n.dataset.view], 22); });

  initPos();
  tickClock(); setInterval(tickClock, 15000);
  bindSearch();
  briefingInit();

  // navigation
  $$('.nav-item').forEach((n: any) => n.addEventListener('click', () => showView(n.dataset.view)));
  $('#brand-home').addEventListener('click', () => showView('now'));
  $('#btn-search').addEventListener('click', () => openSearch((type, item) => {
    if (type === 'stop') { set({ selected: String(item.stop_code) }); local.set('stop', String(item.stop_code)); showView('transit'); }
    else if (type === 'line') { showView('transit').then(() => openLineModal(item.display)); }
    else if (type === 'pharmacy') { setDirQuery(item.name); showView('health', { health: 'pharmacies' }); }
    else if (type === 'service') { showView(item.view, item.view === 'health' ? { health: 'hospitals' } : {}); }
  }));
  $('#btn-alerts').addEventListener('click', openAlerts);
  $('#btn-textsize').addEventListener('click', () => { set({ textLarge: !state.textLarge }); local.set('textLarge', state.textLarge); applyPrefs(); toast(state.textLarge ? 'Μεγάλη γραμματοσειρά' : 'Κανονική γραμματοσειρά'); });
  $('#btn-contrast').addEventListener('click', () => { set({ highContrast: !state.highContrast }); local.set('highContrast', state.highContrast); applyPrefs(); toast(state.highContrast ? 'Υψηλή αντίθεση' : 'Κανονική αντίθεση'); });
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-overlay').addEventListener('click', (e: any) => { if (e.target === $('#modal-overlay')) closeModal(); });
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') { closeModal(); closeSearch(); }
    if (!$('#modal-overlay').hidden) trapFocus($('#modal-overlay'), e);
    if (!$('#search-overlay').hidden) trapFocus($('#search-overlay'), e);
  });

  // delegated actions inside views
  $('#main').addEventListener('click', (e: any) => {
    const go = e.target.closest('[data-go]');
    if (go) { showView(go.dataset.go, { health: go.dataset.health }); return; }
    const act = e.target.closest('[data-action]');
    if (act) {
      if (act.dataset.action === 'emergency') showView('health', { health: 'emergency' });
      if (act.dataset.action === 'alerts') openAlerts();
      if (act.dataset.action === 'briefing') briefingToggle();
      if (act.dataset.action === 'briefing-settings') openBriefingSettings();
    }
  });

  // install prompt
  let deferred: any = null;
  window.addEventListener('beforeinstallprompt', (e: any) => { e.preventDefault(); deferred = e; $('#btn-install').hidden = false; });
  $('#btn-install').addEventListener('click', async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#btn-install').hidden = true; });

  // deep link + instant first paint (never block the shell on the network)
  const v = new URLSearchParams(location.search).get('view');
  await showView(['now', 'transit', 'health', 'city'].includes(v || '') ? (v as string) : 'now');

  // initial data (async; store subscriptions re-render as results land)
  Promise.all([
    loadFreshness(), loadNotices(), loadWeather(), loadTraffic(), loadPharmacies(), loadHospitals(), loadNews(), loadAirport()
  ].map((p) => p.catch(() => null))).then(() => { renderBanner(); renderBadge(); queueRender(); });
  loadStops().catch(() => null).then(() => refreshSchedule().catch(() => null)).then(() => queueRender());

  // live refresh
  sub(() => { renderBanner(); renderBadge(); queueRender(); });
  every(60000, async () => { await computeNextBus(); if (current === 'now') renderNow(); });
  every(30000, async () => { if (current === 'transit') { await loadStops(); await refreshSchedule(); renderTransit(); bindTransit(); } });
  every(300000, async () => { await loadTraffic(); await loadNotices(); if (current === 'city') renderCity(); renderBanner(); renderBadge(); });
  every(600000, async () => { await loadWeather(); if (current === 'city') renderCity(); });

  // service worker
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}

boot();
