# ADR-0051 (draft): «יצירה» — pictures from words and still-edit through a cloud service the owner connects

Status: **Accepted as built (integration, 2026-12-02; branch `wt/gen-int`). Proved only on a labelled double; the service has NOT been tried; every wire shape is from documentation or the builder's reading.** Status: draft by the generate integrator, 2026-12-02 (the lead files it under the next free number).
Sources: `.artifacts/wave8/generate-plan.md` as corrected by `generate-verify.md` (C1–C13, verify wins), the lead decisions
«generate» of 2026-12-02 and the pre-pass confirmation line (`decisions.md`), the integration notes after W1/W2/W3.

## Context
Creators ask for a picture that does not exist yet (a title card, a background, a cut-away) or for a still of their own changed by
words. The editor already brings provider results in through durable jobs (ADR-0007) and applies media through `applyMediaResult`.
Cloud generation adds what the local engines never had: money spent per request on the owner's own account, an API key, and the
owner's media leaving the machine. Product scope (2026-11-26): autonomy first, open by default, no new approval gates — limits the
owner sets are allowed, warnings instead of refusals.

## Decision

### A provider-neutral contract; version 1 ships one adapter
- `packages/providers/src/generate/`: `GeneratorDescriptor` (id, name, apiHosts, auth `{kind:'key', keyHeader, sharesAgentKey}`,
  models with tasks, sizes, limits, price rows with source and read date, terms rows, watermark, `wireStatus`) and `GeneratorAdapter`
  (`ready(keySet)`, `build(req) → {method, url, headers, body, attachments, requests}`, `parse(status, body) → done | refused | failed`).
  The descriptor types name five task kinds; version 1 implements two (`image`, `image-edit`).
- ONE adapter in version 1: Google Gemini (`gemini-3.1-flash-image`), because every service multiplies the unverified surface
  (wire shapes, billing of refusals and cancels, terms) and none of it can be tried in this environment. ElevenLabs is the first
  follow-up (and the real test of "one adapter file"); the owner was asked which services they want.
- `ProviderAdapter` (ComfyUI-shaped: graph, stage, node readiness) is deliberately not reused.
- The network edge is the server's `generate/transport.ts`, not the adapter: the adapter is pure (build/parse), so every request goes
  through one place that owns hosts, keys and the sent/lost split.

### Money
- Its own reservation (`apps/server/src/generate/limits.ts`), modelled on `reserveAssistant` / `agent/ledger.ts`, never on
  `Governance.reserve` / `settleFor`: one `budget_ledger` row per provider request, id `<jobId>:gen<n>` (never equal to a job id, so
  `settleFor` cannot settle it at the estimate and a canceled job with attempt 0 cannot release money already sent).
- EVERY principal writes rows: the owner's session under `generate-owner`, an agent under its grant (or `open-agents`).
- Limits, checked in ONE `.immediate()` SQLite transaction before anything is sent: per request (default 100 cents, the whole
  request's estimate), monthly for generate (default 500 cents; every principal's generate rows of the UTC month; the owner changes or
  clears it), and for an agent the agents' budget (its grant's, or the owner-wide `agentBudgetCents`, which also counts model calls).
  Over a limit → 402 `spend_limit_reached` / `budget_exceeded` with the numbers; nothing reserved, nothing sent. The limits live in
  `generate.json`; `PUT /api/v1/generate/limits` reads `ownerKeeps` (an agent cannot raise its own limit). They are spend limits,
  not approval gates. A test sends two requests at once (REST and MCP) against a limit with room for one: exactly one is reserved.
- A request whose price is unknown is refused (`generate_price_unknown`) until a price row exists; the owner can type the price of
  their plan (`generate-prices.json`, backed up). No estimate → no send; the estimate is stored on the job.
- Ledger states: `reserved` → `settled` (the service answered with a picture answer: the provider-reported cost where its usage maps to
  the price unit, else the price-table amount, labelled; it stays settled when the returned file then fails validation or could not
  be fetched — the service charged), `released` (nothing was charged: never sent, a refusal before any picture, `provider_*` error
  answers incl. 400 `bad_request` and 5xx `provider_unavailable`), `unknown` (sent and the answer lost, canceled after the request was
  written, an unreadable answer, a restart during the call). `unknown` is held against the limits until the owner releases it through
  the EXISTING `POST /api/v1/jobs/:ledgerId/budget/release` (no second door; A22 unchanged: an open agent may release, logged).
- Never resent: no automatic retry; a restart ends a cut-off request (`answer_unknown`, its row unknown; never-sent rows released).
- The in-editor agent: a `generate` call is checked against the run's remaining spend (its own estimate first) and its reserved cents
  are added to the run's spend; the run stops at its limit; `TOOL_EFFECTS.generate = money_spent`; «ביטול הכול» lists the money.
- Sent or not (C6): the safe downloader's additive `onRequestWritten` hook tells the transport when hop 0's whole request was handed to
  the connection. A stop, a header timeout or a network failure before that is "not sent" (released); after it, unknown.

### Keys
- Stored per service as `generate.<id>` in the connectors key store (owner floor C9e: `PUT/DELETE /api/v1/generate/:service/credentials`);
  else, said on the card, the in-editor agent's key of the same provider, read through per call. Never kept in memory past the call,
  never in a job row, a log, an error, provenance or an MCP answer: every provider text passes `generateRedactor` (stored connector
  keys ∪ the agent's shared key ∪ the key of the call, typed and URL-encoded).
- In a header only (`x-goog-api-key`), never `?key=`; the transport refuses a built request that carries either. The safe downloader
  drops `authorization` and every `secretHeaders` entry on a redirect to another host.
- Outbound hosts: API calls go only to the descriptor's `apiHosts` (every hop). An output given as a URL would be fetched through the
  address floor only, with no key; the Gemini adapter reads inline pictures only, so version 1 has no such path in use.

### Validation
Every returned file is checked before it becomes a candidate (`generate/validate.ts`: sniffed type, decodable, dimensions, size caps
per kind through `readCapped`), then held as a blob with a still. Lying outputs (text served as image/png, zero bytes, a truncated
PNG) fail `output_invalid` with the reason. The adapter's parse is narrow: any shape it does not know is `answer_unreadable` with the
service's own words, never a guess.

### What is sent («מה נשלח»)
Computed from the request body the adapter BUILT (`attachments`: asset id, sha256, bytes, size of each picture in the body), stored on
the job before sending, rendered as the sent line, the open-warnings row and the provenance record. proof:generate G3 compares the
hash the double received with `attachments[0].sha256`.

### Provenance
`apply_generation` (internal op, on `applyMediaResult`) imports one held candidate and places it, replaces one picture clip, or keeps it
in the library only — ONE commit, one undo. `provenance.generation` records service, model, task, words, params, what was sent, candidate
n of m, cost (estimate, actual, basis), watermark, terms ids, wireStatus, times and the file's hash; no key, no URL. `service` is a
string checked against the catalog at write time (not a schema enum). Exclusive with the other provenance kinds. The assistant and agent
prompt digests do not move (the op stays internal). Apply of a dismissed or collected candidate is 410 `gen_candidate_gone` before the
commit. Candidates stay pinned per candidate until applied, dismissed or 7 days after the job finished (a dismissed candidate's blob
stays while a sibling is kept: keeps more, never less); an applied one is kept by the document, so undo/redo after the clean-up works
(unit test with a real clean-up). Export adds one reminder line `generated_content` naming the services with YouTube's disclosure sentence.

### Modes
Open mode: any stamped editing agent may estimate, generate, apply and dismiss within the limits, with no approval step; each agent
request is logged `agent_generate` (service, count, estimate, sent line) in the open warnings. Guarded mode: the owner's session only
(OPEN_GATES G1); a request's job is read, cancelled, applied and dismissed by whoever acts as the owner or the agent that made it (G2).

## What is NOT verified (laptop rows)
No request has ever reached Google from this project. Every wire shape is "from documentation" (providers-research.md §4.2/§4.3/§4.6,
read 2026-11-26) or W2's reading; the interface says the service was not tried here until the owner's first successful request. The
lead tried to read the provider's documentation on 2026-12-02; the host was outside this session's network, so nothing was re-read.
W2's reading, verbatim (`packages/providers/src/generate/gemini.ts`), each a laptop row:
- R1 the picture in the request: a part `{"inline_data":{"mime_type":"image/png","data":"<base64>"}}` after the words part;
- R2 `generationConfig: {"responseModalities":["TEXT","IMAGE"], "imageConfig":{"aspectRatio":"16:9","imageSize":"2K"}}`, the aspect
  ratio reduced from the catalog size and the image size from its price variant (catalog priceVariantFor);
- R3 the answer: `{"candidates":[{"content":{"parts":[{"text":"…"},{"inlineData":{"mimeType":"image/png","data":"<base64>"}}]},
  "finishReason":"STOP"}], "usageMetadata":{…}, "responseId":"…"}` — pictures are `inlineData` parts (camelCase); a part marked
  `"thought": true` is the model's working and is skipped; any other part kind is unreadable;
- R4 a refusal arrives as 200: `promptFeedback.blockReason` (+ `blockReasonMessage`) or a candidate with a `finishReason` other than a
  picture (e.g. `IMAGE_SAFETY`, + `finishMessage`) and no picture part — shown as given, never retried;
- R5 an error body `{"error":{"code":<http status>,"message":"…","status":"<code>"}}`; 429 is a lack of quota/credit
  (provider_no_credit) only when a code string reads `quota_exceeded` (the recorded name), else the service asks to wait
  (provider_rate_limited); a 400 whose details carry `reason: "API_KEY_INVALID"` is a refused key;
  (integration: any other 400 with that error shape is bad_request, a 500/502/503/504 with it provider_unavailable; released);
- R6 one picture per request: no candidate count is sent (catalog candidates.native false), so n candidates are n requests;
- R7 no idempotency field is documented in the repository: clientRequestId is NOT sent.
Also to verify: the endpoint (`generateContent` is called legacy beside the Interactions API), the key header, the sizes the model takes,
SynthID on the output; whether the agent's key (free or paid tier) reaches the image model; billing of a refusal (input tokens?), of a
5xx/400 answer and of a request canceled after sending; the real cost against Google's usage page. Prices are the repository's radar
figures (TOOL_RADAR_AI_2026-11-26 §3: about USD 0.0504 at 2K, 0.113 at 4K), NOT confirmed. Terms: the paid/free training lines are
quoted from the terms page as recorded 2026-11-26; output ownership and recognisable people are "to verify".

## What is cut from version 1
Video (Omni, «המשך השוט»), speech, music and effects (ElevenLabs entirely), the local voice in this tab and the `speech.ts` extraction,
the Sound-tab select, nesting of the AI tabs («יצירה» is a fifth tab), proof checks 7, 8, 14 (restart mid-poll: no polling without
video) and 15.

## Consequences
- The ledger can show `unknown` amounts that only the owner's look at the service's billing resolves.
- Adding a service = one adapter file, one descriptor row, one double, its i18n lines and laptop rows.
- proof:generate runs G1–G6, G9–G13, G16, G17 (the keyboard path on the double, real placement and one undo) and G18 (reads the
  a11y/test-id evidence) on the labelled double `double: gemini-gen` only.


## Incident recorded by the lead (2026-12-02)

During the integration one unit test, written before the real transport existed, ran after the merge against the real transport and the catalog host `generativelanguage.googleapis.com`: ONE POST left this container with a made-up test key and a test prompt (no owner key, no owner data, no file). Whether it reached the provider or was refused by the session's network proxy was not established (the documentation host on the same vendor was outside the session's network the same day). It broke the standing rule that no real provider is contacted in tests. Fixed: the test now uses a loopback host the address floor refuses before any socket, and a static guard `apps/server/src/generate/noNetwork.test.ts` allows the real transport only in reviewed test files and requires the `generateTest` seam for any booted test server that holds a generate key.
