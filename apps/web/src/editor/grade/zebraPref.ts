/**
 * Zebra on or off, per browser (a per-viewer convenience in localStorage, every access in try/catch; wave 8 grade). Shared by the
 * toggle in Scopes.tsx and ExposureOverlay.tsx. Default off.
 */
export const ZEBRA_STORAGE_KEY = 'pf.zebra.v1';
let memory = false; // used when storage is unavailable
const listeners = new Set<(on: boolean) => void>();
export const readZebra = (): boolean => {
  try { const v = localStorage.getItem(ZEBRA_STORAGE_KEY); if (v === '1') return true; if (v === '0') return false; } catch { /* storage unavailable: use the in-memory value */ }
  return memory;
};
export function writeZebra(on: boolean): void {
  memory = on;
  try { localStorage.setItem(ZEBRA_STORAGE_KEY, on ? '1' : '0'); } catch { /* storage unavailable: kept for this page only */ }
  for (const fn of [...listeners]) fn(on);
}
/** Calls `fn` when the setting changes in this tab (or in another one); returns the unsubscribe. */
export function subscribeZebra(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => { if (e.key === ZEBRA_STORAGE_KEY) fn(readZebra()); };
  try { window.addEventListener('storage', onStorage); } catch { /* no window */ }
  return () => { listeners.delete(fn); try { window.removeEventListener('storage', onStorage); } catch { /* no window */ } };
}
