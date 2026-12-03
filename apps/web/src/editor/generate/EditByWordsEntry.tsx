/** The Inspector's entry for a selected still: «שינוי התמונה במילים» opens «יצירה» with the picture ready (task image-edit, its asset). */
import type { ReactElement } from 'react';
import type { Clip } from '@pulseframe/core';
import { Button } from '../../ds/index.ts';
import { setRail } from '../chromeState.ts';
import { useEditorState } from '../store.ts';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';
import { GENERATE_UI_BUILT } from './GenerateConnectionCard.tsx';
import { replaceTarget } from './generate.logic.ts';
import { requestCreate } from './generate.requests.ts';
import { gs, gx } from './generate.strings.ts';

export function EditByWordsEntry({ clip }: { clip: Clip }): ReactElement | null {
  const { state } = useEditorState();
  const target = replaceTarget(state.doc, clip as { id: string; type: string; assetId?: string });
  if (!GENERATE_UI_BUILT || !target) return null;
  return (
    <div className="pf-gen-entry">
      <Button size="sm" variant="secondary" data-testid={TID.editByWords} title={gs(state.lang, 'entryHint')} onClick={() => { setRail('ai'); requestCreate({ task: 'image-edit', inputAssetId: target.assetId }); }}>{gx(state.lang, 'generate.editByWords')}</Button>
    </div>
  );
}
