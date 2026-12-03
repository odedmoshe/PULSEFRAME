/**
 * Fixed data-testids of the phone's pickup page (ADR-0035), for the proof's phone contexts (pickup-proof.ts) and the page's own
 * test. LEAD CONTRACT: W3's page.html / page.js put exactly these on the elements named here (the page cannot import this file:
 * it has no build step, so the test checks the page's text holds each id).
 */
export const PICKUP_PAGE_TESTIDS = {
  /** The film's name (dir="auto"), the line «MP4 · 48.2 מ״ב · 1:32», the save link `<a href="/f/<ticket>" download>` «שמירה לטלפון». */
  name: 'pickup-name', facts: 'pickup-facts', save: 'pickup-save',
  /** The live status line (role=status): claiming, a refusal's words, a network error. */
  status: 'pickup-status',
  /** The iPhone and Android guidance lines, and the not-encrypted sentence. */
  iphone: 'pickup-iphone', android: 'pickup-android', insecure: 'pickup-insecure-note', notEncrypted: 'pickup-not-encrypted',
  /** Shown when the page was opened without a token in the fragment: «סרקו את הקוד שעל המסך של המחשב». */
  noToken: 'pickup-no-token',
  /** The language toggle «English» / «עברית». */
  lang: 'pickup-lang',
} as const;
