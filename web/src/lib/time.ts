// Ώρα Αθήνας —单一 πηγή αλήθειας για όλη την εφαρμογή.
export interface AthensNow { minutes: number; hhmm: string; dateStr: string; weekday: number; hh: number; mm: number; }

const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Athens', hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
});
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function athensNow(d: Date = new Date()): AthensNow {
  const p: any = {};
  for (const part of FMT.formatToParts(d)) p[part.type] = part.value;
  let hh = parseInt(p.hour, 10); if (hh === 24) hh = 0;
  const mm = parseInt(p.minute, 10);
  const dateStr = `${p.year}-${p.month}-${p.day}`;
  return { minutes: hh * 60 + mm, hhmm: pad(hh) + ':' + pad(mm), dateStr, weekday: WD[p.weekday] ?? 0, hh, mm };
}
export function pad(n: number): string { return n < 10 ? '0' + n : '' + n; }
export function fmtMin(min: number): string { const m = ((min % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
export function humanMin(min: number): string {
  min = Math.max(0, Math.round(min));
  if (min < 60) return min + ' λεπτά';
  const h = Math.floor(min / 60), m = min % 60;
  return h + ' ώρ.' + (m ? ' ' + m + ' λεπτά' : '');
}
export type Slot = 'morning' | 'noon' | 'evening' | 'night';
export function slot(minutes: number): Slot {
  if (minutes >= 300 && minutes < 720) return 'morning';
  if (minutes >= 720 && minutes < 1020) return 'noon';
  if (minutes >= 1020 && minutes < 1260) return 'evening';
  return 'night';
}
export function greeting(s: Slot): string {
  return { morning: 'Καλημέρα!', noon: 'Καλό μεσημέρι!', evening: 'Καλό απόγευμα!', night: 'Καληνύχτα!' }[s];
}
export function dayKey(dateStr: string): string {
  const wd = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][wd];
}
export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function ageMin(ts: string | number | null): number {
  if (!ts) return Infinity;
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (isNaN(t)) return Infinity;
  return (Date.now() - t) / 60000;
}
export function stampText(ts: string | number | null): string {
  if (!ts) return '';
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (isNaN(t)) return '';
  return athensNow(new Date(t)).hhmm;
}
