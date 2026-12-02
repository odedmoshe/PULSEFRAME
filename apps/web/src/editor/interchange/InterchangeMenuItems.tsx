/**
 * The two File menu items «ייצוא לתוכנת עריכה אחרת…» and «ייבוא ציר זמן…» (wave 8 interchange). Mounted by ONE pre-pass line in
 * Header.tsx FileMenu (after the growing item), and rendering nothing until INTERCHANGE_UI_BUILT, so no dead item is shown. BUILDER W3
 * owns this file and every file of this folder except interchangeApi.ts and interchange.testids.ts (frozen). What W3 builds: plan §3.7
 * as cut by decisions 2026-12-02 (no export-sheet tile, no title-marker tick box, no add-file button in the import dialog) and verify C6
 * (Blob download from the JSON answer), C13 (card titles say «לא נבדק עדיין»; the relink line). The items are role=menuitem buttons with
 * class pf-top-fileItem; `close()` closes the menu first; the dialogs open through InterchangeHost (W3 chooses how the two talk:
 * a module-level open/subscribe in this folder; no change to the editor store).
 */
import type { ReactElement } from 'react';

/** True once W3 has built the items and the two dialogs (the mounts, the test ids test and the proof read it). */
export const INTERCHANGE_UI_BUILT: boolean = false;

export function InterchangeMenuItems(props: { close: () => void }): ReactElement | null {
  void props;
  return null;
}
