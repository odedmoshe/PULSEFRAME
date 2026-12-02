/**
 * Fixed data-testids of «מאחורי הדמות» (wave 8 behind; behind-plan.md §3.6 with behind-verify.md), shared by the behind components
 * (W3) and the proofs (behind-proof.ts, the a11y audit). Lead contract: W3 puts exactly these on the elements named here and does not
 * rename or remove one (it may add ids at the end). A repeated element repeats its id and carries a data-* attribute
 * (data-clip-id, data-shape, data-state, data-index).
 */
export const BEHIND_TESTIDS = {
  // the Place tab block of a title or drawing (BehindSection): the toggle «מאחורי הדמות» / «החזירו לפני הדמות» (aria-pressed), the
  // line naming the pictures it passes behind at the playhead, «סמנו את הדמות», and the state lines (data-state = no-subject |
  // transition | covered | track-lost | masked)
  section: 'behind-section', toggle: 'behind-toggle', under: 'behind-under', markOpen: 'behind-mark-open', state: 'behind-state',
  // the Mask tab block of a picture (SubjectSection): shape kind (data-shape), follow select, feather, «ציירו מחדש», «הסירו את
  // הדמות», the lost-frame count, the honesty line, the moves line (C5), the effects it does not follow
  subjectSection: 'behind-subject-section', subjectShape: 'behind-subject-shape', subjectFollow: 'behind-subject-follow', subjectFeather: 'behind-subject-feather',
  subjectRedraw: 'behind-subject-redraw', subjectRemove: 'behind-subject-remove', subjectLost: 'behind-subject-lost', honesty: 'behind-honesty', moves: 'behind-moves',
  notFollowed: 'behind-not-followed',
  // the monitor's drawing mode «סמנו את הדמות» (SubjectPicker; dir=ltr geometry): the overlay, its instruction line, a placed point
  // (data-index), the keyboard cursor, the live region («נקודה 3»), Done, Cancel, the shape kind switch (data-shape)
  picker: 'behind-picker', pickerHelp: 'behind-picker-help', pickerPoint: 'behind-picker-point', pickerCursor: 'behind-picker-cursor', pickerLive: 'behind-picker-live',
  pickerDone: 'behind-picker-done', pickerCancel: 'behind-picker-cancel', pickerShape: 'behind-picker-shape',
  // the dashed outline on the monitor while the title or the picture is selected (SubjectOutline; data-clip-id of the picture)
  outline: 'behind-outline',
} as const;
export type BehindTestId = (typeof BEHIND_TESTIDS)[keyof typeof BEHIND_TESTIDS];
