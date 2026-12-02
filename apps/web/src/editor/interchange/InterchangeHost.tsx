/**
 * Where the two interchange dialogs live (wave 8 interchange): mounted by ONE pre-pass line in Header.tsx beside TeachHost. Renders the export dialog
 * (HandoffDialog) or the import dialog (ImportTimelineDialog) while interchange.state.ts says so, and nothing otherwise. Each dialog is a modal ds
 * Dialog: Escape closes and the focus returns to the File menu button (data-testid file-menu); no deferred focus (apps/web/src/deferredFocus.test.ts);
 * RTL with file names, times and rates `dir="ltr"`. A dialog opens for the project that is open; after an import the editor shows the new sequence's tab.
 */
import { useSyncExternalStore, type ReactElement } from 'react';
import { HandoffDialog } from './HandoffDialog.tsx';
import { ImportTimelineDialog } from './ImportTimelineDialog.tsx';
import { INTERCHANGE_UI_BUILT } from './InterchangeMenuItems.tsx';
import { interchangeSurface } from './interchange.state.ts';

export function InterchangeHost(): ReactElement | null {
  const s = useSyncExternalStore(interchangeSurface.subscribe, interchangeSurface.get);
  if (!INTERCHANGE_UI_BUILT || !s) return null;
  return s === 'export' ? <HandoffDialog /> : <ImportTimelineDialog />;
}
