/**
 * Preflight rows of «מאחורי הדמות» (wave 8 behind; core subject.ts BEHIND_PREFLIGHT_CODES, severities and English messages; Hebrew in
 * packages/i18n/src/behind.ts `behind.preflight.*`). LEAD STUB (pre-pass): the signature is final, the body is W1's (behind-w1.md).
 * Until W1 builds it (BEHIND_PREFLIGHT_BUILT) it lists nothing, and preflight.ts's scope sentence does not name it.
 *
 * The rule (verifier C13): the FRAME WALK of trackingIssues (preflight.ts) — only the tracks of behind clips, of pictures with a
 * subject and of the pictures between them are kept; the frames of the behind clips' spans are evaluated once each, in order; each
 * frame reads `layer.behind` and the pictures' `subject` (engine behind.ts markBehind and resolveSubject), never interval arithmetic:
 *  - behind_no_subject: a behind overlay with no `behind` mark on the frame and no picture under it whose subject is merely inactive or
 *    in a transition (those have their own rows) — every frame the title shows in front for lack of a subject;
 *  - behind_in_transition: a picture under it with an active subject is in a transition there (C6);
 *  - subject_track_loss: a picture under it has a tracked subject that is inactive there (C5);
 *  - behind_covered: a picture between a subject picture of `under` and the overlay has opacity < 1, a mask or a blend mode (C2);
 *  - subject_masked: a subject picture of `under` has a mask and the placed outline reaches past it (C1).
 * Ranges are timeline frames [start, end); at most MAX_TRACK_RUNS ranges per clip and code, then one summing row (as trackingIssues).
 * Every row: severity 'warning' (BEHIND_PREFLIGHT_SEVERITY), ids [overlay clip id, picture clip id(s), motion track id where one],
 * message BEHIND_PREFLIGHT_MESSAGES[code](name(clip), frames(a, b)), no fix (each needs judgement).
 */
import type { ProjectDocument } from '@pulseframe/core';
import type { PreflightIssue } from './preflight.ts';

/** True once W1 has built behindIssues. */
export const BEHIND_PREFLIGHT_BUILT = false;

export function behindIssues(doc: ProjectDocument, rate: { num: number; den: number }): PreflightIssue[] {
  void doc; void rate;
  return [];
}
