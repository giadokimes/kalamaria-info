// Πτήσεις SKG: αφίξεις/αναχωρήσεις από το worker (/api/airport, πηγή skg-airport.gr).
import { state, set, local } from './store';
import { api } from './api';
import { athensNow, pad, stampText } from './time';
import { decodeEntities } from './text';
import { esc } from '../ui/dom';

export async function loadAirport() {
  const r = await api('/api/airport');
  const d = r.data || {};
  const arrivals = d.arrivals || [];
  const departures = d.departures || [];
  set({ airport: { ok: r.ok && (arrivals.length + departures.length > 0), arrivals, departures, ts: r.ts, stale: r.stale } });
  return state.airport;
}
export function airportTab(): string { return local.get<string>('airportTab', 'arrivals') === 'departures' ? 'departures' : 'arrivals'; }
export function setAirportTab(t: string) { local.set('airportTab', t === 'departures' ? 'departures' : 'arrivals'); }

function ymdNum(): number { return parseInt(athensNow().dateStr.replace(/-/g, ''), 10); }
function nowKey(): number { return ymdNum() * 1440 + athensNow().minutes; }
function parseWhen(s: any): { key: number; hhmm: string } | null {
  const str = String(s || '').trim();
  const full = str.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (full && +full[1] >= 2000) {
    const ymd = (+full[1]) * 10000 + (+full[2]) * 100 + (+full[3]);
    const mins = (+full[4]) * 60 + (+full[5]);
    return { key: ymd * 1440 + mins, hhmm: pad(+full[4]) + ':' + full[5] };
  }
  const only = str.match(/^(\d{1,2}):(\d{2})$/);
  if (only) {
    const m2 = (+only[1]) * 60 + (+only[2]);
    let base = ymdNum() * 1440;
    const nowM = athensNow().minutes;
    if (m2 < nowM - 360) base += 1440;
    return { key: base + m2, hhmm: pad(+only[1]) + ':' + only[2] };
  }
  return null;
}
function flightStatus(f: any, type: string, nowK: number): { label: string; cls: string } {
  const raw = decodeEntities(String(f.status || '')).replace(/\s+/g, ' ').trim();
  if (/ακυρ|cancel/i.test(raw)) return { label: 'Ακυρώθηκε', cls: 'cancelled' };
  if (/καθυστ|delay/i.test(raw)) return { label: raw || 'Καθυστέρηση', cls: 'delayed' };
  if (/τελευταία|last call/i.test(raw)) return { label: raw, cls: 'lastcall' };
  if (/επιβιβ|boarding|gate open/i.test(raw)) return { label: raw || 'Επιβίβαση', cls: 'boarding' };
  if (/προσγει|landed|arrived/i.test(raw)) return { label: raw || 'Προσγειώθηκε', cls: 'arrived' };
  if (/αναχωρ|departed|en route|εν πτη/i.test(raw)) return { label: raw || 'Αναχώρησε', cls: 'departed' };
  if (/αναμεν|expected/i.test(raw)) return { label: raw, cls: 'expected' };
  if (/προγραμ|scheduled/i.test(raw)) return { label: raw, cls: 'scheduled' };
  if (raw) return { label: raw, cls: 'unknown' };
  const w = parseWhen(f.esti) || parseWhen(f.sched);
  const future = w ? w.key > nowK : true;
  if (future) return { label: 'Προγραμματισμένη', cls: 'scheduled' };
  if (type === 'arrivals') return { label: 'Αναμένεται', cls: 'expected' };
  return { label: 'Αναχώρησε', cls: 'departed' };
}

export function airportRows(type: string): string {
  const ap = state.airport;
  const list = (ap && (type === 'departures' ? ap.departures : ap.arrivals)) || [];
  if (!list.length) return '<p class="card-foot">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</p>';
  const nowK = nowKey();
  const tomorrow = (ymdNum() + 1) * 1440;
  const rows = list.map((f: any) => {
    const sched = parseWhen(f.sched);
    const esti = parseWhen(f.esti);
    const show = esti || sched;
    const st = flightStatus(f, type, nowK);
    const sub = (esti && sched && esti.hhmm !== sched.hhmm) ? 'προγρ. ' + sched.hhmm : '';
    const nextDay = show && show.key >= tomorrow;
    return {
      sortKey: show ? show.key : 9e15,
      html: '<div class="list-item"><div class="li-main">' +
        '<div class="li-title">' + esc(f.alname || f.al || '') + ' ' + esc(f.fnr || f.flight || '—') +
        ' · ' + esc(f.apname || '—') + '</div>' +
        '<div class="li-sub"><span class="status-dot ' + st.cls + '"></span>' + esc(st.label) +
        (sub ? ' · ' + esc(sub) : '') + '</div></div>' +
        '<div class="li-right">' + esc(show ? show.hhmm : '—') +
        (nextDay ? '<span class="next-day">+1</span>' : '') + '</div></div>'
    };
  });
  rows.sort((a: any, b: any) => a.sortKey - b.sortKey);
  return rows.slice(0, 12).map((x: any) => x.html).join('');
}
