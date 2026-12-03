/**
 * «גדלים מול העיניים» from the media panel: with two or more pictures chosen (the checkboxes of the media library, the same choice
 * the multicam entry reads) this button opens the growing dialog with them ticked. The owner's own session only, like GrowingEntry;
 * renders nothing while fewer than two pictures are chosen, so the panel stays quiet.
 */
import type { ReactElement } from 'react';
import { GROWING_BUILT } from '@pulseframe/core';
import { Button } from '../../ds/index.ts';
import { usePicks } from '../MulticamLibraryEntry.tsx';
import { useEditorState } from '../store.ts';
import { GROWING_UI_BUILT } from './GrowingDialog.tsx';
import { growingStrings } from './growing.strings.ts';
import { chosenPictures, enoughPictures, setGrowingIntent } from './growing.link.ts';
import { GROWING_TESTIDS as ID } from './growing.testids.ts';

export function GrowingLibraryEntry({ lang }: { lang: 'he' | 'en' }): ReactElement | null {
  const { editor, state } = useEditorState();
  const picks = usePicks();
  if (!GROWING_BUILT || !GROWING_UI_BUILT || !state.doc || !editor.isOwner) return null;
  const ids = chosenPictures(picks, state.doc.assets);
  if (!enoughPictures(ids.length)) return null;
  return (
    <div className="row" data-testid={ID.libraryEntry}>
      <Button size="sm" variant="secondary" onClick={() => { setGrowingIntent({ restore: null, assetIds: ids }); editor.openGrowing(); }}>{growingStrings(lang).name}</Button>
    </div>
  );
}
