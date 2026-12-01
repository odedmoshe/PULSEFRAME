/**
 * «לטלפון ב־QR» — one finished export file, fetched by the owner's phone over the home network after scanning a QR code
 * (ADR-0035, amends ADR-0002 and ADR-0023). The shapes every side shares: the door (apps/server/src/pickup.ts), the editor's
 * routes (apps/server/src/pickupRoutes.ts), the editor's dialog (apps/web/src/editor/pickup/) and the phone page
 * (apps/server/src/pickup-page/). Pure data, the limits with their reasons, and one pure mapping (pickupStatus). No I/O.
 *
 * LEAD CONTRACT (wave 8 pre-pass). The security verifier's corrections C1–C12 (.artifacts/wave8/pickup-verify.md) and the lead's
 * decisions (.artifacts/wave8/decisions.md, `pickup`) WIN over the plan. Cut from version 1: `/v/` «פתיחה לצפייה», device slots
 * 2–3, the «קבצים מוכנים» list and its route, the PIN, ETag/If-Range validators (Last-Modified stays), the size hint.
 * The door's wire rules, as tables a proof can iterate, are in apps/server/src/pickupContracts.ts.
 *
 * Nothing here is a secret except PickupLinkView.url, which goes to the owner's own session only and only while the link
 * waits for a phone. A link is a transient credential held in server memory: it is never in a document, a job row, an archive,
 * a backup, a log line or an event.
 */

// ---------------------------------------------------------------------------------------------------------------------------
// Limits, each with its reason. The door reads them through apps/server/src/pickupContracts.ts PICKUP_DEFAULTS; nothing reads
// them from the environment, and only the proof's launcher may shorten the two lifetimes (startServer deps.pickupLimits).
// ---------------------------------------------------------------------------------------------------------------------------
/** Random bytes of the link token in the QR's URL fragment (128 bits, 22 base64url characters): guessing is hopeless, and the fragment is never sent by the browser except in the /hello body. */
export const PICKUP_TOKEN_BYTES = 16;
/** Random bytes of the ticket the one device gets at its claim (256 bits, 43 base64url characters): the only credential of GET/HEAD /f/<ticket>. */
export const PICKUP_TICKET_BYTES = 32;
/** The ticket in a door path: exactly 43 base64url characters (no padding, no `%`, no `.`). */
export const PICKUP_TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** The token in a QR URL: exactly 22 base64url characters. (/hello accepts any 1–128 character string and counts a wrong one.) */
export const PICKUP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** Ten minutes to claim: the drop's unclaimed window the owner already approved (ADR-0023). An unclaimed link closes 'expired'. */
export const PICKUP_CLAIM_MS = 600_000;
/** Thirty minutes at most from issue, claimed or not: a 2 GiB file at about 2 MB/s takes about 17 minutes (an assumed rate, not measured). Closes 'max-life'. */
export const PICKUP_MAX_LIFE_MS = 1_800_000;
/** ONE device per code (C1, drop parity): the token dies at the first claim; another device gets 409 link_used. A partner's phone gets «קוד חדש». */
export const PICKUP_MAX_DEVICES = 1;
/** At most three live links on this server at once, across projects (409 too_many_links): more is distribution, not a pickup. */
export const PICKUP_MAX_LIVE = 3;
/** Counted wrong answers from ONE peer before that peer is refused (403 locked) for the listener's life. */
export const PICKUP_MAX_BAD_PER_PEER = 3;
/** Counted wrong answers on the listener in all before every live link closes 'locked' (drop parity; a neighbour can therefore close the owner's links: ADR-0035 says so). */
export const PICKUP_MAX_BAD = 5;
/** Bytes one device may be sent per link: PICKUP_BUDGET_FACTOR × size + PICKUP_BUDGET_EXTRA_BYTES (download managers re-request ranges); past it 429 budget_spent. Stops one ticket pulling the file endlessly. */
export const PICKUP_BUDGET_FACTOR = 4;
export const PICKUP_BUDGET_EXTRA_BYTES = 1024 ** 2;
/** Connections on the door in all; one peer holds at most half (drop parity: evictFor/cutOthers, C5). */
export const PICKUP_MAX_CONNECTIONS = 16;
/** A connection from a peer that is not a claimed device lives at most this long from accept (the drop's slowloris clock, C5). */
export const PICKUP_UNCLAIMED_CONNECTION_MS = 30_000;
/** A socket with nothing read and nothing written for this long is destroyed (a paused reader). A slow reader that keeps reading is cut only when its link ends. */
export const PICKUP_IDLE_SOCKET_MS = 60_000;
/** Requests one socket may carry (C5: no pipelined pile of file answers); Node closes the socket after the last one. */
export const PICKUP_MAX_REQUESTS_PER_SOCKET = 8;
/** POST /hello body bytes. */
export const PICKUP_MAX_HELLO_BYTES = 512;
/** A Range header longer than this is ignored and the whole file is sent (C11). */
export const PICKUP_MAX_RANGE_HEADER_BYTES = 64;
/** A closed link's view stays in the owner's GET this long, so a reloaded editor still reads «נשלח במלואו · 20:14». */
export const PICKUP_CLOSED_VIEW_MS = 600_000;
/** The door remembers the token and ticket digests of this many most recent links for the server process's life (C3: a known but void credential answers 410 and is never counted, also after the listener that issued it closed). */
export const PICKUP_REMEMBERED_LINKS = 32;
/** The file name in Content-Disposition `filename*` and the page: at most this many characters (UTF-16 units) before `.<ext>` (C4). */
export const PICKUP_NAME_MAX_CHARS = 80;
/** What the door may send: the export formats of the server route (export.ts). Captions, credits, bundles and blobs never. */
export const PICKUP_SENDABLE_MIME = ['video/mp4', 'video/webm', 'image/png', 'image/jpeg', 'image/gif', 'audio/wav'] as const;
export type PickupSendableMime = (typeof PICKUP_SENDABLE_MIME)[number];
/** The phone page's title, fixed: never the film's name (C2). */
export const PICKUP_PAGE_TITLE = 'PULSEFRAME · קבלת קובץ / Receive a file';

// ---------------------------------------------------------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------------------------------------------------------
/** waiting = no device claimed; sending = the one device claimed and has not been sent every byte yet; closed. */
export type PickupState = 'waiting' | 'sending' | 'closed';
/**
 * Why a link closed. In-flight file answers are destroyed at once for every reason except 'sent' (C9): with 'sent' the device's
 * own answers still running may finish (they end at the original closesAt at the latest).
 *   expired          not claimed within PICKUP_CLAIM_MS
 *   max-life         PICKUP_MAX_LIFE_MS after issue
 *   owner            DELETE …/pickup/:pickupId («ביטול הקוד», or the dialog closed while the link still waits)
 *   replaced         a new link for the same job («קוד חדש»), or a new link on another address (every live link)
 *   sent             the device's finished answers cover every byte [0, size)
 *   locked           PICKUP_MAX_BAD counted wrong answers on the listener (every live link)
 *   file-gone        the job row, the file or its size changed (checked on every claim and every byte request)
 *   project-deleted  the project was deleted (store.events 'projects' { change: 'deleted' })
 *   shutdown         the server stopped
 */
export const PICKUP_CLOSE_REASONS = ['expired', 'max-life', 'owner', 'replaced', 'sent', 'locked', 'file-gone', 'project-deleted', 'shutdown'] as const;
export type PickupCloseReason = (typeof PICKUP_CLOSE_REASONS)[number];
/** Close reasons whose in-flight answers are cut at once (every one but 'sent'). */
export const PICKUP_CUTS_IN_FLIGHT: Readonly<Record<PickupCloseReason, boolean>> = {
  expired: true, 'max-life': true, owner: true, replaced: true, sent: false, locked: true, 'file-gone': true, 'project-deleted': true, shutdown: true,
};
/** Why a finished job cannot be sent (409 not_sendable, `details.reason`). */
export const PICKUP_NOT_SENDABLE_REASONS = ['not_an_export', 'not_finished', 'browser_route', 'file_missing', 'type_not_sendable'] as const;
export type PickupNotSendableReason = (typeof PICKUP_NOT_SENDABLE_REASONS)[number];

// ---------------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------------
/** The one device that claimed the link. `ip` goes to the owner's own session only (so the owner can recognise an unknown phone, C1); it is never logged. */
export interface PickupDeviceView {
  ip: string;
  claimedAt: string;
  /** When its finished answers first covered every byte; null until then. «נשלח במלואו» = handed to the network, never "kept by the phone". */
  sentInFullAt: string | null;
  /** Bytes of the file handed to the network for this device so far (all its file answers, aborted ones included; a resumed range counts again): the dialog's «נשלחו … מתוך …». */
  bytesSent: number;
}
/**
 * SSE event `pickup` on the project's event stream, to the owner's own session only (isOwnerSession; never an agent, an
 * observer or a propose grant), on every change: open, claim, re-claim, sent, close. Never a token, a ticket, a url or the film's name.
 */
export interface PickupEventView {
  pickupId: string; projectId: string; jobId: string;
  state: PickupState; closeReason: PickupCloseReason | null;
  /** ISO UTC. claimUntil = issuedAt + PICKUP_CLAIM_MS; closesAt = issuedAt + PICKUP_MAX_LIFE_MS. */
  issuedAt: string; claimUntil: string; closesAt: string; closedAt: string | null;
  device: PickupDeviceView | null;
  /** The size of the one file this link sends, in bytes. */
  fileBytes: number;
}
/** The owner's view of one link (POST/GET/DELETE …/pickup). `url` = `http://<address>:<port>/#<token>` while 'waiting', else null (C1). */
export interface PickupLinkView extends PickupEventView { address: string; port: number; url: string | null }
/** GET /api/v1/projects/:id/pickup: this project's live links and those closed within PICKUP_CLOSED_VIEW_MS, newest first; and the addresses the owner may choose (preferred first). */
export interface PickupOwnerView {
  pickups: PickupLinkView[];
  addresses: { address: string; netmask: string; interfaceName: string; preferred: boolean }[];
}
/** POST /api/v1/projects/:id/pickup body (strict: exactly these two keys). */
export interface PickupOpenBody { jobId: string; address: string }
/**
 * POST /hello → 200 on the door: the claim answer the phone page shows. The film's name reaches the phone ONLY here and in
 * Content-Disposition, after a correct claim. No job id, project id, hash or address.
 *   name      the cleaned and cut name WITHOUT the extension (pickupNet.ts pickupFileName: the file is saved as `${name}.${ext}`)
 *   seconds   floor(frames × den / num) in integers from the export's manifest; null for a picture
 *   width/height of the file as exported (null when the job does not record them)
 *   closesInSeconds  ceil((closesAt − now) / 1000)
 */
export interface PickupHelloResponse {
  ticket: string; name: string; ext: string; mimeType: PickupSendableMime; bytes: number;
  seconds: number | null; width: number | null; height: number | null; closesInSeconds: number;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Words (the verifier's wording, C10). The dialog reads these through pickupStatus; packages/i18n/src/pickup.ts holds the rest.
// ---------------------------------------------------------------------------------------------------------------------------
/** The status line's key for a view: one per state, one per close reason. */
export type PickupStatusKey = 'waiting' | 'sending' | 'sent' | 'expired' | 'owner' | 'replaced' | 'locked' | 'file-gone' | 'project-deleted' | 'shutdown';
export const PICKUP_STATUS_WORDS: Readonly<Record<'he' | 'en', Readonly<Record<PickupStatusKey, string>>>> = {
  he: {
    waiting: 'ממתין לטלפון', sending: 'בשליחה…', sent: 'נשלח במלואו', expired: 'פג תוקף', owner: 'בוטל',
    replaced: 'הוחלף בקוד חדש',
    locked: 'נסגר אחרי כמה ניסיונות עם קוד שגוי. אם זה לא הייתם אתם, ייתכן שמישהו אחר ברשת ניסה. אפשר ליצור קוד חדש.',
    'file-gone': 'הקובץ כבר לא שמור במחשב', 'project-deleted': 'הפרויקט נמחק', shutdown: 'התוכנה נסגרה והקוד נסגר איתה',
  },
  en: {
    waiting: 'Waiting for the phone', sending: 'Sending…', sent: 'Sent in full', expired: 'Expired', owner: 'Canceled',
    replaced: 'Replaced by a new code',
    locked: 'Closed after several tries with a wrong code. If that was not you, someone else on the network may have tried. You can make a new code.',
    'file-gone': 'The file is no longer stored on this computer', 'project-deleted': 'The project was deleted', shutdown: 'The program closed and the code closed with it',
  },
};
/** The status key of a view: its state while live; its close reason once closed ('expired' and 'max-life' both read «פג תוקף»). */
export function pickupStatus(view: Pick<PickupEventView, 'state' | 'closeReason'>): PickupStatusKey {
  if (view.state === 'waiting') return 'waiting';
  if (view.state === 'sending') return 'sending';
  switch (view.closeReason) {
    case 'sent': return 'sent';
    case 'expired': case 'max-life': return 'expired';
    case 'owner': return 'owner';
    case 'replaced': return 'replaced';
    case 'locked': return 'locked';
    case 'file-gone': return 'file-gone';
    case 'project-deleted': return 'project-deleted';
    case 'shutdown': case null: default: return 'shutdown';
  }
}
/** Error codes of the pickup routes on the main listener that are new in this track; each has an `error.code.<code>` headline (packages/i18n/src/pickup.ts). */
export const PICKUP_API_ERROR_CODES = ['pickup_not_built', 'pickup_listen_failed', 'pickup_not_found', 'not_sendable', 'too_many_links', 'job_not_found'] as const;
export type PickupApiErrorCode = (typeof PICKUP_API_ERROR_CODES)[number];
