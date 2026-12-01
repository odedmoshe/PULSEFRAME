/**
 * The «לטלפון ב־QR» button (wave 8 pickup; ADR-0035): mounted by the lead on the export sheet's file card, on each Deliver recent
 * row and on each finished Deliver job row. W2 owns this file after the pre-pass. While PICKUP_UI_BUILT is false it renders
 * NOTHING (no dead button). Built, it shows only in the owner's own session (state.actor === 'user:local') for a succeeded
 * server-route export, and opens the dialog synchronously on the click (editor.openPickup(jobId)).
 */
import type { ReactElement } from 'react';

/** Flipped by W2 when the dialog works end to end. */
export const PICKUP_UI_BUILT = false;
export type PickupButtonPlace = 'file-card' | 'recent' | 'job';
export function PickupButton(props: { jobId: string; place: PickupButtonPlace }): ReactElement | null {
  void props;
  if (!PICKUP_UI_BUILT) return null;
  return null;
}
