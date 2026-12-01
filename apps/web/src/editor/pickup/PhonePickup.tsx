/**
 * The «שליחת הקובץ לטלפון» dialog and its host (wave 8 pickup; ADR-0035; plan §3.9 as corrected by pickup-verify.md C1, C7, C8,
 * C10 and the cuts in decisions.md). Mounted once by the lead in App.tsx (<PhonePickupHost />). W2 owns this file after the
 * pre-pass. While PICKUP_UI_BUILT is false the host renders nothing.
 */
import type { ReactElement } from 'react';
import { PICKUP_UI_BUILT } from './PickupButton.tsx';

export function PhonePickupHost(): ReactElement | null {
  if (!PICKUP_UI_BUILT) return null;
  return null;
}
