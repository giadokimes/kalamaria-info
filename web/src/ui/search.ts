// Καθολική αναζήτηση: στάσεις, γραμμές, φαρμακεία, υπηρεσίες.
import { loadCatalog, loadIndex } from '../lib/gtfs';
import { state } from '../lib/store';
import { esc, icon, $ } from './dom';

let index: any[] = [];
let built = false;
export type Pick = (type: string, item: any) => void;
let onPick: Pick = () => {};

function norm(s: string) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }

export async function buildIndex() {
  if (built) return;
  const [cat, idx] = await Promise.all([loadCatalog(), loadIndex()]);
  index = [];
  for (const s of (cat && cat.stops) || []) index.push({ type: 'stop', label: s.stop_name, sub: 'Στάση · ' + (s.routes || []).map((r: any) => r.route_short_name).join(', '), item: s });
  for (const l of (idx && idx.lines) || []) index.push({ type: 'line', label: l.display + ' — ' + (l.long_name || ''), sub: 'Γραμμή ΟΣΕΘ', item: l });
  for (const p of (state.pharmacies && state.pharmacies.directory) || []) index.push({ type: 'pharmacy', label: p.name, sub: p.address, item: p });
  for (const [label, view, sub] of [['Μετρό Θεσσαλονίκης', 'city', 'Ωράριο & σταθμοί'], ['Κίνηση στους δρόμους', 'city', 'Ταχύτητες & διαδρομές'], ['Νέα Καλαμαριάς', 'city', 'Τοπική ενημέρωση'], ['Νοσοκομεία', 'health', 'Εφημερεύοντα τμήματα'], ['Έκτακτα τηλέφωνα', 'health', '112 / 166 / 100 / 199']]) index.push({ type: 'service', label, sub, item: { view } });
  built = true;
}

export function openSearch(pick: Pick) {
  onPick = pick;
  const ov = $('#search-overlay'); ov.hidden = false; document.body.classList.add('modal-open');
  const inp = $('#search-input') as HTMLInputElement; inp.value = ''; render('');
  setTimeout(() => inp.focus(), 30);
  buildIndex().then(() => render(inp.value));
}
export function closeSearch() { const ov = $('#search-overlay'); ov.hidden = true; document.body.classList.remove('modal-open'); }

export function render(q: string) {
  const host = $('#search-results'); if (!host) return;
  const nq = norm(q);
  const hits = !nq ? index.filter((x) => x.type === 'service').concat(index.filter((x) => x.type === 'stop').slice(0, 6))
    : index.filter((x) => norm(x.label).includes(nq) || norm(x.sub).includes(nq)).slice(0, 40);
  if (!hits.length) { host.innerHTML = '<p class="card-foot">Δεν βρέθηκε αποτέλεσμα για «' + esc(q) + '».</p>'; return; }
  const groups: Record<string, any[]> = {};
  for (const h of hits) (groups[h.type] = groups[h.type] || []).push(h);
  const titles: Record<string, string> = { stop: 'Στάσεις', line: 'Γραμμές', pharmacy: 'Φαρμακεία', service: 'Υπηρεσίες' };
  const icons: Record<string, string> = { stop: 'pin', line: 'bus', pharmacy: 'health', service: 'chevron' };
  host.innerHTML = Object.keys(groups).map((t) => `<div class="sr-group"><h4>${titles[t]}</h4>${groups[t].map((h, i) => `<button class="sr-item" data-type="${t}" data-i="${i}">${icon(icons[t], 16)}<span><b>${esc(h.label)}</b><small>${esc(h.sub)}</small></span></button>`).join('')}</div>`).join('');
  host.querySelectorAll('.sr-item').forEach((b: any) => b.addEventListener('click', () => {
    const t = b.dataset.type; const i = parseInt(b.dataset.i, 10);
    const item = groups[t][i];
    closeSearch(); onPick(t, item.item);
  }));
}

export function bindSearch() {
  const inp = $('#search-input'); if (inp) inp.addEventListener('input', () => render((inp as HTMLInputElement).value));
  const c = $('#search-close'); if (c) c.addEventListener('click', closeSearch);
  const ov = $('#search-overlay'); if (ov) ov.addEventListener('click', (e: any) => { if (e.target === ov) closeSearch(); });
}
