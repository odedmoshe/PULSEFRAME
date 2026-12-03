# ADR-0043: «מה יש בקליפ» — footage notes: shots measured on import, descriptions through the agent's model adapters, search over them

Status: **Accepted (lead, 2026-11-26; decisions «understand» 1–8, verify C1–C13); integrated on `wt/und-int` (2026-12-01).** On the
integration branch, after the last merge: `pnpm typecheck`; the understand unit tests (23 files, 183 pass); the guard tables
(autonomy source walk, drawnSites, test-ports, peopleSurfaces, openapi, ops-fuzz, lessonContract, understand-fuzz: 147 pass); the suites
that count revisions or analyses (shorts, templates, import, agent, MCP: 187 pass; every startServer suite: 225 pass); `proof:agent`'s
adapter part (checks 11 and 13: the request shapes after empty `tools` are no longer sent); `pnpm build`; `pnpm proof:understand`
**18/18 named checks** (20 rows with 16b and 16c). Not run here: `proof:shorts`, `proof:search`, `proof:pearls`, `proof:phase9`,
`proof:editor-interactions`, `audit:a11y`, `audit:testids` (this track adds no rows to the last three yet). The describer in every proof
and test is the LABELLED test double `TEST-DOUBLE-describer/1`; **no real model has described any footage, and nobody has read a real
model's description.**

## Context
Creators want to find "the shot where the blue car passes" in their own footage and want the agent to know what is in each clip without
watching it. Search by names, dates and words said (wave 7) cannot see pictures. This track measures shots without a model on every
video import, and — when the owner has connected a model that takes pictures — writes short descriptions of stretches of footage that
the editor's search, the agent and the source viewer read. Plan: `.artifacts/wave8/understand-plan.md`; corrections C1–C13:
`understand-verify.md` (wins over the plan).

## Decisions
1. **Notes live outside the document, in the main database** (`footage_notes`, `footage_note_spans`; `apps/server/src/understand/notesDb.ts`).
   A notes file is JSON text keyed by (content hash, producer id), validated by `FootageNotesDataSchema` before it is written (C13: text,
   not a blob, so storage clean-up never walks it and backups carry it). The document holds only a **pointer** per asset
   (`analyses[assetId].notes`: producer, model, digest of the JSON, span counts) written by the registered op `attach_footage_notes`
   through `Store.commit`. A pointer whose digest differs from the stored row shows nothing. Notes travel in a project archive
   (`notes/<hash>-<producer>.json`, validated and put back on import; an existing row is never replaced).
2. **Shots on import, no model** (decision 4, C3, C6): a store `revision` whose ops hold `import_asset` starts (or joins) the project's one
   `understand` job; never the `derivative` event. Shots are measured with the existing scene detector on the editing proxy with the
   proxy's own start time, one file at a time under the `heavy` lane (a 429 `busy` is retried); all shots of a pass are ONE commit of N
   `attach_analysis` ops by `server:understand`, shown «אוטומטי», undoable. A scenes record a person edited is never overwritten
   (re-checked right before the commit). **Consequences, said here (C13):** after every video import the project gets one more revision
   (`server:understand`, «Find scene cuts»); scene cuts become timeline snap targets; the shorts planner reads them, so an existing shorts
   plan turns stale when shots land (its fingerprint changes); scene markers are taken before beats in the marker budget, so many false
   cuts can push beat markers out. The suites that count revisions or analyses pass with the new commit (no test needed changing).
3. **The describer is the agent track's adapter** (decision 1, C1): `providers.resolve(providerId, model)`; one `adapter.turn` per span
   with 1–4 JPEG key frames in ONE request (default 1 for a local model, 3 for a cloud one; long side 768 local / 512 cloud), no tools,
   no temperature, 800 reply tokens, no cache marks; one spending-ledger row per call (reserve → settle / release / unknown). No second
   wire client, no key stored by this track; connecting a provider stays the agent track's floor. Replies are validated by
   `validateDescribeReply` (nothing repaired, Hebrew fields kept only with Hebrew letters, a cut reply is `reply_cut`); text from media
   and from model replies is data, not instructions (said in every tool description).
4. **Money (owner, 2026-12-01: cost is the top concern).** An automatic run NEVER calls a cloud model: it measures shots and ends
   `needs_request`; descriptions with a cloud model start only when the owner presses «תיאור הקליפים» or an agent calls
   `understand_footage` (calling it IS the request; its description says it costs money). A local model describes on import by itself.
   Settings, status and the estimate make no call. Every describe job has a spend limit (25 cents); it stops `spend_limit_reached`
   with the numbers, keeps what was described, and the next start continues from the stored spans. The editor shows the labelled
   estimate (cents a stretch, a minute, this file) before the button and the amount spent of the limit while and after a run; the status
   answer carries the project's latest ended job for that (additive field `last`). Proven: `understandCost.test.ts` (zero calls and zero
   ledger rows for settings, status and an automatic run with a cloud describer and a stored key; an explicit start makes calls with one
   ledger row each) and proof checks 16b and 16c.
5. **Times and alignment** (decision 3, C2, C4): spans are planned by core `understandSpans` (density 10 or 30 s, minimum span 2 s);
   key frames are decoded from the proxy by decode index; every time a reader sees goes through `sourceTimeOfFrame` as an exact rational.
   Proof checks 3 and 4: the barcode read from every frame the double received equals the span's keys, and span times equal
   `sourceTimeOfFrame` exactly, including a file whose picture starts 0.5 s late.
6. **Resume and cancel** (C12): each validated span is stored at once, keyed by its key frames; a restart re-sends at most the span in
   flight (its first ledger row `unknown`); cancel stops at a span boundary and attaches nothing; the next run reuses the stored spans.
   A start that joins an open job with no run in memory (between a restart and recovery) writes the request onto the job row.
7. **Readers** (decisions 5, 6, C8–C10): `get_shots` (50 a page), `describe_clip` (20 rows a page, one caption language, words said
   only on request) and `find_in_footage`'s notes section «לפי מה שתואר». Pages end before the answer passes the in-editor agent's
   6,000-character tool answer (or 16 KB), so a page is never cut; each tool says what it does in its first sentence (≤ 160 characters)
   for `find_tools`. Notes are given to every credential in both modes; nothing is withheld from agents. On-screen numbers are not read
   as years. Every description shown names its model and «לא נבדק».
8. **Open by default** (ADR-0036): no owner-only route; reading is `observe`, starting and settings are `edit`, cancelling needs
   governance `job`. No new gate.
9. **Cut for version 1** (decision 7): automatic re-describe when the model changes (a button instead: state `stale_model`), the 3 s
   density, clip-to-timeline mapping in `describe_clip`, the drawer card status line, sound events, OCR engine, video upload to a
   provider, embeddings of text.

## What only the laptop can show (BLOCKERS rows L1–L11 of the plan)
The default local model and its VRAM; seconds per frame; Hebrew caption quality; JSON validity of real replies; cost per hour of
footage on each cloud row; whether omitting an empty `tools` and sending several images works on each real provider; whether a local
server needs `response_format` (not added: the research only says llama.cpp supports `json_schema`). Nothing is claimed about quality
before those rows.

## Consequences
- One more automatic revision per video import (point 2), visible and undoable.
- The source viewer lists shots for every measured video, with descriptions once a model has described them.
- Known open items: the editor-interactions and a11y audits have no rows for this track's panel yet; the browser proof (check 17)
  checks the spend line after a run, while the estimate before the button is covered by unit tests only.


## Amendment (2026-12-01): automatic analysis commits are background commits

# understand's automatic commit and undo — finding and rule (worktree wt/und-undo, 2026-12-01)

## Facts (apps/server/src/understand/undo.test.ts; the store before the fix)
- Undo is per actor (store.ts `undo`: default target = the caller's newest 'edit'/'redo'). The automatic run commits as
  `server:understand`, so the owner's Ctrl+Z never took a step on it (no wasted undo) and answered nothing_to_undo after the
  owner's own last edit. Semantic rebase (`baseRevision`) was never refused by it: it writes only `analysis:<assetId>`.
- Two real defects: (1) the owner's Ctrl+Z of their OWN import (POST …/assets, kind 'edit') became `409 undo_conflict` once
  the file's scene cuts landed (the record named a file the undo removed) — same for «ביטול הכול» of an agent that imported;
  (2) any edit sharing the file's analysis record (beats by hand, a stabilise's camera motion) could no longer be undone once
  the automatic cuts were written into that record afterwards.
- The proof failures were the proofs' snapshots/counts racing the commit (agent 3/5, lifeline 8, stabilise S4/S19,
  editor-interactions stabilisation row) and reverse-sound's "revision+1" over ALL commits.

## Existing convention followed
ADR-0023 transaction kind 'background' ("a result nobody typed": the import queue's commits; skipped by the default Ctrl+Z
target, never abandons a redo, reversible by transaction id). Requested analyses (speech, moments, stabilise, tracking,
analyze, multicam sync) commit as the REQUESTER with kind 'edit': they are that person's undo step, unchanged.

## Rule (proposed ADR paragraph)
An automatic analysis result is committed through Store.commit as a registered op, under its own `server:*` actor, with kind
'background'. A background commit never takes a step in anyone's Ctrl+Z, never abandons a redo, and does not make a rebase
conflict by itself (rebase is per entity). An undo (single or «ביטול הכול») never fails or changes meaning because of it:
(a) records of a file (analysis, transcript) written ONLY by background commits go with that file when the undo takes the file
away; (b) a file's analysis record that background commits alone changed after the reversed transaction is restored to that
transaction's own `before` for the parts it changed, keeping the parts the background commits wrote. Overlapping parts, or any
non-background change in between, keep the honest `undo_conflict`. The undo's stored diff holds the merged states, so its redo
is exact and replay equals the document. The owner still removes a background result on purpose by its transaction id
(ShotList «ביטול», POST …/undo {transactionId}). The command bar's STRICT `expectedRevision` commit still answers
stale_revision when any commit lands, background included (it re-plans; unchanged on purpose).

## Code
- apps/server/src/store.ts: `mergeBackground` and `backgroundDependents`, used by `undo` and `undoActor`; CommitRequest.kind doc.
- apps/server/src/understand/job.ts:295,385: `kind: input.auto ? 'background' : 'edit'`; runtime.ts:24 notes pointer reads both kinds.

## Later (not changed now)
- Any future automatic-on-import work (auto transcription, auto beats of music, auto moments, auto search index commits) must
  commit as a `server:*` actor with kind 'background' to get this rule.
- The editor's activity list/history labels could show background rows as "automatic" (web reads `kind`).
- `mergeBackground` handles kind 'analysis' records only; a background writer of other entity kinds would need its own merge.

## Amendment (2026-12-02): strict commits behind only by background commits

A strict commit (`expectedRevision`) that is behind only by `kind: 'background'` commits (at most 64) is accepted when its ops, with the same idSeed, make byte-identical entity changes on the planned document (the current one with the background commits' `before` states restored) and on the current document (`backgroundSince`, `sameAsPlanned` in `apps/server/src/store.ts`). Anything that reads or writes what a background commit touched, or any non-background commit in between, stays `stale_revision`. The undo record is the diff against the current document. Shared commit path, so UI, REST and MCP agree. Tests: `apps/server/src/understand/undo.test.ts` (5 cases, 2 fail without the change).
