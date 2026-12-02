/**
 * Fixed data-testids of «עקבו אחרי הדמות» (wave 8 subject), shared by the interface (W3), the proof (subject-proof.ui.ts check 15) and the
 * a11y states the lead adds at integration (subject-row, subject-keys in both themes and languages). Lead contract: W3 puts exactly these
 * on the elements named here and does not rename them.
 */
export const SUBJECT_TESTIDS = {
  /** the row in the format view (StageTools, after the format prism); data-state = idle | planning | done | refused; absent on the master view */
  row: 'subject-row',
  /** «עקבו אחרי הדמות»: asks the plan route and commits its operations as ONE transaction */
  follow: 'subject-follow',
  /** «לחצו על הדמות»: opens the existing TrackPicker on the master view (C11: the format crop may hide the subject) */
  pick: 'subject-pick',
  /** «כמה קרוב» (100–150 %) */
  framing: 'subject-framing',
  /** «המסגור חושב אוטומטית — עוד לא נבדק בעיניים» (shown after a plan, until the owner closes it) */
  unseen: 'subject-unseen',
  /** the result line («המסגור עוקב בקליפים: N») and the list of centred / skipped clips with one row per clip and its jump button */
  result: 'subject-result', centred: 'subject-centred', centredRow: (clipId: string) => `subject-centred-${clipId}`,
  /** the inspector list in the format section: «מפתחות בפורמט הזה: N», one row per key with «מחקו את המפתח», «ביטול העקיבה» */
  keys: 'subject-keys', keyRow: (index: number) => `subject-key-${index}`, keyDelete: (index: number) => `subject-key-delete-${index}`, clear: 'subject-keys-clear',
} as const;
