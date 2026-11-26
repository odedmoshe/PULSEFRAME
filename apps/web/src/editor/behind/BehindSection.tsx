/**
 * «מאחורי הדמות» in the Place tab of a title or drawing (wave 8 behind; behind-plan.md §3.6). Lead pre-pass: the mount point
 * (InspectorObject.tsx PlaceTab) and this empty stub; W3 builds it against core subject.ts (BEHIND_OPS, BEHIND_SENTENCES), the
 * engine's describeMoment `behind` / `subject`, the ids of behind.testids.ts and the words of behind.strings.ts:
 *  - the toggle «מאחורי הדמות» / «החזירו לפני הדמות» (aria-pressed; set_clip_behind);
 *  - when no picture under the title at the playhead has a subject: «סמנו את הדמות» opens the drawing mode on the topmost picture
 *    below at the playhead with titleClipIds = [this clip], so Enter commits ONE [set_clip_subject, set_clip_behind] (one undo);
 *  - the pictures it passes behind at the playhead, and the state lines (no subject — C16's wording —, transition, covered,
 *    track lost, masked), each with its data-state.
 * HONEST UNTIL BUILT: InspectorObject.tsx mounts the section only when BEHIND_UI_BUILT is true and the engine is built
 * (BEHIND_GRAPH_BUILT and BEHIND_COVERAGE_BUILT), so the owner never meets a toggle that changes nothing on the picture.
 */
import type { DrawnClip, TextClip } from '@pulseframe/core';

/** True once W3 has built the Place and Mask blocks, the picker and the outline. */
export const BEHIND_UI_BUILT = false;

export function BehindSection({ clip }: { clip: TextClip | DrawnClip }) {
  void clip;
  return null;
}
