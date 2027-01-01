// Κοινά μικρά βοηθήματα όψεων.
import { localData } from '../lib/api';
import { esc, icon } from '../ui/dom';

let fresh: any = null;
export async function loadFreshness() { const r = await localData('data/freshness.json'); fresh = r.data; return fresh; }
export function freshnessBanner(): string {
  if (!fresh) return '';
  const end = fresh.period && fresh.period.end ? fresh.period.end.split('-').reverse().join('/') : '';
  if (fresh.stale) return `<div class="freshness expired">${icon('alert', 16)} Τα δρομολόγια έληξαν στις ${esc(end)}. Οι ώρες μπορεί να μην ισχύουν.</div>`;
  if (fresh.expiring_soon) return `<div class="freshness soon">${icon('clock', 16)} Τα δρομολόγια ισχύουν έως ${esc(end)}.</div>`;
  return '';
}
export function mapLinkAddress(address: string, name: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address + ', Καλαμαριά, Θεσσαλονίκη')}`;
}
export function mapLinkCoords(lat: number, lon: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
}
export function telHref(phone: string): string { return 'tel:' + String(phone || '').replace(/[^0-9+]/g, ''); }
