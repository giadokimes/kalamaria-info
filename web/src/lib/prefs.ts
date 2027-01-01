// Εξατομίκευση ενημέρωσης: όνομα, αγαπημένος προορισμός, φωνή, διεύθυνση εργασίας.
// Όλα αποθηκεύονται ΜΟΝΟ στη συσκευή (localStorage) — κανένα δεν φεύγει σε server.
import { local } from './store';

export interface Dest { key: string; label: string; short: string; lat: number | null; lon: number | null; ring: string; }
const DESTS: Record<string, Dest> = {
  center: { key: 'center', label: 'το Κέντρο', short: 'Αριστοτέλους', lat: 40.6320, lon: 22.9408, ring: 'Δυτικά' },
  airport: { key: 'airport', label: 'το Αεροδρόμιο', short: 'Αεροδρόμιο', lat: 40.5197, lon: 22.9709, ring: 'Ανατολικά' },
  ktel: { key: 'ktel', label: 'το ΚΤΕΛ Μακεδονίας', short: 'ΚΤΕΛ Μακεδονίας', lat: 40.6544298, lon: 22.9023247, ring: 'Δυτικά' },
  courts: { key: 'courts', label: 'τα Δικαστήρια', short: 'Δικαστήρια', lat: 40.6384, lon: 22.9350, ring: 'Δυτικά' },
  hanth: { key: 'hanth', label: 'τη ΧΑΝΘ', short: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515, ring: 'Δυτικά' },
  work: { key: 'work', label: 'την εργασία σου', short: 'εργασία', lat: null, lon: null, ring: 'Δυτικά' }
};
export const DEST_OPTIONS: [string, string][] = [
  ['center', 'Κέντρο (Αριστοτέλους)'],
  ['airport', 'Αεροδρόμιο (SKG)'],
  ['ktel', 'ΚΤΕΛ Μακεδονίας'],
  ['courts', 'Δικαστήρια'],
  ['hanth', 'ΧΑΝΘ'],
  ['work', 'Η εργασία μου']
];
export const VOICE_OPTIONS: [string, string][] = [
  ['device', 'Φωνή συσκευής (δωρεάν, offline)'],
  ['despina', 'Φυσική φωνή — Δέσποινα (cloud)'],
  ['kore', 'Φυσική φωνή — Κόρη (cloud)'],
  ['charon', 'Φυσική φωνή — Χάρων (cloud)'],
  ['puck', 'Φυσική φωνή — Πακ (cloud)']
];

// Μεταφορά ρυθμίσεων από την παλιά έκδοση (raw keys) μία φορά.
function migrate() {
  const pairs: [string, string][] = [['ka_user_name', 'userName'], ['ka_fav_dest', 'favDest'], ['ka_cloud_voice', 'cloudVoice'], ['workLocation', 'workLocation']];
  for (const [old, neu] of pairs) {
    try {
      if (localStorage.getItem('ks4:' + neu) == null && localStorage.getItem(old) != null) {
        localStorage.setItem('ks4:' + neu, localStorage.getItem(old) as string);
      }
    } catch (e) {}
  }
}
migrate();

export function name(): string {
  return String(local.get('userName', '') || '').trim().slice(0, 40);
}
export function setName(v: string) { local.set('userName', String(v || '').trim().slice(0, 40)); }
export function destKey(): string {
  const k = local.get('favDest', 'center');
  return DESTS[k] ? k : 'center';
}
export function setDestKey(k: string) { local.set('favDest', DESTS[k] ? k : 'center'); }
export interface WorkLoc { lat: number; lon: number; address: string; }
export function work(): WorkLoc | null {
  const w = local.get<WorkLoc | null>('workLocation', null);
  return w && typeof w.lat === 'number' && typeof w.lon === 'number' ? w : null;
}
export function setWork(w: WorkLoc | null) { local.set('workLocation', w); }
export function dest(): Dest {
  const k = destKey();
  const d = DESTS[k];
  if (k === 'work') {
    const w = work();
    if (w) return { key: 'work', label: d.label, short: String(w.address || 'εργασία').split(',')[0], lat: w.lat, lon: w.lon, ring: d.ring };
    return { ...DESTS.center };
  }
  return { ...d };
}
export function cloudVoice(): string {
  const v = local.get('cloudVoice', '');
  return ['despina', 'kore', 'charon', 'puck'].indexOf(v) >= 0 ? v : '';
}
export function setCloudVoice(v: string) { local.set('cloudVoice', v === 'device' ? '' : v); }
