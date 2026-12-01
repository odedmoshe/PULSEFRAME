/**
 * Fixed data-testids of «מנועים» (wave 8 engines, round 1), shared by the interface (W3) and the proofs (engines-proof.ts and the a11y
 * states the lead adds at integration). Lead contract: W3 puts exactly these on the elements named here.
 */
export const ENGINES_TESTIDS = {
  /** Settings › «מנועים» (SettingsDialog, mounted only once ENGINES_UI_BUILT): the section, one row per engine with its state word */
  settings: 'settings-engines', row: (id: string) => `engines-row-${id}`, rowState: (id: string) => `engines-row-state-${id}`,
  /** the paragraph of what free-running engines can do (engines.settings.access) */
  access: 'engines-access',
  /** the media drawer's «מנועים» button (Library.tsx, mounted only once ENGINES_UI_BUILT) and the run dialog */
  entry: 'engines-entry', dialog: 'engines-dialog',
  /** a recipe tile (`engines-recipe-<id>`), its fields, the custom-command box (monospace, dir="ltr"), «הרצה», «עצירה» */
  recipe: (id: string) => `engines-recipe-${id}`, field: (key: string) => `engines-field-${key}`, custom: 'engines-custom', run: 'engines-run', stop: 'engines-stop',
  /** progress line, the result card, its stills, checks, warnings, «יומן ההרצה» (opens the LTR log panel), the three actions, dismiss */
  progress: 'engines-progress', result: 'engines-result', still: (output: string, i: number) => `engines-still-${output}-${i}`,
  checks: 'engines-checks', warnings: 'engines-warnings', log: 'engines-log', logPanel: 'engines-log-panel',
  place: 'engines-place', replace: 'engines-replace', replaceWhy: 'engines-replace-why', library: 'engines-library', dismiss: 'engines-dismiss',
  /** «הרצות אחרונות» (runs agents started appear here too) and a row (`engines-recent-<jobId>`) */
  recent: 'engines-recent', recentRow: (jobId: string) => `engines-recent-${jobId}`,
  /** the video-site link box (beside the run dialog): input, «ייבוא», the answer line */
  linkInput: 'engines-link-input', linkImport: 'engines-link-import', linkAnswer: 'engines-link-answer',
  /** the Inspector section of an engine result (InspectorObject; renders nothing for other clips): the script (LTR, editable), «עריכה ויצירה מחדש» */
  inspector: 'engines-inspector', inspectorScript: 'engines-inspector-script', remake: 'engines-remake',
} as const;
