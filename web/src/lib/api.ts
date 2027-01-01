// API client με last-good cache: ποτέ κενή οθόνη όταν πέσει το δίκτυο/η πηγή.
import { local } from './store';
import { ageMin } from './time';

export const API_BASE = 'https://kalamaria-api.sinoriakos.workers.dev';

export interface Envelope { ok: boolean; stale: boolean; data: any; error: string | null; ts: number | null; }

async function fetchJson(url: string, timeout: number): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    const body = await r.text();
    let j: any = null; try { j = JSON.parse(body); } catch (e) {}
    if (!r.ok || j == null) throw new Error((j && (j.error || j.message)) || 'HTTP ' + r.status);
    return j;
  } finally { clearTimeout(t); }
}

function lastGood(key: string): Envelope | null {
  const c = local.get<any>(key, null);
  if (!c || c.data == null) return null;
  return { ok: true, stale: true, data: c.data, error: null, ts: c.ts };
}
function save(key: string, data: any) { local.set(key, { ts: Date.now(), data }); }

// Ζωντανό API (cross-origin worker).
export async function api(path: string, timeout = 12000): Promise<Envelope> {
  const key = 'last:api:' + path;
  try {
    const j = await fetchJson(API_BASE + path, timeout);
    save(key, j);
    const status = j.status || (j.success === false ? 'error' : 'live');
    return { ok: status !== 'error', stale: false, data: j, error: j.error || null, ts: Date.now() };
  } catch (e: any) {
    const lg = lastGood(key);
    if (lg) return { ...lg, error: e.message };
    return { ok: false, stale: false, data: null, error: e.message, ts: null };
  }
}

// Στατικά δεδομένα ίδιου origin (data/, catalogs, notices, hospitals).
export async function localData(path: string, timeout = 9000): Promise<Envelope> {
  const key = 'last:loc:' + path;
  try {
    const j = await fetchJson(path, timeout);
    save(key, j);
    return { ok: true, stale: false, data: j, error: null, ts: Date.now() };
  } catch (e: any) {
    const lg = lastGood(key);
    if (lg) return { ...lg, error: e.message };
    return { ok: false, stale: false, data: null, error: e.message, ts: null };
  }
}

export function isStale(ts: number | null, maxMin: number): boolean { return ageMin(ts) > maxMin; }
