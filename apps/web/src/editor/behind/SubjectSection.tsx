/**
 * «הדמות בתמונה» in the Mask tab of a picture or video clip (wave 8 behind; behind-plan.md §3.6, cut to shapes only). Lead
 * pre-pass: the mount point (InspectorObject.tsx MaskTab, beside the privacy regions) and this empty stub; W3 builds: the shape kind
 * (ellipse, rectangle, shape by points), «לעקוב אחרי נקודה מסומנת» (motion tracks of THIS file only, as RedactControls lists them;
 * absent on a still: C7), «ריכוך קצוות» in px of a 1080 frame (stored as a fraction of the frame height, ≤ 0.01), «ציירו מחדש» (the
 * drawing mode with titleClipIds []), «הסירו את הדמות» (set_clip_subject null), the lost-frame count of a tracked shape, the effects
 * it does not follow, the crop note (C1), the honesty line and the moves line (C5). Refused cases are said in place (a multicam
 * segment: multicamNo). No choke control (cut). Mounted only when BEHIND_UI_BUILT.
 */
import type { MediaClip } from '@pulseframe/core';

export function SubjectSection({ clip }: { clip: MediaClip }) {
  void clip;
  return null;
}
