/**
 * Fixed data-testids of «יצירה» (wave 8 generate), shared by the interface (W3), the proof (generate-proof.ui.ts, checks 17–18) and the
 * a11y states the lead adds at integration (generate-empty, generate-running, generate-candidates, generate-refused). Lead contract: W3
 * puts exactly these on the elements named here. The tab itself keeps the drawer's own ids (`ai-tab` / `ai-tabpanel` with data-tab
 * "create", aiTools.recheck.ts AI_TABS gains 'create' first — W3, verify C10: no nesting of the four processing tabs).
 */
export const GENERATE_TESTIDS = {
  /** the «יצירה» panel (CreatePanel): the prompt box, the kind chips (`generate-kind-<task>`), the service / model / size / count selects, the estimate and sent lines, the not-tried line, «יצירה עכשיו» */
  panel: 'generate-panel', prompt: 'generate-prompt', kinds: 'generate-kinds', kind: (task: string) => `generate-kind-${task}`,
  service: 'generate-service', model: 'generate-model', size: 'generate-size', count: 'generate-count',
  estimate: 'generate-estimate', sentLine: 'generate-sent-line', notTried: 'generate-not-tried', overLimit: 'generate-over-limit', run: 'generate-run',
  /** the job row: stage, elapsed seconds, «ביטול», a refusal quoted after «השירות סירב:», a failure with its next step */
  job: 'generate-job', stage: 'generate-stage', elapsed: 'generate-elapsed', cancel: 'generate-cancel', refused: 'generate-refused', failure: 'generate-failure',
  /** the candidates strip: a listbox of options (`generate-candidate-<i>`, aria-selected), each with «בחירה», «לספרייה בלבד», «במקום הקליפ הנבחר» */
  candidates: 'generate-candidates', candidate: (i: number | string) => `generate-candidate-${i}`, choose: (i: number | string) => `generate-choose-${i}`,
  library: (i: number | string) => `generate-library-${i}`, replace: (i: number | string) => `generate-replace-${i}`, dismissAll: 'generate-dismiss-all',
  /** Settings › «חיבורים» › «יצירה» (GenerateConnectionCard): state, key field, forget, the agent-key line, terms, limits form, spent / held, release per held row */
  card: 'generate-card', cardState: 'generate-card-state', key: 'generate-key', keySave: 'generate-key-save', keyForget: 'generate-key-forget', usesAgentKey: 'generate-uses-agent-key',
  terms: 'generate-terms', perRequest: 'generate-per-request', monthly: 'generate-monthly', noMonthly: 'generate-no-monthly', limitsSave: 'generate-limits-save',
  spent: 'generate-spent', held: 'generate-held', release: (ledgerId: string) => `generate-release-${ledgerId}`,
  /** the Inspector entry for a selected still («שינוי התמונה במילים») */
  editByWords: 'generate-edit-by-words',
  error: 'generate-error', notBuilt: 'generate-not-built',
} as const;
