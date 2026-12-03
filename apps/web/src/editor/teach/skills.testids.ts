/**
 * Fixed data-testids of «מיומנויות» (wave 8 skills; skills-plan.md §3.6 after the verifier's and the lead's cuts: no import/export
 * interface, no run-view draft). Shared by the components (W3) and the proofs (proof:editor-interactions rows, audit:a11y states
 * skill-save, skill-dialog, skill-list, skill-empty). W3 puts exactly these on the elements named and may add ids at the end.
 * A repeated element repeats its id and carries a data-* attribute (data-skill-id, data-state, data-code).
 */
export const SKILLS_TESTIDS = {
  // in the teach dialog «החילו גם על…»: «שמירה כמיומנות…», the inline name field, its save, a refusal beside it
  saveAs: 'skill-save-as', nameField: 'skill-name-field', save: 'skill-save', saveError: 'skill-save-error',
  // the palette's «הפעלת מיומנות…» dialog: the dialog, the list, one row (data-skill-id; data-state = ok | unavailable | op-changed), its radio
  dialog: 'skill-dialog', list: 'skill-list', row: 'skill-row', pick: 'skill-pick', empty: 'skill-empty',
  // «על מה להפעיל» (the selector words), «מחיקה» on a row, «החלה על N קליפים», «לא נבדק», a refusal, «אף קליף לא מתאים»
  applyTo: 'skill-apply-to', remove: 'skill-delete', apply: 'skill-apply', notChecked: 'skill-not-checked', error: 'skill-error', nothingMatched: 'skill-nothing-matched',
  // added by W3: the dialog's close, the part words of a row, the targets (a tick per selected clip, or the saved kind in words), the dry run's
  // summary and per-clip rows (data-clip-id; data-state = applies | partly | skipped; a skip inside one has data-code), the reading and stale states,
  // the skill needs clips, and one line per warning beside «שמירה כמיומנות…»
  close: 'skill-close', parts: 'skill-parts', targets: 'skill-targets', target: 'skill-target', targetTick: 'skill-target-tick', targetsKind: 'skill-targets-kind',
  needClips: 'skill-need-clips', summary: 'skill-summary', rows: 'skill-run-rows', rowLine: 'skill-run-row', rowSkip: 'skill-run-row-skip', loading: 'skill-loading', stale: 'skill-stale',
  saveWarning: 'skill-save-warning', rowMark: 'skill-row-mark',
  // added by the integrator: version 1 searched the main sequence only (the answer's `sequence.notSearched`)
  notSearched: 'skill-not-searched',
} as const;
export type SkillsTestId = (typeof SKILLS_TESTIDS)[keyof typeof SKILLS_TESTIDS];
