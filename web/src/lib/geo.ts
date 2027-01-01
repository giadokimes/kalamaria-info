// Τοποθεσία: ρητές καταστάσεις, ποτέ ψεύτικη θέση.
import { set, state, local } from './store';

export const CENTER = { lat: 40.5833, lng: 22.9500, label: 'Κέντρο Καλαμαριάς' };
const MAX_AGE = 30 * 60000;

export function distKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if ([lat1, lon1, lat2, lon2].some((v) => v == null || isNaN(v))) return 9999;
  const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export function walkMin(m: number): number { return Math.max(1, Math.round(m / 80)); }
export function distText(km: number): string { return km < 1 ? Math.round(km * 1000) + ' μ' : km.toFixed(1) + ' χλμ'; }

export function currentPos(): { lat: number; lng: number; source: string } {
  return state.pos || { ...CENTER, source: 'center' };
}

export function initPos() {
  const saved = local.get<any>('pos', null);
  if (saved && Date.now() - saved.at < MAX_AGE) { set({ pos: { lat: saved.lat, lng: saved.lng, source: 'cache' }, geo: { phase: 'ok', at: saved.at } }); return; }
  set({ pos: { ...CENTER, source: 'center' }, geo: { phase: 'idle' } });
}

export function requestLocation(): Promise<any> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) { set({ geo: { phase: 'unavailable' } }); resolve(currentPos()); return; }
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      set({ geo: { phase: 'insecure' } }); resolve(currentPos()); return;
    }
    set({ geo: { phase: 'locating' } });
    const done = (pos: any, phase: string) => { set({ pos, geo: { phase, at: Date.now() } }); resolve(pos); };
    const timer = setTimeout(() => { done({ ...CENTER, source: 'center' }, 'timeout'); }, 9000);
    navigator.geolocation.getCurrentPosition(
      (g) => { clearTimeout(timer); const pos = { lat: g.coords.latitude, lng: g.coords.longitude, source: 'gps', acc: g.coords.accuracy }; local.set('pos', { ...pos, at: Date.now() }); done(pos, 'ok'); },
      (err) => { clearTimeout(timer); done({ ...CENTER, source: 'center' }, err.code === 1 ? 'denied' : 'timeout'); },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}
