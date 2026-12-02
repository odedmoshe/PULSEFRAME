/**
 * Where the two interchange dialogs live (wave 8 interchange): mounted by ONE pre-pass line in Header.tsx beside TeachHost, rendering
 * nothing until INTERCHANGE_UI_BUILT. BUILDER W3 owns it: HandoffDialog (export) and ImportTimelineDialog (import), each a modal
 * dialog; Escape closes and the focus returns to the File menu button (data-testid file-menu); no deferred focus
 * (apps/web/src/deferredFocus.test.ts); RTL with file names, times and rates `dir="ltr"`. After an import the editor opens the new
 * sequence's tab.
 */
import type { ReactElement } from 'react';

export function InterchangeHost(): ReactElement | null {
  return null;
}
