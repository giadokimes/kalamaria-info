// Μικρό reactive store + τοπική αποθήκευση (μόνο στη συσκευή).
type Sub = (s: any) => void;
export const state: any = {
  pos: null, geo: { phase: 'idle' }, view: 'now',
  stops: [], selected: null, favs: [],
  traffic: null, weather: null, metro: null, news: null, alerts: [], notices: [],
  pharmacies: null, hospitals: null, nextBus: null,
  textLarge: false, highContrast: false
};
const subs: Sub[] = [];
export function set(patch: any) { Object.assign(state, patch); for (const f of subs) { try { f(state); } catch (e) {} } }
export function sub(f: Sub) { subs.push(f); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }

const P = 'ks4:';
export const local = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k: string, v: any) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) {} },
  del(k: string) { try { localStorage.removeItem(P + k); } catch (e) {} }
};
