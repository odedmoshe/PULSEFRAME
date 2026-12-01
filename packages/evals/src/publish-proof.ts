/**
 * proof:publish — «פרסום» end to end (wave 8 publish). PRE-PASS STUB: the checks are named here, in order, from sources-plan.md §5
 * checks 14–17 as corrected by sources-verify.md (C12 thumbnail = PNG export, C13, C17) and decisions «sources» B (YouTube, the
 * thumbnail, the folder, the schedule). W3 writes them against the settled contracts and W1's LABELLED double `double: youtube`
 * (packages/evals/src/doubles/publish/youtube.ts: OAuth authorize + token, resumable upload with 308, thumbnails.set, videos.list;
 * wire shapes from sources-research.md C1 only), started by the proof on 127.0.0.1 port 0; the server with startServer({ port: 0 })
 * and the double's bases and address policy through PublishDeps.test (index.ts `publishTest`), never from the environment. The
 * proof plays the owner's browser by requesting the authorize URL itself. Nothing is claimed about the real YouTube. Fixtures at
 * proof time: a 2 s 320x180 testsrc MP4 exported by the editor, a PNG export of frame 10; deleted at the end.
 * Until PUBLISH_BUILT.server and .youtube it prints every check as todo and exits 2 (blocked: not built).
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/publish-proof.json.
 */
import { PUBLISH_BUILT } from '@pulseframe/core';

export const PUBLISH_PROOF_CHECKS = [
  'P1 sign-in: the owner stores the client; start → a listener on 127.0.0.1 only; a callback with a wrong state is refused; the right state stores the token (0600, absent from a backup, from every answer, job row, SSE event and log line); the listener is closed afterwards; an agent storing a client or signing in gets 403 owner_required in open mode too',
  'P2 an AGENT credential in open mode publishes with no visibility named: 202 with publish_outward and visibility_default_private; the double saw privacyStatus "private", the title, the description with the export\'s credit lines, selfDeclaredMadeForKids; in guarded mode the same call is 403 publish_guarded',
  'P3 validation through REST and MCP alike: a 101-character title, a 5001-byte Hebrew description, publishAt with public, no made-for-kids answer → 422 publish_invalid naming each issue with its numbers; nothing reached the double',
  'P4 resumable upload in 8 MiB chunks of a file over two chunks; the double cuts the connection once: the job asks bytes */LEN, gets 308 with Range, continues from there; the final bytes\' sha256 at the double equals the export\'s',
  'P5 server restart after the final PUT answered but before the read-back: recovery asks bytes */LEN, takes the id from the 200/201, opens no second session (the double counted one session); the session file is gone after success',
  'P6 the thumbnail is a PNG export of frame 10 (1920x1080): thumbnails.set received exactly those bytes; with the double answering 403 the job succeeds WITH thumbnail_not_set',
  'P7 the job succeeds only after videos.list returned the id with the sent title and privacy: { remoteId, url, visibility, publishAt }; a double that answers another title makes publish_unverified naming the id',
  'P8 a schedule: private + publishAt in the future reaches the double as status.publishAt; a past time publishes with publish_at_past',
  'P9 a refused token refresh is destination_signed_out; a 403 quotaExceeded is destination_quota; no answer or log line holds the client secret or a token (grep of the data folder and the server log for the double\'s strings)',
  'P10 the same idempotencyKey twice: one job, one upload session at the double',
  'P11 folder: set by an agent in open mode; a publish makes "<title> <date>" with the film, the PNG and <title>.description.txt, sizes and sha256 equal; a second publish of the same title makes "(2)"; nothing is overwritten; a folder inside the data folder is folder_inside_data',
  'P12 UI (headless Chromium): «פרסום…» on the finished file card opens the step; the form is YouTube\'s fields from the descriptor with live counters and the issues; «יצירה מהפריים הנוכחי» shows the PNG; «פרסום» shows progress and the result link; Settings › «חיבורים» shows the YouTube card with the 7-day note; RTL; the keyboard path without a mouse',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = PUBLISH_BUILT.server && PUBLISH_BUILT.youtube;
  for (const c of PUBLISH_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:publish — blocked: the publish runtime is not built in this build (${PUBLISH_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:publish: the checks are named but not written yet (W3)'); process.exit(1);
}
