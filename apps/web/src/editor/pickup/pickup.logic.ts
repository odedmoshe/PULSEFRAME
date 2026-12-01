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
