/**
 * «קריינות על הסרט» — the transport's mic button (wave 8 capture). Mounted by ONE pre-pass line in Transport.tsx only once CAPTURE_UI_BUILT.
 * It opens the voice-over through capture.open.ts (openCapture('voice-over')). With no document, or a timeline with nothing to play
 * (an empty project: the voice-over plays the film), it is disabled with its reason in the title (playControl, as the play button) —
 * integrator, after W3's smoke run found the click lost in an empty project. The transport stays left to right; the name comes from
 * i18n `capture.voiceOver` in the interface language.
 */
import type { ReactElement } from 'react';
import { Mic } from 'lucide-react';
import { voiceOverBlocked } from './capture.logic.ts';
import { useEditorState } from '../store.ts';
import { playControl } from '../playControl.ts';
import { CAPTURE_TESTIDS as TID } from './capture.testids.ts';
import { openCapture } from './capture.open.ts';


export function VoiceOverButton(): ReactElement {
  const { editor, state, t } = useEditorState();
  const label = t('capture.voiceOver');
  const blocked = voiceOverBlocked(!!state.doc, editor.duration);
  return (
    <button type="button" className="tp-btn tp-outer" data-testid={TID.voiceOverButton} aria-label={label} title={label} {...playControl(blocked === null, blocked ? `${label}: ${t(blocked)}` : '')} onClick={() => { if (!voiceOverBlocked(!!editor.getState().doc, editor.duration)) openCapture('voice-over'); }}>
      <Mic size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
