/**
 * Fixed data-testids of «לטלפון ב־QR» in the editor (wave 8 pickup; ADR-0035), shared by the components (W2) and the proof
 * (pickup-proof.ts K19, W3) and the a11y audit. LEAD CONTRACT: W2 puts exactly these on the elements named here.
 * The phone's own page has its ids in apps/server/src/pickup-page/testids.ts.
 */
export const PICKUP_TESTIDS = {
  /** The «לטלפון ב־QR» button: on the export sheet's file card (beside export-download), on each Deliver recent row and on each finished Deliver job row. Owner session only; hidden until built. */
  openFileCard: 'pickup-open-file-card', openRecent: 'pickup-open-recent', openJob: 'pickup-open-job',
  /** The dialog, its address picker (preferred first; shows `address (interfaceName)`), «הצגת קוד», the QR plate (an svg). */
  dialog: 'pickup-dialog', address: 'pickup-address', start: 'pickup-start', qr: 'pickup-qr',
  /** The file line (format · size · length), the status line (role=status, core pickupStatus words), the countdown (not a live region), the device line «התקבל במכשיר אחד · {ip}». */
  file: 'pickup-file', status: 'pickup-status', countdown: 'pickup-countdown', device: 'pickup-device',
  /** «ביטול הקוד», «קוד חדש», the dialog's close button (✕; while waiting it cancels the link), the disclosure «מה נפתח לרשת?». */
  cancel: 'pickup-cancel', renew: 'pickup-new', close: 'pickup-close', disclosure: 'pickup-disclosure',
  /** The home-network-only sentence (C8), the not-encrypted sentence, «לא נוסה עדיין על טלפון אמיתי», the Windows/VPN hints. */
  homeOnly: 'pickup-home-only', notEncrypted: 'pickup-not-encrypted', notTried: 'pickup-not-tried', hint: 'pickup-hint',
  /** An honest state in place of a code (a refusal of POST …/pickup: pickup.problem.<code or reason>). */
  problem: 'pickup-problem',
} as const;
