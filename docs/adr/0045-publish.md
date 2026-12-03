# ADR-0045 Publishing a finished export — YouTube, a thumbnail, a folder

Status: **Accepted as built (integration, 2026-12-01; branch `wt/pub-int`).** Amends ADR-0002 (a second loopback listener for the
owner's sign-in), ADR-0007 (an outward provider WRITE enters as a durable job and is "done" only on the provider's own read-back),
ADR-0040 (the connectors' key store and safe downloader are shared with publishing). Authority: owner's decisions of 2026-11-26 >
decisions.md «sources» B and the publish pre-pass decisions of 2026-12-01 > sources-verify.md (C1, C2, C12, C13, C17, D5–D8) >
sources-plan.md §3.3–3.4.

**Said plainly: every request shape sent to Google and YouTube — the OAuth authorize and token calls, the resumable
`videos.insert` with its 308/Range answers and `bytes */LEN` status query, `thumbnails.set` and `videos.list` — is taken from
documentation (sources-research.md C1, read 2026-11-26) and was never tried against the real service.** Every test and the proof
run against the labelled stand-in `double: youtube` on 127.0.0.9, port 0. No Google account was registered, no real client or token
was requested, stored or logged, and no request went to a Google host (proof:publish P13 asserts it from the address policy and the
double's counters). Whether YouTube answers as the documentation says is the laptop rows below.

## Context
The owner wants a general-purpose editor that does as much as it can by itself, with no approval steps unless the owner switches one
on. A finished film usually goes somewhere: the owner's own YouTube channel, or a folder. Publishing is the one act of the editor that
leaves the computer and cannot be undone by the editor.

## Decisions (as built)
1. **Two destinations in version 1: YouTube and a folder.** Their forms are data in core (`PUBLISH_RULES`): fields by kind (line,
   paragraph, tags, choice, datetime, yes/no), accepted export formats, thumbnail rules; the provider descriptor
   (`packages/providers` `connectors/destinations.ts`) holds the sign-in endpoints, the one scope `youtube.upload`, and the exact API
   hosts. The plan's answer type in core carries `descriptionCut` ({chars, shown, note}) when a long description was shortened to keep
   a tool answer under 6,000 characters; the job always sends what the start request carries, never the cut preview.
2. **One check, `validatePublish`,** called by the form, REST, MCP and the job (again when the job runs): issues are the destination's
   own facts (title ≤ 100 characters without < >, description ≤ 5,000 UTF-8 bytes, tags ≤ 500 characters, publishAt only with
   private, made-for-kids answered, format, size, thumbnail type/size/long side ≥ 640); everything else is a warning and the publish
   continues.
3. **Open by default.** Any credential that may edit the project publishes, as itself, with no approval step. The answer always says
   the file leaves the editor and cannot be undone here (`publish_outward`); a YouTube upload is PRIVATE unless the request names
   another visibility (`visibility_default_private`) — a default, not a gate. When an agent publishes because open mode let it
   (`principal.open`), the job records an open-mode warning `agent_publish` (Hebrew and English, with the agent, the title and the
   destination), so the publish appears in the open-mode warnings list (`GET /api/v1/open-warnings`); the owner's own publish does
   not. Guarded mode (the owner's switch) keeps publishing and the folder setting to whoever acts as the owner (OPEN_GATES P1,
   403 `publish_guarded`).
4. **Floor C9d.** The Google OAuth client (made by the owner in their own Google Cloud project) and the YouTube sign-in are the owner's
   own session in both modes (403 `owner_required` for any agent, open mode included). Both live in the connectors key store
   (`publish.youtube.client`, `publish.youtube.token`, `<dataDir>/connectors/keys/`, 0600, never backed up, never answered, never
   logged; anything Google answers passes the store's redactor plus the live access token and session address, cut to 200
   characters); access tokens live in memory only. A walking test (publishContracts.test.ts) calls every publish route as the owner
   and as an open-mode agent, every publish tool plus get_job and cancel_job, collects every answer, job row, job event and console
   line, and finds none of the double's client secret, refresh tokens, access tokens or upload-session ids.
5. **Sign-in through a separate loopback listener** on 127.0.0.1, a free port, at most 10 minutes, exactly GET /callback, PKCE S256
   and a random state compared in constant time, closed after the first valid answer. The owner's own browser opens the authorize URL;
   the main app's Host/Origin/SameSite floor is unchanged (the ADR-0002 amendment: this listener is the only other door, loopback
   only, short-lived, one path). Starting a sign-in with no stored client answers 409 `destination_not_connected` with its next step.
6. **Upload as a durable `publish` job** (W1 owns the row, stages, cancel and recovery; W2's adapter owns everything that talks to
   Google; index.ts builds both from ONE `PublishDeps`). Through the safe downloader's floor (`safeOpen`, able to PUT a Buffer and to
   return a 308 as an answer): resumable protocol in 8 MiB chunks; the session address in `<dataDir>/publish/<jobId>.session` (0600,
   never backed up); the video id written into the job's stage JSON the moment the last PUT answers. Recovery reads that stage JSON:
   with a session file the adapter first shows the last stored bytes, then asks YouTube `bytes */LEN` and continues from its Range (or
   takes the id from a 200/201); with the id already stored and no session file it opens nothing and goes to the read-back; never a
   second session. The session file is removed when the row finishes — succeeded, failed, or canceled by a user — and kept on a
   shutdown, so a restart can still ask. **Done means the read-back**: `videos.list` must return the id with the (trimmed) title and
   the visibility sent; otherwise `publish_unverified` names the id and says the video may exist. A refused custom thumbnail (403) is
   success said as partial (`thumbnail_not_set`). Failure rows read as whole sentences in Hebrew even when a fact (status, seconds, id,
   file name) is missing; YouTube's own refusal reason is shown next to them.
7. **Thumbnail = the existing PNG export of a chosen frame** (verify C12): the frame under the playhead, with the film export's own
   variant, sequence and scale (the export job's view exposes them in `options`; tested), same `evaluate` and compositor as preview
   and export, every layer, no new op.
8. **Folder destination:** a folder set by the owner or, in open mode, an agent (verify D7); each publish makes a new folder named from
   the title and the date (cleaned for Windows), files written create-only, ' (2)' on a clash, size and sha256 of every copy checked; a
   folder inside the editor's data folder is refused (`folder_inside_data`: the editor's own store, a fact). The folder path is kept in
   `connectors.json` (backed up, no secret) and is also copied into each folder job's input, so **whoever can read that job (its row
   over REST, `get_job` over MCP, the job events) can read the folder path. That is fine in open mode, where every editing credential
   may set and use the folder anyway; it is a path on the owner's computer, not a secret.**
9. **Progress in the editor** comes from the project's event stream (the web store keeps `publish` job events by id); the step reads
   GET /jobs/:id once and then only every 5 s as a fallback while the stream is down.
10. **Third-party terms as they are:** YouTube's sentences are quoted with link and date (`PUBLISH_TERMS`), the AI-disclosure row is
    marked as a summary, and the API Services terms are marked as not read (`youtube.api_terms_unread`).
11. **Nothing calls a model.** The publish tools are found by the in-editor agent's `find_tools` for "youtube", "upload", "publish" and
    "folder" (tested with a scripted model), and every publish tool answer stays under 6,000 characters.

## Not built in version 1
The `make_thumbnail` op and a held-frame thumbnail sequence; a synthetic-content report that suggests the AI answer; the `license`
field; `categoryId`; playlists, captions upload, editing or removing a video after upload; TikTok, Instagram, Facebook, X, webhooks.

## Not verified (laptop rows; only the owner's account can show them)
P1 creating the Google project, consent screen and Desktop client following the card's guide line; P2 the 7-day Testing expiry as the
card estimates it; P3 a real export uploaded private and scheduled; P4 the thumbnail on an unverified and a verified channel; P5
`containsSyntheticMedia` and `selfDeclaredMadeForKids` as Studio shows them (and whether the API requires the latter); P6 how YouTube
counts tag characters; P7 whether `categoryId` is required; P8 Windows Firewall and the 127.0.0.1 listener; P9 whether videos.list
echoes a trimmed title (C17e); P10 a resumed PUT after an access-token refresh; and the YouTube API Services terms read by the owner.
