/**
 * Fixed data-testids of «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» (wave 8 interchange), shared by the interface (W3), the proof
 * (interchange-proof.ts I13, editor-interactions rows) and the a11y states the lead adds at integration (handoff-open, import-plan,
 * import-missing). Lead contract: W3 puts exactly these on the elements named here. `file-handoff` and `file-import-timeline` are the
 * File menu items the plan named (plan §3.7).
 */
export const INTERCHANGE_TESTIDS = {
  /** the two File menu items (InterchangeMenuItems, mounted in Header.tsx FileMenu after the growing item) */
  menuExport: 'file-handoff', menuImport: 'file-import-timeline',
  /** the export dialog: the format radio group, one card per format (`interchange-format-<format>`), the sequence and linked-format choosers, the not-tried line, the notes list with its rows and jump buttons, the downloads */
  exportDialog: 'interchange-export', formats: 'interchange-formats', format: (f: string) => `interchange-format-${f}`,
  sequence: 'interchange-sequence', variant: 'interchange-variant', notTried: 'interchange-not-tried', relinkThere: 'interchange-relink-there',
  notes: 'interchange-notes', note: (code: string) => `interchange-note-${code}`, noteJump: (code: string) => `interchange-note-jump-${code}`,
  download: 'interchange-download', downloadCaptions: 'interchange-download-captions',
  /** the import dialog: the file picker / drop zone, the summary and rate lines, the media rows (`interchange-media-<ref>`, data-how) with their asset select, «לבדוק שוב», the notes, «ייבוא כרצף חדש» */
  importDialog: 'interchange-import', file: 'interchange-file', summary: 'interchange-summary', rateLine: 'interchange-rate-line', found: 'interchange-found',
  media: 'interchange-media', mediaRow: (ref: string) => `interchange-media-${ref}`, mediaSelect: (ref: string) => `interchange-media-select-${ref}`,
  checkAgain: 'interchange-check-again', importNotes: 'interchange-import-notes', importButton: 'interchange-import-button',
  /** errors and the not-built state */
  error: 'interchange-error', notBuilt: 'interchange-not-built',
} as const;
