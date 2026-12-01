/**
 * Pure logic of the pickup dialog (wave 8 pickup). LEAD PRE-PASS lands mergePickupEvent (the editor store calls it on every SSE
 * `pickup` event; frozen). W2 owns this file after and adds the dialog's own pure logic (the countdown, which address is chosen,
 * which button shows) with unit tests in pickup.logic.test.ts.
 */
import type { PickupEventView, PickupLinkView } from '@pulseframe/core';

/**
 * An event's view merged into what the session knows: the event's fields win; the url (never in an event) is kept only while the
 * link still waits; a link this session never saw is recorded with address '', port 0 and url null (the dialog asks GET …/pickup
 * when it needs them).
 */
export function mergePickupEvent(known: Readonly<Record<string, PickupLinkView>>, ev: PickupEventView): Record<string, PickupLinkView> {
  const cur = known[ev.pickupId];
  const next: PickupLinkView = cur ? { ...cur, ...ev, url: ev.state === 'waiting' ? cur.url : null } : { ...ev, address: '', port: 0, url: null };
  return { ...known, [ev.pickupId]: next };
}

/** m:ss, never negative (the countdown is not a live region). */
export function pickupClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
/** The newest link of this job this session knows (live first), or null. */
export function linkOfJob(known: Readonly<Record<string, PickupLinkView>>, jobId: string): PickupLinkView | null {
  const mine = Object.values(known).filter((l) => l.jobId === jobId);
  mine.sort((a, b) => (a.state === 'closed' ? 1 : 0) - (b.state === 'closed' ? 1 : 0) || Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  return mine[0] ?? null;
}
/** The `pickup.problem.*` key (and its {port}) of a refused POST/GET, from the error code and details. */
export function problemOf(code: string, details: unknown): { key: string; port?: number } {
  const d = (details ?? {}) as { reason?: unknown; port?: unknown };
  if (code === 'not_sendable' && typeof d.reason === 'string') return { key: d.reason };
  if (code === 'pickup_listen_failed') return { key: code, ...(typeof d.port === 'number' ? { port: d.port } : {}) };
  if (['no_private_network', 'too_many_links', 'pickup_not_built'].includes(code)) return { key: code };
  return { key: 'other' };
}
/** Which controls show for a link: the QR while it waits, «ביטול הקוד» while it is live, «קוד חדש» unless it is sending. */
export function controlsFor(view: Pick<PickupLinkView, 'state' | 'url'> | null): { qr: boolean; cancel: boolean; renew: boolean; start: boolean } {
  if (!view) return { qr: false, cancel: false, renew: false, start: true };
  return { qr: view.state === 'waiting' && !!view.url, cancel: view.state !== 'closed', renew: view.state !== 'sending', start: false };
}
/** Closing the dialog cancels the link only while no phone has claimed it (pickup-verify.md, lead decisions). */
export const closeCancels = (view: Pick<PickupLinkView, 'state'> | null): boolean => view?.state === 'waiting';
