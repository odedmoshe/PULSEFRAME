/**
 * «קריינות על הסרט» — the transport's mic button (wave 8 capture). Mounted by ONE pre-pass line in Transport.tsx only once CAPTURE_UI_BUILT.
 * BUILDER W3 owns it: enabled while a document is open; it opens the voice-over through capture.open.ts (openCapture('voice-over')).
 */
import type { ReactElement } from 'react';

export function VoiceOverButton(): ReactElement | null {
  return null;
}
