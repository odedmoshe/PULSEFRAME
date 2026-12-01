/**
 * «לטלפון ב־QR» — the phone pickup door (ADR-0035, amends ADR-0002 and ADR-0023): the server-side CONTRACT. W1 builds the door
 * (pickup.ts, pickupNet.ts) and the editor's routes (pickupRoutes.ts) against it; W3 writes the proof (packages/evals/src/
 * pickup-proof.ts) and the attack checks FROM THIS FILE AND pickup-verify.md ONLY, without reading pickup.ts or pickupNet.ts.
 * So every rule is stated here as a testable sentence, and the tables below are what a proof iterates. The shared shapes are in
 * packages/core/src/pickupView.ts. LEAD-OWNED (pre-pass, frozen for the builders: a builder who needs a change reports it).
 *
 * The verifier's corrections C1–C12 (.artifacts/wave8/pickup-verify.md) and the lead's decisions (decisions.md, `pickup`) WIN
 * over the plan. Version 1 has NO `/v/`, NO device slots 2–3, NO «קבצים מוכנים» list or route, NO PIN, NO ETag, NO size hint.
 *
 * ============================================================================================================================
 * 1. WHAT EXISTS
 * ============================================================================================================================
 * - A link = an owner-issued, in-memory credential for ONE finished server-route export file of one project, for ONE device.
 *   Only the owner's own session (assistant/contract.ts isOwnerSession: kind 'user' and actor 'user:local') creates, sees or
 *   closes one. Agents, observer and propose grants, MCP and the phone drop can never create, see or close a link, or learn that
 *   one exists: every editor route answers them 403 owner_required BEFORE the project, the job or the body is read, the SSE
 *   event goes to the owner's session only, and MCP has no tool, resource or description that mentions it.
 * - The door = its own node:http listener (never Hono, never the main app's routes, cookies, tokens or Auth), on
 *   cfg.pickupPort (PF_PICKUP_PORT, default 8789; 0 = any free port), bound with { host: <address>, port, exclusive: true } to
 *   the ONE address the owner picked. It exists ONLY while at least one link is live: before the first link and after the last
 *   one closes a TCP connect to the port is refused.
 *
 * ============================================================================================================================
 * 2. THE BIND RULE (C8) — inside the door, not in a route
 * ============================================================================================================================
 * - PickupDoor.open() itself computes candidateAddresses(interfaces(), admitAddresses, preferred) (dropNet.ts, the drop's own
 *   list: RFC 1918 IPv4 of a non-internal interface, plus admitAddresses) and refuses: an empty list → 409 no_private_network;
 *   an address not in the list (127.0.0.9, 8.8.8.8, 0.0.0.0, an IPv6 address, a host name) → 400 invalid_address. Nothing is
 *   bound in either case. admitAddresses = cfg.dropAdmitAddresses (proof launchers only; never from the environment).
 * - All live links share the one listener and its address. A link opened on ANOTHER address closes every live link with
 *   'replaced' (their in-flight answers are cut), closes the listener, and binds the new address.
 * - A listen error (EADDRINUSE, EACCES, a squatter on 0.0.0.0:<port>) → 503 pickup_listen_failed with details { port };
 *   no link is created and nothing stays bound. The log line names the port and the error code only.
 * - The peer of every connection must be inside the bound address's subnet (sameSubnet(peer, address, netmask)), checked when
 *   the connection is accepted (else destroyed before anything is parsed) and again on every request.
 *
 * ============================================================================================================================
 * 3. EVERY REQUEST ON THE DOOR, IN THIS ORDER (each step's refusal is NOT counted as a wrong answer unless it says so)
 * ============================================================================================================================
 *   1. peer inside the bound subnet                                             else the socket is destroyed
 *   2. the request target starts with '/' (an absolute-form `GET http://evil/…` is refused)   else 404
 *      and Host is exactly `<address>:<port>` (PICKUP_HOST_CASES)                            else 404
 *   3. fetch metadata and Origin (PICKUP_FETCH_RULES)                                         else 403 forbidden
 *   4. the peer is not locked out (≥ PICKUP_MAX_BAD_PER_PEER counted wrong answers)           else 403 locked
 *   5. the token bucket of the route's class for the peer IP (PICKUP_DEFAULTS buckets)        else 429 rate_limited + Retry-After
 *   6. the exact route table PICKUP_ROUTES (method AND path; PICKUP_PATH_CASES)               else 404
 *   7. the route's own rules (below)
 * 404 answers have an EMPTY body, Content-Length: 0 and Connection: close. Every refusal with a code has the body
 * `{"error":{"code":"<PickupWireErrorCode>"}}` and nothing else, Content-Type application/json; charset=utf-8, and
 * Connection: close. No answer carries a project id or name, a job id, a hash, an address, a token or a ticket in an error.
 *
 * ============================================================================================================================
 * 4. THE ROUTES
 * ============================================================================================================================
 * GET /     req.url exactly '/' (so `/?key=…` is 404); no body (a Content-Length other than 0 or any Transfer-Encoding → 400
 *           invalid_request). 200 text/html; charset=utf-8, the page (pickup-page/index.ts loadPickupPage), its CSP. The page is
 *           byte-identical for every link and holds nothing about any file (no name, job id, size).
 * POST /hello
 *           Content-Type media type exactly application/json (parameters allowed), body ≤ PICKUP_MAX_HELLO_BYTES, a JSON object
 *           with exactly one key `token` whose value is a string of 1–128 characters; anything else → 400 invalid_request (not
 *           counted). Then the token's SHA-256 digest is compared (timingSafeEqual) against EVERY live link's and every
 *           remembered link's token digest, always all of them:
 *             a live 'waiting' link            → CLAIM: a new 256-bit ticket bound to this peer IP; the link becomes 'sending';
 *                                                 its plain token is dropped (url null in every view from now on); the peer's
 *                                                 connections lose the unclaimed clock and every connection of every other
 *                                                 peer that is not a claimed device is cut (C5); 200 PickupHelloResponse.
 *             a live 'sending' link, same IP   → RE-CLAIM (a reloaded page): a new ticket; the old one becomes VOID; 200.
 *             a live 'sending' link, other IP  → 409 link_used (not counted) (C1).
 *             a closed or remembered link      → 410 link_closed (not counted).
 *             no digest matches                → 401 code_invalid, COUNTED.
 *           Before answering, the job, file and project are re-checked; a change closes the link 'file-gone' and answers 410
 *           file_gone. A waiting link whose claimUntil has passed closes 'expired' and answers 410 link_closed.
 * GET|HEAD /f/<ticket>
 *           <ticket> matches PICKUP_TICKET_PATTERN (43 base64url characters), no query string, no trailing slash; else 404
 *           (not counted). `Sec-Fetch-Dest`, when present, must not be one of PICKUP_REFUSED_FETCH_DEST → 403 forbidden.
 *           The ticket's digest:
 *             the current ticket of a live link, from the device's IP   → the file (below)
 *             the current ticket of a live link, from ANOTHER IP        → 401 ticket_invalid (not counted: it was issued)
 *             a VOID ticket of a live link (replaced by a re-claim)     → 410 ticket_replaced (not counted) (C3)
 *             any ticket of a closed or remembered link                 → 410 link_closed (not counted) (C3)
 *             a well-formed ticket this door never issued               → 401 ticket_invalid, COUNTED
 *           Then the job row, the file's existence and its size (= job.output.bytes) and the project are re-checked: any change
 *           → 410 file_gone and the link closes 'file-gone'. Then the byte budget (§6), then the range (§5).
 *           Answers: 200 whole | 206 one range | 416 (PICKUP_ROUTE_HEADERS.unsatisfiable, empty body) | 401 | 403 | 410 | 429.
 *           HEAD: the same status and headers as the GET would have, no body; it counts against the file bucket, never against
 *           the byte budget and never toward "sent in full".
 * Wrong answers (COUNTED): an unknown token on /hello, an unknown well-formed ticket on /f/. Each adds one to the peer's count
 * and to the listener's count. The request AFTER a peer's PICKUP_MAX_BAD_PER_PEER-th counted wrong answer (from any route) gets
 * 403 locked, for the listener's life. At PICKUP_MAX_BAD counted wrong answers on the listener in all, every live link closes
 * 'locked' (the answer to that request is still written: 401). Nothing else is ever counted: not 400, 403, 404, 409, 410, 429.
 * The owner's pf_session cookie, the owner key, an agent bearer or any Authorization header grant nothing on the door and
 * change nothing (a /hello with a cookie and a wrong token is 401 code_invalid, counted, like any wrong token).
 *
 * ============================================================================================================================
 * 5. RANGES (C11; RFC 9110) — see PICKUP_RANGE_CASES
 * ============================================================================================================================
 * - Only one form is parsed: the whole header value matches /^bytes=(\d{1,15})?-(\d{1,15})?$/ (lowercase `bytes`, no spaces,
 *   no comma) and is at most PICKUP_MAX_RANGE_HEADER_BYTES long. Anything else — several ranges, a comma, spaces, another unit,
 *   `bytes=-`, a first-pos larger than the last-pos, a longer header, two Range headers (Node joins them with ', ') — is
 *   IGNORED: 200 with the whole file. 416 only for an unsatisfiable well-formed range: first-pos ≥ size, or `bytes=-0`.
 * - `bytes=a-b` → [a, min(b, size−1)]; `bytes=a-` → [a, size−1]; `bytes=-n` (n > 0) → [max(0, size−n), size−1].
 *   206 carries `Content-Range: bytes <s>-<e>/<size>` and `Content-Length: e−s+1`.
 * - If-Range: honoured only as an exact string match of the Last-Modified value this door sends for the file; any other value
 *   (an ETag, another date) → the Range is ignored and the whole file is sent. No ETag is ever sent.
 *
 * ============================================================================================================================
 * 6. "SENT IN FULL" AND THE BUDGET
 * ============================================================================================================================
 * - A GET answer adds its byte interval to the device's covered set ONLY when its response emitted 'finish' (every byte handed
 *   to the operating system); an aborted answer adds nothing; HEAD adds nothing. Intervals are merged; at most 64 are kept (past
 *   that a range is served but not counted: counting can only under-report). When the covered set is exactly [0, size) the
 *   device's sentInFullAt is set and the link closes 'sent' (its own answers still in flight may finish; §7).
 * - Budget: bytes WRITTEN to the device's sockets for file answers (aborted answers included), per link. A GET whose answer
 *   length (Content-Length) is more than budget − written gets 429 budget_spent (not counted); budget = PICKUP_BUDGET_FACTOR ×
 *   size + PICKUP_BUDGET_EXTRA_BYTES. Once written ≥ budget every GET answers 429 budget_spent.
 * - All byte arithmetic is on safe integers; no time arithmetic beyond Date.now() milliseconds.
 *
 * ============================================================================================================================
 * 7. LIFECYCLE (core PICKUP_CLOSE_REASONS; C9)
 * ============================================================================================================================
 * A link closes: 'expired' (not claimed by issuedAt + claimMs), 'max-life' (issuedAt + maxLifeMs), 'owner' (DELETE; the dialog
 * closed while waiting sends DELETE), 'replaced' (a new link for the same job, or on another address), 'sent', 'locked',
 * 'file-gone', 'project-deleted' (store.events 'projects' { change: 'deleted', projectId }: storage.ts removes the outputs and
 * emits in the same synchronous step, so no byte is read in between), 'shutdown' (PickupDoor.stop()).
 * - Every reason but 'sent' destroys that link's in-flight answers at once (core PICKUP_CUTS_IN_FLIGHT): a slow reader mid-file
 *   receives fewer than size bytes. With 'sent' the device's own answers still running may finish, and are destroyed at the
 *   link's original closesAt at the latest.
 * - When no link is live the listener stops listening at once (server.close(): a new TCP connect is refused) and is gone when
 *   its last socket ends. A closed link answers 410 link_closed to its token and tickets for as long as it is remembered.
 * - A link opened for a job that already has a live link closes that one ('replaced'): that is «קוד חדש».
 *
 * ============================================================================================================================
 * 8. CONNECTIONS (C5) — the drop's admission, kept exactly (drop.ts admit, evictFor, cutOthers)
 * ============================================================================================================================
 * - server.maxConnections = maxConnections + 1 (the newcomer reaches admission at a full door); one peer holds at most
 *   floor(maxConnections / 2). When the door is full, a new peer's connection takes the OLDEST connection of the peer holding the
 *   most, when that peer holds at least one more than the newcomer would; never a claimed device's.
 * - A connection from a peer that is not the device of a live link is destroyed unclaimedConnectionMs after accept, whatever it
 *   does. At a claim, the device's connections lose that clock and every connection of every peer that is not the device of a
 *   live link is cut. After it, those other peers together hold at most maxConnections − floor(maxConnections / 2).
 * - At most ONE file answer in flight per connection: any request arriving on a socket whose file answer is still being written
 *   destroys that socket (a pipelined pile of GETs never opens a pile of read streams). server.maxRequestsPerSocket =
 *   maxRequestsPerSocket. The read stream is opened only when the answer starts (after every check), never for HEAD, never for a
 *   refusal. A non-file answer that would leave more than maxUnreadResponseBytes unread on its socket destroys it (drop parity).
 * - headersTimeout, requestTimeout, keepAliveTimeout and connectionsCheckingInterval as PICKUP_DEFAULTS; a socket idle (nothing
 *   read, nothing written) for idleSocketMs is destroyed; requireHostHeader true; joinDuplicateHeaders false.
 *
 * ============================================================================================================================
 * 9. WHAT IS LOGGED AND EMITTED (C11)
 * ============================================================================================================================
 * - Log lines start with `[pickup] ` and hold ONLY: what happened in plain words (a link opened, a phone claimed, a file was sent
 *   in full, a link closed and its close reason, a listen failure), the port, an error's `e.name` or errno code. NEVER: the
 *   film's name, a project or job id, a pickupId, a token, a ticket, a url, any IP address (the device's or the bound one), a
 *   header value, a path. (So no `[pickup]` line contains an IPv4 address at all.)
 * - Event: door.events emits 'pickup' with a core PickupEventView on every change (open, claim, re-claim, sent, close). The
 *   project's SSE stream sends it as event `pickup` to a listener with isOwnerSession(listener) only, filtered by projectId.
 *   It never holds a token, a ticket, a url or the film's name (it holds the device's IP: the owner's own stream).
 *
 * ============================================================================================================================
 * 10. THE EDITOR'S ROUTES (main listener; pickupRoutes.ts) — PICKUP_EDITOR_ROUTES
 * ============================================================================================================================
 * Each route's FIRST line is `pickupOwner(need(c, 'observe'))` (403 owner_required for every credential that is not the owner's
 * own session, before the id, the body or the project is read). Every answer of these routes, refusals included, carries
 * `Cache-Control: no-store` (the GET holds the url). None is an MCP tool. Until W1 lands them each answers 501 pickup_not_built
 * after the owner check (PICKUP_BUILT false).
 *   POST   /api/v1/projects/:id/pickup             body PickupOpenBody (strict) → 201 { pickup: PickupLinkView }
 *          400 invalid_request | invalid_address · 404 project_not_found | job_not_found (also a job of another project)
 *          · 409 not_sendable { reason } | no_private_network | too_many_links · 503 pickup_listen_failed { port }
 *          Sendable (pickupNet.ts pickupFileOf, the file from exportFile.ts exportFilePath): type 'export' (else not_an_export),
 *          status 'succeeded' (else not_finished), output.file a string (else browser_route: the browser route stores no bytes),
 *          the file exists with size output.bytes (else file_missing), output.mimeType in core PICKUP_SENDABLE_MIME (else
 *          type_not_sendable). Never output.captions, never the credits file, never a blob.
 *   GET    /api/v1/projects/:id/pickup             → 200 PickupOwnerView · 404 project_not_found
 *   DELETE /api/v1/projects/:id/pickup/:pickupId   → 200 { pickup } (a live link closes 'owner', its in-flight answers cut; a
 *          remembered closed link of this project answers its view unchanged) · 404 pickup_not_found
 *
 * ============================================================================================================================
 * 11. THE FILE NAME (C4) — pickupNet.ts pickupFileName / contentDisposition; PICKUP_NAME_CASES
 * ============================================================================================================================
 *   raw   = detail ? `${name} - ${detail}` : name          name = job.input.snapshot.name (the project's name at export);
 *                                                          detail = the variant's or the sequence's name when the export was of
 *                                                          one, else none (the proof exports the main sequence: no detail)
 *   clean = raw with every C0 control U+0000–U+001F, U+007F, C1 control U+0080–U+009F, bidi and direction mark U+061C, U+200E,
 *           U+200F, U+202A–U+202E, U+2066–U+2069, and every one of / \ : * ? " < > | REMOVED (not replaced); lone surrogates
 *           → U+FFFD; then every run of whitespace (JS \s) → one space; then trimmed; then trailing dots and spaces removed
 *   cut   = the longest prefix of clean's code points whose UTF-16 length is ≤ PICKUP_NAME_MAX_CHARS (no code point split;
 *           NO extension kept: a dot in the name is part of the name), then trailing dots and spaces removed again
 *   name  = cut, or 'pulseframe' when empty                 (PickupHelloResponse.name)
 *   file  = `${name}.${ext}`                               ext from output.file's extension, lowercase, without the dot
 *   Content-Disposition: attachment; filename="pulseframe-<YYYY-MM-DD>.<ext>"; filename*=UTF-8''<rfc8187(file)>
 *     <YYYY-MM-DD> = the job's finish date (job.updatedAt) in cfg.homeZone; the ASCII filename never holds the film's name.
 *     rfc8187(s) = encodeURIComponent(s) with each of ' ( ) * ! replaced by %27 %28 %29 %2A %21.
 * CR, LF and controls never reach a header (removed above; Node would refuse them anyway). The name never appears in a URL, the
 * QR, the page's title, a log line, an event or an error body.
 */
import type { EventEmitter } from 'node:events';
import type { NetworkInterfaceInfo } from 'node:os';
import type { Context, Hono } from 'hono';
import {
  PICKUP_BUDGET_EXTRA_BYTES, PICKUP_BUDGET_FACTOR, PICKUP_CLAIM_MS, PICKUP_IDLE_SOCKET_MS, PICKUP_MAX_BAD, PICKUP_MAX_BAD_PER_PEER, PICKUP_MAX_CONNECTIONS,
  PICKUP_MAX_DEVICES, PICKUP_MAX_HELLO_BYTES, PICKUP_MAX_LIFE_MS, PICKUP_MAX_LIVE, PICKUP_MAX_RANGE_HEADER_BYTES, PICKUP_MAX_REQUESTS_PER_SOCKET,
  PICKUP_UNCLAIMED_CONNECTION_MS, PICKUP_CLOSED_VIEW_MS, PICKUP_REMEMBERED_LINKS,
  type DropAddress, type PickupCloseReason, type PickupLinkView, type PickupNotSendableReason,
} from '@pulseframe/core';
import type { Principal, Scope } from './auth.ts';
import { isOwnerFloor } from './autonomy.ts';
import type { Config } from './config.ts';
import { ApiError, type Store } from './store.ts';

/** True once W1's door and routes answer (flipped at integration). While false every editor route answers 501 pickup_not_built after the owner check, and the door binds nothing. */
export const PICKUP_BUILT: boolean = true;

// ============================================================================================================================
// Limits
// ============================================================================================================================
/** Burst = bucket capacity, perMinute = continuous refill (dropNet.ts TokenBucket); a 429 carries Retry-After and is never counted. */
export interface PickupLimits {
  claimMs: number; maxLifeMs: number; maxDevices: number; maxLive: number;
  maxBadPerPeer: number; maxBad: number;
  /** GET / and every request that is not /hello or /f/ (404s included). */
  pageBurst: number; pagePerMinute: number;
  helloBurst: number; helloPerMinute: number;
  /** GET and HEAD /f/<ticket>. */
  fileBurst: number; filePerMinute: number;
  budgetFactor: number; budgetExtraBytes: number;
  maxConnections: number; unclaimedConnectionMs: number; idleSocketMs: number; maxRequestsPerSocket: number;
  headersTimeoutMs: number; requestTimeoutMs: number; keepAliveTimeoutMs: number; connectionsCheckingIntervalMs: number;
  maxHeaderBytes: number; maxHelloBytes: number; maxUnreadResponseBytes: number; maxRangeHeaderBytes: number;
  closedViewMs: number; rememberedLinks: number;
}
export const PICKUP_DEFAULTS: Readonly<PickupLimits> = Object.freeze({
  claimMs: PICKUP_CLAIM_MS, maxLifeMs: PICKUP_MAX_LIFE_MS, maxDevices: PICKUP_MAX_DEVICES, maxLive: PICKUP_MAX_LIVE,
  maxBadPerPeer: PICKUP_MAX_BAD_PER_PEER, maxBad: PICKUP_MAX_BAD,
  pageBurst: 10, pagePerMinute: 30,
  helloBurst: 6, helloPerMinute: 12,
  fileBurst: 60, filePerMinute: 600,
  budgetFactor: PICKUP_BUDGET_FACTOR, budgetExtraBytes: PICKUP_BUDGET_EXTRA_BYTES,
  maxConnections: PICKUP_MAX_CONNECTIONS, unclaimedConnectionMs: PICKUP_UNCLAIMED_CONNECTION_MS, idleSocketMs: PICKUP_IDLE_SOCKET_MS, maxRequestsPerSocket: PICKUP_MAX_REQUESTS_PER_SOCKET,
  headersTimeoutMs: 10_000, requestTimeoutMs: 10_000, keepAliveTimeoutMs: 5_000, connectionsCheckingIntervalMs: 2_000,
  maxHeaderBytes: 8 * 1024, maxHelloBytes: PICKUP_MAX_HELLO_BYTES, maxUnreadResponseBytes: 256 * 1024, maxRangeHeaderBytes: PICKUP_MAX_RANGE_HEADER_BYTES,
  closedViewMs: PICKUP_CLOSED_VIEW_MS, rememberedLinks: PICKUP_REMEMBERED_LINKS,
});
/**
 * TEST/PROOF ONLY (startServer deps.pickupLimits, set by a launcher from its own argv, never from config.ts or the environment):
 * the two lifetimes may be SHORTENED, nothing else may change. Any other key, a longer value or a non-positive one throws.
 */
export type PickupTestLimits = Partial<Pick<PickupLimits, 'claimMs' | 'maxLifeMs'>>;
export function pickupLimitsWith(test?: PickupTestLimits): PickupLimits {
  const out: PickupLimits = { ...PICKUP_DEFAULTS };
  if (!test) return out;
  for (const [k, v] of Object.entries(test)) {
    if (k !== 'claimMs' && k !== 'maxLifeMs') throw new Error(`pickupLimits: only claimMs and maxLifeMs may be set by a proof (got ${k})`);
    if (v === undefined) continue;
    if (!Number.isSafeInteger(v) || v <= 0 || v > PICKUP_DEFAULTS[k]) throw new Error(`pickupLimits.${k} must be a positive integer no longer than the default`);
    out[k] = v;
  }
  if (out.claimMs > out.maxLifeMs) throw new Error('pickupLimits: claimMs must not exceed maxLifeMs');
  return out;
}

// ============================================================================================================================
// The door's wire: routes, error codes, headers, request rules (tables a proof iterates)
// ============================================================================================================================
/** The door's complete route table (exact method and path; `<ticket>` = PICKUP_TICKET_PATTERN). Everything else: 404, empty body. */
export const PICKUP_ROUTES = ['GET /', 'POST /hello', 'GET /f/<ticket>', 'HEAD /f/<ticket>'] as const;
/** Every `error.code` the door answers with (404 has no body at all). The phone page words each (i18n pickup.page.error.*). */
export const PICKUP_WIRE_ERROR_CODES = ['invalid_request', 'forbidden', 'locked', 'code_invalid', 'link_used', 'link_closed', 'ticket_invalid', 'ticket_replaced', 'file_gone', 'budget_spent', 'rate_limited', 'internal_error'] as const;
export type PickupWireErrorCode = (typeof PICKUP_WIRE_ERROR_CODES)[number];
/** Status of each wire code; and whether it is COUNTED as a wrong answer (only an unknown token or ticket is). */
export const PICKUP_WIRE_STATUS: Readonly<Record<PickupWireErrorCode, { status: number; counted: boolean }>> = {
  invalid_request: { status: 400, counted: false }, forbidden: { status: 403, counted: false }, locked: { status: 403, counted: false },
  code_invalid: { status: 401, counted: true }, link_used: { status: 409, counted: false }, link_closed: { status: 410, counted: false },
  ticket_invalid: { status: 401, counted: true /* only for a ticket never issued; an issued one from another IP is not counted */ },
  ticket_replaced: { status: 410, counted: false }, file_gone: { status: 410, counted: false },
  budget_spent: { status: 429, counted: false }, rate_limited: { status: 429, counted: false }, internal_error: { status: 500, counted: false },
};

/** Headers on EVERY door answer (page, claim, file, refusal, 404). */
export const PICKUP_BASE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
});
/** Headers NO door answer ever carries (lowercase names; a prefix ends in '*'). */
export const PICKUP_NEVER_HEADERS = ['set-cookie', 'access-control-*', 'etag', 'server', 'x-powered-by', 'vary'] as const;
/**
 * Per-route headers, in addition to PICKUP_BASE_HEADERS. A value in angle brackets is described, not literal.
 */
export const PICKUP_ROUTE_HEADERS = {
  page: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': '<bytes>', 'Content-Security-Policy': "default-src 'none'; script-src 'sha256-<b64>'; style-src 'sha256-<b64>'; connect-src 'self'; img-src data:; media-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" },
  json: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': '<bytes>' },
  notFound: { 'Content-Length': '0', Connection: 'close' },
  file: {
    'Content-Type': '<output.mimeType, one of core PICKUP_SENDABLE_MIME>', 'Content-Length': '<bytes of this answer>', 'Accept-Ranges': 'bytes',
    'Last-Modified': '<the file\'s mtime as an IMF-fixdate>', 'Content-Disposition': 'attachment; filename="pulseframe-<YYYY-MM-DD>.<ext>"; filename*=UTF-8\'\'<rfc8187(name.ext)>',
  },
  partial: { 'Content-Range': 'bytes <s>-<e>/<size>' },
  unsatisfiable: { 'Content-Range': 'bytes */<size>', 'Content-Length': '0' },
  tooMany: { 'Retry-After': '<seconds, ≥ 1>' },
} as const;

/** Host header cases (step 2): only the exact `<address>:<port>` passes; each other case is 404 and not counted. */
export const PICKUP_HOST_CASES: readonly { host: (address: string, port: number) => string | null; passes: boolean; why: string }[] = [
  { host: (a, p) => `${a}:${p}`, passes: true, why: 'the bound address and port' },
  { host: (_a, p) => `evil.example:${p}`, passes: false, why: 'DNS rebinding' },
  { host: (_a, p) => `localhost:${p}`, passes: false, why: 'another name for this machine' },
  { host: (a) => a, passes: false, why: 'the address without the port' },
  { host: (a, p) => `${a}:${p + 1}`, passes: false, why: 'another port (the drop door\'s origin is another port)' },
  { host: (a, p) => `${a.toUpperCase()}:${p}.`, passes: false, why: 'not byte-exact' },
];
/**
 * Fetch-metadata and Origin (step 3, C6), on EVERY route: refused with 403 forbidden (not counted) when
 *   Sec-Fetch-Site is present and is not 'same-origin' or 'none' (so 'same-site' — the drop door on another port of the same
 *   address — and 'cross-site' are refused); a missing header is allowed (a download manager's resume sends none);
 *   Origin is present and is not exactly `http://<address>:<port>` ('null' included).
 */
export const PICKUP_FETCH_RULES = {
  allowedSecFetchSite: ['same-origin', 'none'] as const,
  missingSecFetchSiteAllowed: true,
  originMustEqual: (address: string, port: number): string => `http://${address}:${port}`,
} as const;
/** Sec-Fetch-Dest values refused on /f/ with 403 forbidden (C6); 'document', 'empty' and a missing header pass. */
export const PICKUP_REFUSED_FETCH_DEST = ['image', 'script', 'style', 'iframe', 'frame', 'embed', 'object', 'font', 'worker', 'sharedworker', 'serviceworker', 'audioworklet', 'paintworklet', 'manifest', 'track', 'xslt', 'report'] as const;
/**
 * Request targets that are 404 with an empty body and NOT counted (step 6; C12 traversal). `t` is a ticket the door issued.
 * Every one of these must be 404 even when `t` is the device's current ticket.
 */
export const PICKUP_PATH_CASES: readonly { method: string; target: (t: string) => string }[] = [
  { method: 'GET', target: () => '/?key=anything' }, { method: 'GET', target: () => '/index.html' }, { method: 'GET', target: () => '/hello' },
  { method: 'PUT', target: () => '/hello' }, { method: 'OPTIONS', target: () => '/hello' }, { method: 'POST', target: (t) => `/f/${t}` },
  { method: 'OPTIONS', target: (t) => `/f/${t}` }, { method: 'DELETE', target: (t) => `/f/${t}` }, { method: 'GET', target: (t) => `/f/${t}?x=1` },
  { method: 'GET', target: (t) => `/f/${t}/` }, { method: 'GET', target: (t) => `/F/${t}` }, { method: 'GET', target: (t) => `//f/${t}` },
  { method: 'GET', target: (t) => `/f/${t}%00` }, { method: 'GET', target: (t) => `/f/../f/${t}` }, { method: 'GET', target: (t) => `/f/%2e%2e%2f${t.slice(9)}` },
  { method: 'GET', target: (t) => `/f/${t.slice(0, 42)}%` }, { method: 'GET', target: (t) => `/f/${t.slice(0, 42)}.` }, { method: 'GET', target: (t) => `/f/${t.slice(0, 42)}` },
  { method: 'GET', target: (t) => `/v/${t}` }, { method: 'GET', target: () => '/api/v1/projects' }, { method: 'GET', target: () => '/api/v1/jobs/job_x/output' },
  { method: 'GET', target: () => '/upload' }, { method: 'POST', target: () => '/upload' }, { method: 'POST', target: () => '/status' }, { method: 'POST', target: () => '/bye' },
  { method: 'GET', target: () => '/mcp' }, { method: 'GET', target: () => '/favicon.ico' },
];
/**
 * Range cases on a file of `size` bytes (§5). `expect`: 'whole' = 200 and all bytes; [s, e] = 206 with those inclusive bytes;
 * 416 = unsatisfiable. A proof needs size ≥ 1000.
 */
export const PICKUP_RANGE_CASES: readonly { range: (size: number) => string | null; expect: (size: number) => 'whole' | 416 | [number, number] }[] = [
  { range: () => null, expect: () => 'whole' },
  { range: () => 'bytes=0-1', expect: () => [0, 1] },
  { range: () => 'bytes=100-', expect: (n) => [100, n - 1] },
  { range: () => 'bytes=-500', expect: (n) => [n - 500, n - 1] },
  { range: (n) => `bytes=-${n + 5}`, expect: (n) => [0, n - 1] },
  { range: (n) => `bytes=10-${n + 99}`, expect: (n) => [10, n - 1] },
  { range: () => 'bytes=0-0', expect: () => [0, 0] },
  { range: (n) => `bytes=${n}-`, expect: () => 416 },
  { range: (n) => `bytes=${n + 1}-${n + 9}`, expect: () => 416 },
  { range: () => 'bytes=-0', expect: () => 416 },
  { range: () => 'bytes=5-2', expect: () => 'whole' },
  { range: () => 'bytes=-', expect: () => 'whole' },
  { range: () => 'bytes=abc', expect: () => 'whole' },
  { range: () => 'bytes= 0-1', expect: () => 'whole' },
  { range: () => 'Bytes=0-1', expect: () => 'whole' },
  { range: () => 'items=0-1', expect: () => 'whole' },
  { range: () => 'bytes=0-1,2-3', expect: () => 'whole' },
  { range: () => `bytes=0-1${',4-5'.repeat(999)}`, expect: () => 'whole' },
  { range: () => `bytes=${'0'.repeat(16)}-1`, expect: () => 'whole' },
  { range: () => `bytes=0-${'1'.repeat(15)}${' '.repeat(50)}`, expect: () => 'whole' },
];
/** File-name cases (§11): the raw project name → PickupHelloResponse.name (the file is `${name}.${ext}`). */
export const PICKUP_NAME_CASES: readonly { raw: string; name: string }[] = [
  { raw: 'יום ההולדת של נועה', name: 'יום ההולדת של נועה' },
  { raw: 'נועה\'s "party" (1)\r\nX-Evil: 1 ‮', name: 'נועה\'s party (1)X-Evil 1' },
  { raw: 'ג\'ירפה *בגן*', name: 'ג\'ירפה בגן' },
  { raw: 'סרט.גמר', name: 'סרט.גמר' },
  { raw: '  ...  ', name: 'pulseframe' },
  { raw: 'a/b\\c:d?e<f>g|h', name: 'abcdefgh' },
  { raw: `x\uD800y`, name: 'x�y' },
  { raw: 'א'.repeat(79) + '😀', name: 'א'.repeat(79) },
  { raw: 'א'.repeat(78) + '😀' + 'ב', name: 'א'.repeat(78) + '😀' },
  { raw: 'end. . .', name: 'end' },
];
/** The QR's URL and how a token in it looks: `http://<address>:<port>/#<22 base64url characters>`. */
export const pickupUrl = (address: string, port: number, token: string): string => `http://${address}:${port}/#${token}`;

// ============================================================================================================================
// The door's interface (W1: pickup.ts) and what index.ts gives it
// ============================================================================================================================
export interface PickupDoorDeps {
  /** Jobs, projects and the out/ directory; the door reads the job row and the project on every claim and byte request. */
  store: Store;
  /** cfg.pickupPort (0 = any free port; unit tests always 0). */
  port: number;
  limits: PickupLimits;
  /** cfg.dropAdmitAddresses (proof launchers only; never from the environment). */
  admitAddresses: string[];
  /** cfg.homeZone: the date in the ASCII filename. */
  homeZone: string;
  /** The phone page (pickup-page/index.ts loadPickupPage). */
  page: () => import('./pickup-page/index.ts').PickupPage;
  /** Default os.networkInterfaces; tests inject a list. */
  interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
  /** The default route's local address (default: dropNet.ts preferredRouteAddress); tests inject it. */
  preferredAddress?: () => string | null;
  now?: () => number;
  /** Where `[pickup]` lines go (default console.log). §9 says what a line may hold. */
  log?: (line: string) => void;
}
export interface PickupDoor {
  /** Emits 'pickup' with a core PickupEventView on every change. Never a secret, never the film's name. */
  readonly events: EventEmitter;
  /** The addresses the owner may choose (the drop's candidateAddresses with admitAddresses), preferred first. */
  addresses(): DropAddress[];
  /**
   * The owner's own session only (403 owner_required otherwise, checked here too). Checks the project, the job (pickupFileOf),
   * the address INSIDE (§2), the live count, then binds if needed and issues the link. One open at a time (a second waits).
   */
  open(by: Principal, projectId: string, jobId: string, address: string): Promise<PickupLinkView>;
  /** This project's live links and those closed within closedViewMs, newest first. */
  list(projectId: string): PickupLinkView[];
  /** Closes a live link of this project (its in-flight answers cut unless reason is 'sent'); a remembered closed one is returned unchanged. 404 pickup_not_found. */
  close(projectId: string, pickupId: string, reason: Extract<PickupCloseReason, 'owner'>): PickupLinkView;
  /** The listener's address and port while it listens, else null (tests and proofs; never sent to a client but the owner's view). */
  listening(): { address: string; port: number } | null;
  /** Closes every live link with 'shutdown' and the listener; resolves when its sockets are gone. */
  stop(): Promise<void>;
}

// ============================================================================================================================
// Refusals of the editor's routes (main listener). Hebrew: packages/i18n/src/pickup.ts HE_PICKUP, kept in step by
// packages/evals/src/pickup-wording.test.ts. Messages are fixed sentences (the Hebrew recognises them by shape).
// ============================================================================================================================
interface ServerRefusal<A extends unknown[]> { status: number; code: string; message: (...a: A) => string; hint: string }
const r = <A extends unknown[]>(status: number, code: string, message: (...a: A) => string, hint: string): ServerRefusal<A> => ({ status, code, message, hint });
export const PICKUP_SERVER_REFUSALS = {
  ownerOnly: r(403, 'owner_required', () => 'only the owner can send a file to a phone, from their own editor window', 'Open the editor from the owner link and press «הורדה לטלפון» on the finished file.'),
  notBuilt: r(501, 'pickup_not_built', () => 'sending a file to a phone is not built in this build yet', 'Download the file with «הורדה» and copy it to the phone another way for now.'),
  invalidRequest: r(400, 'invalid_request', () => 'send { "jobId": "<a finished export of this project>", "address": "<one of this computer\'s home-network addresses>" }', 'Press «הורדה לטלפון» on the finished file in the editor.'),
  invalidAddress: r(400, 'invalid_address', () => 'that address is not one of this computer\'s home-network addresses', 'Choose one of the addresses listed in the dialog.'),
  noPrivateNetwork: r(409, 'no_private_network', () => 'this computer has no home-network address a phone could reach', 'Connect this computer to the home Wi-Fi (not only a VPN or a mobile hotspot) and try again.'),
  jobNotFound: r(404, 'job_not_found', () => 'there is no such export in this project', 'Export the film first, then press «הורדה לטלפון» on its file.'),
  notSendable: r(409, 'not_sendable', (reason: PickupNotSendableReason) => `this file cannot be sent to a phone (${reason})`, 'Send a finished export made on this computer (the export window\'s server route), or export again.'),
  tooManyLinks: r(409, 'too_many_links', () => 'three codes for phones are already open', 'Cancel one of the open codes and try again.'),
  listenFailed: r(503, 'pickup_listen_failed', (port: number) => `another program is using port ${port} for phones`, 'Close that program, or set PF_PICKUP_PORT to a free port and start PULSEFRAME again.'),
  notFound: r(404, 'pickup_not_found', () => 'there is no code for a phone with this id in this project', 'Open the dialog again from the file.'),
} as const;
export type PickupRefusalKey = keyof typeof PICKUP_SERVER_REFUSALS;
export function pickupError<K extends PickupRefusalKey>(key: K, ...args: Parameters<(typeof PICKUP_SERVER_REFUSALS)[K]['message']>): ApiError {
  const x = PICKUP_SERVER_REFUSALS[key] as ServerRefusal<unknown[]>;
  const details: Record<string, unknown> = key === 'notSendable' ? { reason: args[0] } : key === 'listenFailed' ? { port: args[0] } : {};
  return new ApiError(x.status, x.code, x.message(...args), details, x.hint);
}
/** The FIRST line of every pickup route and of PickupDoor.open: the owner's own session, else 403 owner_required (an OWNER FLOOR, ADR-0036 FLOOR_SITES A23: a door for another device on the home network, kept in open mode too). */
export function pickupOwner(p: Principal): Principal {
  if (!isOwnerFloor(p)) throw pickupError('ownerOnly');
  return p;
}
/** The editor's routes (openapi.ts documents each with x-owner-session-only; peopleSurfaces.ts classifies each 'owner-only'; no MCP tool). */
export const PICKUP_EDITOR_ROUTES = [
  'POST /api/v1/projects/:id/pickup',
  'GET /api/v1/projects/:id/pickup',
  'DELETE /api/v1/projects/:id/pickup/:pickupId',
] as const;
export type PickupEnv = { Variables: { principal: Principal } };
export interface PickupRouteDeps {
  cfg: Config; store: Store;
  need: (c: Context<PickupEnv>, scope: Scope) => Principal;
  /** null when this server runs no door (a test app): the routes answer 503 pickup_listen_failed after the owner check. */
  pickup: PickupDoor | null;
}
export type PickupApp = Hono<PickupEnv>;
