/**
 * pnpm proof:pickup — «לטלפון ב־QR», the phone pickup (wave 8 pickup track; ADR-0035; pickup-plan.md §5 as corrected by
 * pickup-verify.md C1–C12 and the cuts of decisions.md). THE SECURITY EVIDENCE of the door. BUILDER W3 writes it FROM THE CONTRACT
 * ONLY: apps/server/src/pickupContracts.ts (its tables PICKUP_HOST_CASES, PICKUP_PATH_CASES, PICKUP_RANGE_CASES, PICKUP_NAME_CASES,
 * PICKUP_BASE_HEADERS, PICKUP_NEVER_HEADERS, PICKUP_FETCH_RULES, PICKUP_REFUSED_FETCH_DEST, PICKUP_WIRE_STATUS), core
 * pickupView.ts, the page's testids and pickup-verify.md — never by reading apps/server/src/pickup.ts or pickupNet.ts.
 *
 * How it runs (as proof:phone-drop does): the server is a CHILD process started by packages/evals/src/pickup-server.ts, which
 * passes dropAdmitAddresses ['127.0.0.1'] and, for the short-lifetime run only, deps.pickupLimits { claimMs: 4000, maxLifeMs:
 * 8000 } from its own argv (never from the environment). This container has no private address, so the door is bound to the
 * admitted 127.0.0.1; loopback is a /8, so "other devices" are Node http clients bound to localAddress 127.0.0.2…127.0.0.9,
 * and the phone page runs in Playwright phone contexts (iPhone 390×844, Android 360×800, he-IL). It is not a phone: PH1–PH9 are
 * recorded as not verified. Fixture: a project with one generated colour clip and a 1 kHz tone, exported for real through POST
 * …/exports (2 s, 320×180, MP4); the reference sha256 is read from the editor's own GET /jobs/:id/output.
 * States, each counted: pass; blocked (could not run here, with the reason; proves nothing); fail; pending (not built yet).
 * Exit 0 only when every check passes, 1 on any failure, 2 otherwise. Evidence: docs/evidence/pickup-proof.json.
 * "Not counted" is observed from outside: after the refusals in question, the same peer needs exactly PICKUP_MAX_BAD_PER_PEER
 * counted wrong answers more before its next request gets 403 locked.
 */
export const PICKUP_PROOF_BUILT = false;
export const PICKUP_CHECKS_PROOF: Readonly<Record<string, string>> = {
  K1: 'the owner\'s POST …/pickup answers 201 with url http://127.0.0.1:<port>/#<22 base64url chars> whose token decodes to 16 bytes, no pin field anywhere, state waiting; GET …/pickup lists it with the addresses, every answer Cache-Control no-store',
  K2: 'agent, observer and propose bearers get 403 owner_required on POST, GET and DELETE …/pickup (also with an unknown project and a body the schema refuses); MCP tools/list and resources/list name nothing matching /pickup/i; an agent\'s and an observer\'s SSE stream receive no pickup event while the owner\'s receives open, claim, sent and close',
  K3: 'GET / on the door: 200 text/html, CSP with exactly two sha256 sources, connect-src \'self\', media-src \'none\' and no URL; the body holds neither the project name, the job id nor the byte count, is byte-identical for two links, and its <title> is exactly PICKUP_PAGE_TITLE',
  K4: '/hello with the token from 127.0.0.2: 200 with name, ext, mimeType, bytes, seconds = 2, width 320, height 180 matching the export; the body holds no job id, project id, sha256 or address',
  K5: 'GET /f/<ticket> whole: sha256 equals the reference; headers PICKUP_BASE_HEADERS, Content-Type video/mp4, Content-Length, Accept-Ranges bytes, Last-Modified, Content-Disposition attachment; filename="pulseframe-YYYY-MM-DD.mp4"; filename*=UTF-8\'\'… decoding to <name>.mp4; no header of PICKUP_NEVER_HEADERS on any door answer of the whole run; afterwards the view is closed/sent with device.sentInFullAt and the ticket answers 410 link_closed',
  K6: 'every PICKUP_RANGE_CASES row, on a link that is not yet complete (a new one when a link closes sent), answers as the table says (206 bytes and Content-Range exact, 416 with bytes */size, ignored → 200 whole); HEAD has the GET\'s status and headers and no body; two halves fetched separately concatenate to the reference sha256 and close the link sent',
  K7: 'an answer aborted by the client after its first chunk adds nothing (the link stays sending); HEAD adds nothing; repeated overlapping ranges close it sent only when their union covers every byte',
  K8: 'one device (C1) and the self-lockout (C3): a second IP with the right token gets 409 link_used; the device\'s ticket from 127.0.0.3 gets 401 ticket_invalid; a re-claim from the device\'s IP gets a new ticket; the old ticket five times answers 410 ticket_replaced; none of these is counted; the new ticket still gets 206',
  K9: 'budget: repeated GETs of bytes=1- (coverage never complete) are served while written + (size − 1) ≤ 4 × size + 1 MiB and the next one answers 429 budget_spent; the count of served answers is exactly the computed one',
  K10: 'short-lifetime run (claimMs 4 s, maxLifeMs 8 s): of two links, the unclaimed one answers 410 link_closed after 4 s with view expired while the claimed one still serves bytes at 6 s; after 8 s a TCP connect to the port is refused and the view says max-life',
  K11: '«ביטול»: DELETE while a client reads slowly (paused socket) ends that answer before size bytes; the view says owner; the next TCP connect is refused (it was the last link)',
  K12: 'file gone (C9): with the out file renamed away the next GET answers 410 file_gone and the view says file-gone; a slow reader mid-transfer when the project is deleted receives fewer than size bytes and the view says project-deleted',
  K13: 'every PICKUP_PATH_CASES request answers 404 with an empty body and is not counted, also with the device\'s current ticket',
  K14: 'the pickup secrets on the editor\'s port: GET <main>/f/<ticket> never returns the file (its sha256 differs); Bearer <token> and Bearer <ticket> on GET /api/v1/jobs/:id/output get 401; x-pf-owner-key: <token> on GET /api/v1/session gets 401',
  K15: 'fetch metadata and Origin (C6): Origin http://evil.example, Origin null, Origin of the drop door (same site, other port), Sec-Fetch-Site same-site and cross-site each get 403 forbidden on /hello and on /f/; Sec-Fetch-Dest image|script|style|iframe on /f/ gets 403; a missing Sec-Fetch-Site passes; none is counted; 7 hellos in a burst from one peer give 429 rate_limited with Retry-After ≥ 1, not counted',
  K16: 'lockout: 3 wrong tokens from 127.0.0.6 then the right token gets 403 locked; 2 more wrong from 127.0.0.7 close every live link with locked; the page\'s words for locked are the truthful sentence',
  K17: 'POST refusals: a failed export → 409 not_sendable not_finished; an analysis job → not_an_export; a job of another project → 404 job_not_found; a browser-route export → not_sendable browser_route; a fourth live link → 409 too_many_links; addresses 127.0.0.9, 8.8.8.8 and 0.0.0.0 → 400 invalid_address and nothing listens on them',
  K18: 'no line of the server\'s stdout or stderr holds a token, a ticket, a link url, a pickupId or the film\'s name; no [pickup] line holds any IPv4 address',
  K19: 'the dialog (Playwright, editor in Hebrew): «לטלפון ב־QR» on the file card opens it; it shows the home-only and the not-encrypted sentences; choose the address, «הצגת קוד»; the QR read by jsQR equals the url; after a client fetch the status reads «נשלח במלואו»; «ביטול הקוד» on a second link reads «בוטל»; closing the dialog while a link waits closes it (owner)',
  K20: 'the phone page (iPhone and Android contexts, he-IL): it shows the name and «שמירה לטלפון»; the download\'s suggested file name is <name>.mp4 and its bytes match the reference; after the claim location.href ends with "/" (no fragment) and document.title is PICKUP_PAGE_TITLE without the name (C2); the page holds the not-encrypted sentence',
  K21: 'both doors at once: a drop code and a pickup link live together on their two ports; each door\'s routes are 404 on the other',
  K22: 'shutdown (SIGTERM): the pickup port refuses TCP connects afterwards',
  K23: 'rebinding (C12): every PICKUP_HOST_CASES row that does not pass, and an absolute-form request target GET http://evil.example/f/<ticket>, answers 404 and is not counted',
  K24: 'cross-origin claim (C12): POST /hello with the RIGHT token and Origin http://evil.example → 403; with the drop door\'s origin → 403; a text/plain body → 400; afterwards the token still claims (it was neither consumed nor counted)',
  K25: 'credentials grant nothing on the door: a /hello with Cookie pf_session=<owner> and Authorization Bearer <owner key> and a wrong token → 401 code_invalid (counted); /f/<never-issued> with the agent bearer → 401 ticket_invalid (counted); no answer carries Set-Cookie',
  K26: 'header injection (C4): with the project named PICKUP_NAME_CASES[1].raw (CR LF, quotes, a colon, an RLO), the file answer has no X-Evil header and filename* decodes to PICKUP_NAME_CASES[1].name + ".mp4"; the ASCII filename is pulseframe-<date>.mp4',
  K27: 'range abuse and pipelining (C5, C11): a Range header of 1000 ranges → 200 whole, counted against the budget; bytes=0-0 seven hundred times → 429 rate_limited once the bucket is empty; 50 pipelined ranged GETs written at once on one socket → the door closes it with fewer than 50 answers (at most maxRequestsPerSocket); in the short-lifetime run a reader taking 1 KiB/s is cut at max-life',
  K28: 'admission (C5): 3 peers × 6 idle connections opened before the claim; the phone from a fourth IP still claims and gets its first byte within 2 s',
  K29: 'the port (C8, C12): a TCP connect is refused before the first link, after the last link closes, after locked, and after SIGTERM (with K10, K11, K16, K22)',
};
export type PickupProofStatus = 'pass' | 'blocked' | 'fail' | 'pending';

function main(): void {
  const rows = Object.keys(PICKUP_CHECKS_PROOF).map((id) => ({ id, status: 'pending' as PickupProofStatus }));
  for (const r of rows) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.id.padEnd(4)} ${PICKUP_CHECKS_PROOF[r.id]}`);
  console.log(`\n${rows.length} checks pending; nothing built yet (wave 8 pickup pre-pass). Exit 2.`);
  process.exitCode = 2;
}
main();
