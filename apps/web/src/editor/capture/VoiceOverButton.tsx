/**
 * «קריינות על הסרט» — the transport's mic button (wave 8 capture). Mounted by ONE pre-pass line in Transport.tsx only once CAPTURE_UI_BUILT.
 * Enabled while a document is open; it opens the voice-over through capture.open.ts (openCapture('voice-over')). The transport stays left
 * to right; the name comes from i18n `capture.voiceOver` in the interface language.
 */
import type { ReactElement } from 'react';
import { Mic } from 'lucide-react';
import { useEditorState } from '../store.ts';
import { CAPTURE_TESTIDS as TID } from './capture.testids.ts';
import { openCapture } from './capture.open.ts';

export function VoiceOverButton(): ReactElement {
  const { state, t } = useEditorState();
  const label = t('capture.voiceOver');
  return (
    <button type="button" className="tp-btn tp-outer" data-testid={TID.voiceOverButton} aria-label={label} title={label} disabled={!state.doc} onClick={() => openCapture('voice-over')}>
      <Mic size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
