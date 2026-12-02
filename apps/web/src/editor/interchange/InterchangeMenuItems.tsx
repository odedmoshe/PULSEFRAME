/**
 * The two File menu items «ייצוא לתוכנת עריכה אחרת…» and «ייבוא ציר זמן…» (wave 8 interchange). Mounted by ONE pre-pass line in
 * Header.tsx FileMenu (after the growing item). Role=menuitem buttons with class pf-top-fileItem and the test ids of
 * interchange.testids.ts; `close()` closes the menu first; the dialogs open through InterchangeHost (interchange.state.ts). Both are
 * disabled without a document. Plan §3.7 as cut by the lead decisions of 2026-12-02 (no export-sheet tile, no title-marker tick box,
 * no add-file button in the import dialog); verify C6 (the download is a Blob made from the JSON answer) and C13 (every card says «לא נבדק עדיין»).
 */
import type { ReactElement } from 'react';
import { useEditorState } from '../store.ts';
import { INTERCHANGE_TESTIDS as TID } from './interchange.testids.ts';
import { fileMenuButton, openInterchange } from './interchange.state.ts';
import { interchangeStrings } from './interchange.strings.ts';

/** True once W3 has built the items and the two dialogs (the mounts, the test ids test and the proof read it). */
export const INTERCHANGE_UI_BUILT: boolean = true;

export function InterchangeMenuItems(props: { close: () => void }): ReactElement | null {
  const { state } = useEditorState();
  if (!INTERCHANGE_UI_BUILT) return null;
  const S = interchangeStrings(state.lang);
  // the focus is on the File menu button before the dialog opens, so the dialog's own opener is that button and Escape returns there
  const open = (which: 'export' | 'import') => { props.close(); fileMenuButton()?.focus(); openInterchange(which); };
  return (
    <>
      <button type="button" role="menuitem" className="pf-top-fileItem" data-testid={TID.menuExport} disabled={!state.doc} onClick={() => open('export')}>{S.menuExport}</button>
      <button type="button" role="menuitem" className="pf-top-fileItem" data-testid={TID.menuImport} disabled={!state.doc} onClick={() => open('import')}>{S.menuImport}</button>
    </>
  );
}
