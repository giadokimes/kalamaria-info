// Στατικό GTFS ΟΣΕΘ: ημερολόγιο υπηρεσιών + επόμενες αναχωρήσεις ανά στάση/γραμμή.
import { localData } from './api';
import { distKm } from './geo';
import { athensNow, addDays, dayKey, fmtMin, type AthensNow } from './time';

let calP: Promise<any> = null, idxP: Promise<any> = null, catP: Promise<any> = null;
const ttCache: Record<string, Promise<any>> = {};

export function loadCalendar() { if (!calP) calP = localData('data/service_calendar.json').then((r) => r.data); return calP; }
export function loadIndex() { if (!idxP) idxP = localData('data/oseth_lines_index.json').then((r) => r.data); return idxP; }
export function loadCatalog() { if (!catP) catP = localData('oasth_staseis_kalamarias.json').then((r) => r.data); return catP; }
export function loadTimetable(routeFile: string) {
  const f = routeFile.replace(/^lines\//, 'timetable/');
  if (!ttCache[f]) ttCache[f] = localData('data/' + f).then((r) => r.data);
  return ttCache[f];
}

export async function activeServicesFor(dateStr: string): Promise<string[]> {
  const cal = await loadCalendar();
  if (!cal) return [];
  if (cal.meta && cal.meta.date_athens === dateStr && Array.isArray(cal.active_today)) return cal.active_today;
  // Το GTFS calendar χρησιμοποιεί ΠΛΗΡΗ ονόματα ημερών (monday…sunday).
  const FULL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dk = FULL[new Date(dateStr + 'T12:00:00Z').getUTCDay()];
  const out: string[] = [];
  const services = cal.services || {};
  for (const id of Object.keys(services)) {
    const s = services[id];
    if ((s.removed_dates || []).includes(dateStr)) continue;
    if ((s.added_dates || []).includes(dateStr)) { out.push(id); continue; }
    if (s.start_date && dateStr < s.start_date) continue;
    if (s.end_date && dateStr > s.end_date) continue;
    if (s.weekly && s.weekly[dk]) out.push(id);
  }
  return out;
}

export interface Departure { abs: number; hhmm: string; plus: boolean; }

// Επόμενες αναχωρήσεις μιας στάσης για μια γραμμή/κατεύθυνση, με ουρά μετά τα μεσάνυχτα.
export async function nextDepartures(routeFile: string, stopCode: string, directionId: string | null, now: AthensNow, count = 6): Promise<{ next: Departure[]; last: number | null }> {
  const tt = await loadTimetable(routeFile);
  if (!tt || !Array.isArray(tt.entries)) return { next: [], last: null };
  const entries = tt.entries.filter((e: any) => String(e.stop_code) === String(stopCode) && (directionId == null || String(e.direction_id) === String(directionId)));
  const days = [addDays(now.dateStr, -1), now.dateStr];
  const all: Departure[] = [];
  let last: number | null = null;
  for (const day of days) {
    const services = await activeServicesFor(day);
    const offset = day === now.dateStr ? 0 : -1440;
    for (const e of entries) {
      for (const sid of services) {
        const times = (e.by_service || {})[sid] || [];
        for (const t of times) {
          const m = String(t).match(/^(\d{1,2}):(\d{2})/);
          if (!m) continue;
          const mins = (+m[1]) * 60 + (+m[2]);
          const abs = offset + mins;
          all.push({ abs, hhmm: fmtMin(mins), plus: mins >= 1440 });
          if (day === now.dateStr && (last == null || abs > last)) last = abs;
        }
      }
    }
  }
  all.sort((a, b) => a.abs - b.abs);
  const next = all.filter((d) => d.abs >= now.minutes).slice(0, count);
  return { next, last };
}

export function normLine(s: string): string {
  const G2L: Record<string, string> = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'Y', 'Υ': 'Y', 'Χ': 'X' };
  const o = String(s || '').trim().split('').map((c) => G2L[c] || c).join('');
  return o.replace(/^0+(?=\d)/, '').toUpperCase();
}

export async function indexEntryForDisplay(display: string): Promise<any> {
  const idx = await loadIndex();
  if (!idx) return null;
  const key = normLine(display);
  const lines = idx.lines || [];
  return lines.find((l: any) => normLine(l.display) === key) || lines.find((l: any) => l.match_key === key) || null;
}

export async function nearestStops(pos: { lat: number; lng: number }, n = 8): Promise<any[]> {
  const cat = await loadCatalog();
  if (!cat || !Array.isArray(cat.stops)) return [];
  return cat.stops
    .map((s: any) => ({ ...s, distance: distKm(pos.lat, pos.lng, s.stop_lat, s.stop_lon) * 1000 }))
    .sort((a: any, b: any) => a.distance - b.distance)
    .slice(0, n);
}
