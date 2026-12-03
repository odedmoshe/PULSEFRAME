/**
 * Fixed data-testids of «פרסום» (wave 8 publish), shared by the interface (W3) and the proof (publish-proof.ts check P12 and the a11y
 * states the lead adds at integration). Lead contract: W3 puts exactly these on the elements named here.
 */
export const PUBLISH_TESTIDS = {
  /** «פרסום…» on the export sheet's finished file card (ExportSheet.tsx FileCard; mounted only once PUBLISH_UI_BUILT) */
  open: 'publish-open',
  /** the step / dialog, the destination chips (`publish-dest-<id>`, roving tabindex) and its state word */
  step: 'publish-step', destination: (id: string) => `publish-dest-${id}`, destinationState: (id: string) => `publish-dest-state-${id}`,
  /** a form field rendered from core PUBLISH_RULES (`publish-field-<fieldId>`), its counter (chars / bytes) and its issue line */
  field: (id: string) => `publish-field-${id}`, counter: (id: string) => `publish-counter-${id}`, issue: (id: string) => `publish-issue-${id}`,
  /** the warnings block (publish_outward first; never a blocker), the terms rows (quoted, with links) */
  warnings: 'publish-warnings', terms: 'publish-terms',
  /** the thumbnail: «יצירה מהפריים הנוכחי» (a PNG export of the frame under the playhead), its picture, «בלי תמונה ממוזערת משלכם» */
  thumbFromFrame: 'publish-thumb-frame', thumbImage: 'publish-thumb-image', thumbNone: 'publish-thumb-none',
  /** «פרסום» (send), the progress line with its stage, «ביטול», the result (link or folder name), the failure line */
  send: 'publish-send', progress: 'publish-progress', cancel: 'publish-cancel', result: 'publish-result', resultLink: 'publish-result-link', failure: 'publish-failure',
  /** Settings › «חיבורים» (SettingsDialog, mounted only once PUBLISH_UI_BUILT): the YouTube card and the folder card */
  connections: 'publish-connections', youtubeCard: 'publish-connect-youtube', clientId: 'publish-connect-client-id', clientSecret: 'publish-connect-client-secret',
  saveClient: 'publish-connect-save-client', forgetClient: 'publish-connect-forget-client', signIn: 'publish-connect-sign-in', signInLink: 'publish-connect-sign-in-link', signOut: 'publish-connect-sign-out',
  folderCard: 'publish-connect-folder', folderInput: 'publish-connect-folder-input', folderSave: 'publish-connect-folder-save',
} as const;
