/**
 * The row of the format view «עקבו אחרי הדמות · לחצו על הדמות · כמה קרוב» (wave 8 subject). Mounted by ONE pre-pass line in StageHeader
 * StageTools after the format prism, rendering nothing until SUBJECT_UI_BUILT (no dead button). BUILDER W3 owns this file and every file of
 * this folder except subject.contract.ts (only its flag), subject.testids.ts and subjectApi.ts (frozen).
 * What W3 builds (subject-verify C11, plan §1): shown only while a format is viewed (state.viewVariantId); «עקבו אחרי הדמות» calls
 * subjectApi.planFormatReframe with framing and commits `operations` as ONE editor.commit (one undo); the unseen line; the result and the
 * centred/skipped list with jump buttons (words from subject.warn.*); 422 plan_too_large says subject.inParts; «לחצו על הדמות» opens the
 * existing TrackPicker on the master view (or says subject.pickOnMaster). No focus is moved in a later task (deferredFocus.test.ts).
 */
import type { ReactElement } from 'react';

export function SubjectRow(): ReactElement | null {
  return null;
}
