/**
 * «יצירה» — pictures from words and still-edits by a cloud model the owner connects with their own key (wave 8 `generate`). LEAD
 * PRE-PASS contract: limits, the record kept on the asset (`provenance.generation`), the wire types of the routes, the refusal /
 * failure tables (English here, Hebrew in packages/i18n/src/generate.ts HE_GENERATE), the internal op's arguments and refusals, and
 * the pure functions the builders and the interface share (complete: estimateCents, sentLine, priceStale, generatedOrigins,
 * generationLedgerId). Imports only zod and the shared rational-time schema.
 *
 * Order of authority (.artifacts/wave8/decisions.md "generate («יצירה») — lead decisions 2026-12-02" > generate-verify.md C1–C13 >
 * generate-plan.md):
 * - Version 1 ships ONE cloud adapter (Gemini: `image` and `image-edit`). The descriptor types stay provider-neutral (five task kinds,
 *   GEN_TASKS); video, speech and sound are reserved names only (GEN_V1_TASKS is what any route accepts).
 * - Money (C1–C3): every provider request is one budget_ledger row `<jobId>:gen<n>` (generationLedgerId) for EVERY principal, the owner
 *   included; reserve / settle / release / unknown are explicit (apps/server/src/generate/limits.ts), never Governance.settleFor (whose
 *   `WHERE job_id = <jobId>` can never match a generate row by construction). A request with an unknown price is REFUSED
 *   (`generate_price_unknown`) until a price row exists. Limits (per request, monthly) are the owner's settings, not approval gates.
 * - «מה נשלח» (C5) is computed from the attachments the adapter BUILT (sha256 of every byte array sent), never from the request intent.
 * - `apply_generation` is INTERNAL (the assistant's and the agent's prompt digests do not move; import_asset stays out of the tools).
 * - Wire shapes of every provider are "from documentation, not verified" until the owner's first successful request (C13).
 */
import { z } from 'zod';
import { RationalTimeSchema } from './keyframe.ts';

export type GenBilingual = { he: string; en: string };
/** Version of the record (`provenance.generation.v`). */
export const GENERATION_V = 1 as const;
/** The durable job type of one request (1–4 candidates). */
export const GENERATE_JOB_TYPE = 'generate.run' as const;
/** The internal op that brings one chosen candidate into the project. */
export const GENERATE_OP = 'apply_generation' as const;
/** Every task kind of the provider-neutral contract (descriptor types). */
export const GEN_TASKS = ['image', 'image-edit', 'video', 'speech', 'sound'] as const;
export type GenTask = (typeof GEN_TASKS)[number];
/** What version 1 accepts anywhere (decisions «generate»: Gemini picture-from-words and still-edit only). */
export const GEN_V1_TASKS = ['image', 'image-edit'] as const;
export type GenV1Task = (typeof GEN_V1_TASKS)[number];
/** The asset kind each task returns (validation fact). */
export const GEN_TASK_KIND: Readonly<Record<GenTask, 'image' | 'video' | 'audio'>> = { image: 'image', 'image-edit': 'image', video: 'video', speech: 'audio', sound: 'audio' };
export const GEN_WATERMARKS = ['synthid', 'engine', 'none', 'unknown'] as const;
export const GEN_COST_BASES = ['provider-reported', 'price-table', 'unknown'] as const;

/**
 * Limits (plan §3, as corrected by verify C1, C2, C12). Money in whole US cents. The per-request and monthly limits are the OWNER's
 * defaults (decisions: 100 and 500), changed or cleared on the «יצירה» card; they bound spending, they ask nobody for approval.
 */
export const GEN_LIMITS = {
  defaultPerRequestCents: 100, defaultMonthlyCents: 500,
  /** the highest per-request limit the owner can type (USD 1,000) */ maxPerRequestCents: 100_000,
  candidates: { min: 1, max: 4, default: 2 },
  maxPromptChars: 4000,
  /** an unapplied, undismissed candidate is kept this long after the job finished (storage.ts per-candidate pins, C8) */ keepDays: 7,
  /** per-task byte caps of one returned file (C12; readCapped / the collector), not 2 GiB */
  maxOutputBytes: { image: 52_428_800, audio: 52_428_800, video: 524_288_000 } as const,
  /** a service's JSON answer (inline base64 pictures included) is read whole up to this size */ maxAnswerBytes: 157_286_400,
  /** a provider's refusal text is shown verbatim, redacted, cut to this many characters */ providerTextChars: 600,
  /** a picture sent for an edit: its long side is never above this (to verify against the service's documented input limit) */ maxInputLongSide: 2048,
  /** a price read longer ago than this gets «המחיר נקרא ב־… וייתכן שהשתנה» (priceStale) */ priceStaleDays: 30,
  /** at most this many attachments per request (image-edit sends one picture in version 1) */ maxAttachments: 6,
} as const;

const Sha = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const RT = RationalTimeSchema;

/** One byte array that left the computer with a request (C5): which asset, which bytes (hash and size), which picture size. */
export const GenAttachmentSchema = z.object({
  assetId: z.string().max(80),
  /** for a frame cut from a clip (reserved: not in version 1) — the time on the asset's own clock */ at: RT.optional(),
  what: z.enum(['picture', 'frame', 'sound']),
  sha256: Sha, bytes: z.number().int().positive(),
  w: z.number().int().positive().optional(), h: z.number().int().positive().optional(),
  mimeType: z.string().max(80),
}).strict();
export type GenAttachment = z.infer<typeof GenAttachmentSchema>;

/**
 * provenance.generation (validate.ts generation_provenance): origin 'generated'; `sha256` equals the asset's original bytes
 * (`conform?.originalContentHash ?? contentHash`, C7a); no made / engine / voice / library / source / upload / derived beside it (C7b);
 * the asset's kind is GEN_TASK_KIND[task]. `service` is a plain string checked against the catalog at write time (C7c: no schema
 * change for a new service). Written only by apply_generation.
 */
export const GenerationRecordSchema = z.object({
  v: z.literal(GENERATION_V), jobId: z.string().max(80),
  service: z.string().min(1).max(40), model: z.string().min(1).max(80), task: z.enum(GEN_TASKS),
  prompt: z.string().max(GEN_LIMITS.maxPromptChars),
  params: z.record(z.string().min(1).max(24), z.union([z.number(), z.string().max(80), z.boolean()])).refine((r) => Object.keys(r).length <= 12, { message: 'at most 12 entries' }),
  /** what left the computer with the request, from the BUILT body (C5): empty for words only */
  sent: z.array(GenAttachmentSchema).max(GEN_LIMITS.maxAttachments),
  candidate: z.object({ index: z.number().int().min(0).max(GEN_LIMITS.candidates.max - 1), of: z.number().int().min(1).max(GEN_LIMITS.candidates.max) }).strict(),
  cost: z.object({ estimatedCents: z.number().int().nonnegative().nullable(), actualCents: z.number().int().nonnegative().nullable(), basis: z.enum(GEN_COST_BASES) }).strict(),
  watermark: z.enum(GEN_WATERMARKS),
  /** GEN_TERMS ids (providers catalog) shown with the request */ terms: z.array(z.string().max(60)).max(12),
  providerRequestId: z.string().max(200).nullable(),
  /** the adapter's wire status when the request ran (C13) */ wireStatus: z.enum(['documented-unverified', 'verified-on-laptop']),
  requestedAt: z.string().max(40), finishedAt: z.string().max(40), sha256: Sha,
}).strict().refine((r) => r.candidate.index < r.candidate.of, { message: 'candidate.index is below candidate.of', path: ['candidate'] });
export type GenerationRecord = z.infer<typeof GenerationRecordSchema>;

// ---------------------------------------------------------------- the internal op
export const ApplyGenerationArgsSchema = z.object({
  asset: z.record(z.string(), z.unknown()).describe('the asset as the server built it from the held candidate (AssetSchema without id; carries provenance.generation)'),
  sequenceId: z.string().optional(),
  place: z.object({ start: RT, trackId: z.string().optional(), duration: RT.optional() }).strict().optional(),
  replaceClipId: z.string().optional(),
}).strict();
export type ApplyGenerationArgs = z.infer<typeof ApplyGenerationArgsSchema>;
export interface ApplyGenerationOutput { assetId: string; deduplicated: boolean; trackId?: string; clipId?: string; linkedClipId?: string; replacedClipIds?: string[]; unlinkedClipIds?: string[] }

export interface GenRow<A extends unknown[] = unknown[], W extends string = string> { code: string; why: W; message: (...a: A) => string; hint: string }
const row = <A extends unknown[], W extends string = string>(code: string, why: W, message: (...a: A) => string, hint: string): GenRow<A, W> => ({ code, why, message, hint });
/** Refusals of apply_generation (details.why names the case; Hebrew in i18n generate.ts HE_GENERATE). */
export const GENERATE_OP_REFUSALS = {
  noRecord: row('incompatible', 'gen_no_record', () => 'this file has no generation record', 'Generate again and choose one of the candidates.'),
  oneThen: row('invalid_args', 'gen_one_then', () => 'place or replace a clip: one of them, not both', 'Send place, or replaceClipId, or neither to keep it in the library only.'),
  thenKind: row('incompatible', 'gen_then_kind', (kind: string, then: string) => `a generated ${kind} cannot be used to ${then}`, 'Choose a clip of the same kind (a picture for a picture clip, a sound for a sound clip), or place it instead.'),
  tooShort: row('out_of_bounds', 'gen_too_short', (clipId: string, frames: number) => `the generated file is shorter than clip ${clipId} (it needs ${frames} frames)`, 'Shorten that clip first, or place the file instead.'),
} as const;
export type GenerateOpRefusalKey = keyof typeof GENERATE_OP_REFUSALS;

// ---------------------------------------------------------------- routes
/** Every REST route (apps/server/src/generate/routes.ts registers, peopleSurfaces.ts classifies, openapi.ts documents each). */
export const GENERATE_ROUTES = [
  'GET /api/v1/generate',
  'GET /api/v1/generate/limits',
  'PUT /api/v1/generate/limits',
  'PUT /api/v1/generate/:service/credentials',
  'DELETE /api/v1/generate/:service/credentials',
  'POST /api/v1/projects/:id/generate/estimate',
  'POST /api/v1/projects/:id/generate',
  'GET /api/v1/projects/:id/generate/:jobId',
  'POST /api/v1/projects/:id/generate/:jobId/cancel',
  'GET /api/v1/projects/:id/generate/:jobId/candidates/:index',
  'POST /api/v1/projects/:id/generate/:jobId/apply',
  'POST /api/v1/projects/:id/generate/:jobId/dismiss',
] as const;
/** The MCP tools (mcp.ts). The tool `apply_generation` is a SERVER tool (it commits the internal op of the same name from a held candidate; no op enters the tool list). A held reservation is released through the existing `POST /api/v1/jobs/:jobId/budget/release` (C3), with the row id as jobId. */
export const GENERATE_MCP_TOOLS = ['list_generators', 'estimate_generation', 'generate', 'get_generation', 'apply_generation', 'dismiss_generation'] as const;

export const GenerateRequestBodySchema = z.object({
  service: z.string().min(1).max(40), model: z.string().min(1).max(80).optional(),
  task: z.enum(GEN_V1_TASKS),
  prompt: z.string().trim().min(1).max(GEN_LIMITS.maxPromptChars),
  candidates: z.number().int().min(GEN_LIMITS.candidates.min).max(GEN_LIMITS.candidates.max).optional(),
  /** a size the model row lists ('1024x1024' …); absent = the row's first */ size: z.string().regex(/^\d{2,5}x\d{2,5}$/).optional(),
  /** image-edit: the image asset of the project to change (sent to the service: the sent line names it) */ inputAssetId: z.string().max(80).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
}).strict().refine((b) => (b.task === 'image-edit') === (b.inputAssetId !== undefined), { message: 'image-edit names inputAssetId; image does not', path: ['inputAssetId'] });
export type GenerateRequestBody = z.infer<typeof GenerateRequestBodySchema>;
/** The estimate (no network call): price × units × candidates (estimateCents) and the sent line of the BUILT body (sentLine). */
export interface GenerateEstimateAnswer {
  service: string; model: string; task: GenV1Task; candidates: number;
  /** null = no price row: the request is refused (generate_price_unknown) */ cents: number | null;
  basis: 'price-table' | 'unknown'; priceReadAt: string | null; priceStale: boolean;
  limits: GenerateLimitsAnswer['limits'];
  /** the per-request or monthly limit this estimate would pass, if any (the request would end spend_limit_reached) */ overLimit: 'per_request' | 'monthly' | 'agents_budget' | null;
  sent: GenAttachment[]; sentLine: GenBilingual; lines: GenBilingual[]; wireStatus: 'documented-unverified' | 'verified-on-laptop';
}
export const GENERATE_JOB_STATES = ['queued', 'sending', 'collecting', 'held', 'refused', 'failed', 'canceled'] as const;
export interface GenerationCandidateView {
  index: number; of: number; kind: 'image' | 'video' | 'audio'; contentHash: string; bytes: number; mimeType: string;
  w: number | null; h: number | null; appliedAssetId: string | null; dismissed: boolean;
  /** GET …/candidates/:index; null once gone (applied files live on as assets; others leave 7 days after the job) */ url: string | null;
  keepUntil: string;
}
export interface GenerationJobView {
  jobId: string; projectId: string; status: string; state: (typeof GENERATE_JOB_STATES)[number]; stage: string | null;
  service: string; model: string; task: GenV1Task; prompt: string; requestedBy: string;
  sent: GenAttachment[]; sentLine: GenBilingual;
  cost: { estimatedCents: number | null; actualCents: number | null; basis: (typeof GEN_COST_BASES)[number]; ledger: { id: string; state: string; reservedCents: number; actualCents: number | null }[] };
  candidates: GenerationCandidateView[];
  /** a provider's refusal, shown verbatim after «השירות סירב:» (redacted, cut to providerTextChars) */ refused: { providerCode: string; providerText: string } | null;
  failure: { code: GenFailCode; message: string; hint: string } | null;
  warnings: { code: string; [fact: string]: string | number }[];
  elapsedSeconds: number; wireStatus: 'documented-unverified' | 'verified-on-laptop';
}
export const GenerateApplyBodySchema = z.object({
  candidate: z.number().int().min(0).max(GEN_LIMITS.candidates.max - 1),
  sequenceId: z.string().optional(),
  place: z.object({ start: RT, trackId: z.string().optional(), duration: RT.optional() }).strict().optional(),
  replaceClipId: z.string().optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
}).strict();
export type GenerateApplyBody = z.infer<typeof GenerateApplyBodySchema>;
export interface GenerateApplyAnswer { revision: number; transactionId: string; assetId: string; clipId: string | null; trackId: string | null; deduplicated: boolean }
export const GenerateDismissBodySchema = z.object({ candidates: z.array(z.number().int().min(0).max(GEN_LIMITS.candidates.max - 1)).min(1).max(GEN_LIMITS.candidates.max).optional() }).strict();
export const GenerateLimitsBodySchema = z.object({
  perRequestCents: z.number().int().min(1).max(GEN_LIMITS.maxPerRequestCents).optional(),
  /** null = no monthly limit (the owner cleared it) */ monthlyCents: z.number().int().nonnegative().nullable().optional(),
}).strict();
export type GenerateLimitsBody = z.infer<typeof GenerateLimitsBodySchema>;
export interface GenerateLimits { perRequestCents: number; monthlyCents: number | null }
export const DEFAULT_GENERATE_LIMITS: GenerateLimits = { perRequestCents: GEN_LIMITS.defaultPerRequestCents, monthlyCents: GEN_LIMITS.defaultMonthlyCents };
export interface GenerateLimitsAnswer {
  limits: GenerateLimits; month: string;
  /** every principal's generate rows of the month (settled actual + reserved + unknown) */ spentCents: number; heldCents: number;
  /** rows left 'unknown' (sent, answer lost or canceled after sending): released by the owner through POST /api/v1/jobs/:ledgerId/budget/release */
  held: { ledgerId: string; jobId: string; cents: number; at: string; status: string | null }[];
}
export const GenerateCredentialsBodySchema = z.object({ key: z.string().trim().min(1).max(1024) }).strict();
/** One service as GET /api/v1/generate lists it (no network call). */
export interface GeneratorStateView {
  id: string; name: GenBilingual; where: 'cloud' | 'this-computer';
  state: 'ready' | 'not_connected' | 'not_built';
  /** where the key comes from: a stored generate key, the agent's key of the same provider (read-through, said on the card), or none */ keySource: 'generate' | 'agent' | null;
  keyAddedAt: string | null; next: GenBilingual | null;
  models: { id: string; label: string; tasks: GenTask[]; sizes: string[]; price: { usd: number | null; unit: string; readAt: string; source: string; confirmed: boolean; stale: boolean } | null; watermark: (typeof GEN_WATERMARKS)[number] }[];
  terms: { id: string; text: string; source: string; readAt: string; verify: boolean }[];
  wireStatus: 'documented-unverified' | 'verified-on-laptop'; cancel: string;
}

// ---------------------------------------------------------------- refusals and failures
/** Route refusals (generate/contract.ts generateError; Hebrew: HE_GENERATE). */
export const GENERATE_API = {
  notBuilt: { status: 501, code: 'generate_not_built', message: () => 'generating pictures is not built in this version yet', hint: 'Nothing was sent and nothing was spent. Update the editor and try again.' },
  guarded: { status: 403, code: 'generate_guarded', message: () => 'generating is closed to agents in guarded mode', hint: 'Ask the owner to generate it from the editor, or to switch the server to open mode (Settings › Access).' },
  proposeOnly: { status: 403, code: 'insufficient_scope', message: () => 'a propose-only credential cannot generate or apply a candidate', hint: 'Ask the owner, or use a credential that may edit this project.' },
  ownerRequired: { status: 403, code: 'owner_required', message: () => 'a service key and the spending limits are set from the owner\'s own editor window', hint: 'The owner sets them in Settings › «חיבורים» › «יצירה».' },
  unknownService: { status: 404, code: 'generate_unknown_service', message: (id: string) => `no generating service named ${id} in this editor`, hint: 'List the services with GET /api/v1/generate.' },
  unknownModel: { status: 404, code: 'generate_unknown_model', message: (id: string) => `the service has no model ${id} for this task`, hint: 'List the models with GET /api/v1/generate.' },
  notConnected: { status: 409, code: 'generate_not_connected', message: (name: string) => `${name} is not connected: no key is stored`, hint: 'The owner pastes a key in Settings › «חיבורים».' },
  priceUnknown: { status: 409, code: 'generate_price_unknown', message: (model: string) => `the price of ${model} is not known, so nothing is spent on it`, hint: 'Add the price of your plan for this model, or choose a model with a price.' },
  spendLimit: { status: 402, code: 'spend_limit_reached', message: (which: string, limit: number, cents: number) => `this request (${cents} cents) would pass the ${which} limit of ${limit} cents`, hint: 'Ask for fewer candidates, or raise or clear the limit in Settings › «חיבורים» › «יצירה». Nothing was sent.' },
  inputNotImage: { status: 422, code: 'generate_input_not_image', message: (assetId: string) => `${assetId} is not a picture of this project`, hint: 'Choose a still picture (an image file) to change by words.' },
  badSize: { status: 422, code: 'generate_bad_size', message: (size: string) => `the model does not make pictures of size ${size}`, hint: 'Choose one of the sizes GET /api/v1/generate lists for the model.' },
  jobNotFound: { status: 404, code: 'generate_job_not_found', message: () => 'no such generating request in this project', hint: 'List jobs with GET /api/v1/projects/:id/jobs.' },
  notHeld: { status: 409, code: 'generate_not_held', message: () => 'this request has no candidates to choose from (it is still running, was refused, failed or was canceled)', hint: 'Wait until GET …/generate/:jobId shows its candidates.' },
  candidateUnknown: { status: 404, code: 'gen_candidate_unknown', message: (i: number) => `the request has no candidate ${i}`, hint: 'Choose one of the candidates GET …/generate/:jobId lists.' },
  candidateGone: { status: 410, code: 'gen_candidate_gone', message: (i: number) => `candidate ${i} is no longer kept (dismissed, or more than 7 days old)`, hint: 'Generate again; applied candidates live on as files of the project.' },
  notYours: { status: 403, code: 'generate_not_yours', message: () => 'this request was made by another credential', hint: 'Read and apply your own requests; the owner\'s session sees all of them.' },
} as const;
export type GenerateApiKey = keyof typeof GENERATE_API;
/** Why a request ends without candidates: facts and the provider's own answer, each with the next step (job.failure). */
export const GEN_FAIL_CODES = ['provider_refused', 'provider_unauthorized', 'provider_no_credit', 'provider_rate_limited', 'provider_unavailable', 'bad_request', 'provider_unreachable', 'answer_unknown', 'answer_unreadable', 'output_invalid', 'output_too_large', 'spend_limit_reached', 'canceled'] as const;
export type GenFailCode = (typeof GEN_FAIL_CODES)[number];
export const GEN_FAILURES: Readonly<Record<GenFailCode, { message: string; hint: string; charged: 'no' | 'unknown' | 'yes' }>> = {
  provider_refused: { message: 'the service refused the request', hint: 'Its own words are shown as they came. Change the words yourself if you want to try again; nothing is retried by itself.', charged: 'no' },
  provider_unauthorized: { message: 'the service did not accept the key', hint: 'Paste the key again in Settings › «חיבורים», exactly as the service shows it.', charged: 'no' },
  provider_no_credit: { message: 'the service says the account has no credit or quota left', hint: 'Check the plan or billing on the service\'s own site.', charged: 'no' },
  provider_rate_limited: { message: 'the service asked to wait before the next request', hint: 'Wait a minute and press again; nothing was charged.', charged: 'no' },
  provider_unavailable: { message: 'the service answered that it is unavailable or had an error of its own, and made no picture', hint: 'Try again in a few minutes; nothing is re-sent by itself. Held as not charged (whether the service bills such an answer is not checked here).', charged: 'no' },
  bad_request: { message: 'the service answered that the request was not one it takes, and made no picture', hint: 'The service\'s words are in the job\'s failure detail. Change the words, the size or the picture and try again; nothing is re-sent by itself.', charged: 'no' },
  provider_unreachable: { message: 'the service could not be reached; nothing was sent', hint: 'Check the internet connection and try again.', charged: 'no' },
  answer_unknown: { message: 'the request was sent but its answer was lost, so it may have been charged', hint: 'The amount stays held until the owner checks the service\'s billing and releases it in Settings › «חיבורים» › «יצירה». Nothing is re-sent by itself.', charged: 'unknown' },
  answer_unreadable: { message: 'the service answered in a form this version does not read', hint: 'The service may have changed its answer; the amount stays held until the owner checks the billing. Report it so the adapter can be checked.', charged: 'unknown' },
  output_invalid: { message: 'what the service returned is not a picture this editor can open', hint: 'Nothing was added. Try again; the amount was charged by the service.', charged: 'yes' },
  output_too_large: { message: 'a returned file is larger than this editor accepts for its kind', hint: 'Nothing was added. Ask for a smaller size.', charged: 'yes' },
  spend_limit_reached: { message: 'the request would pass a spending limit; nothing was sent', hint: 'Ask for fewer candidates, or raise or clear the limit in Settings › «חיבורים» › «יצירה».', charged: 'no' },
  canceled: { message: 'the request was stopped', hint: 'If it was already sent, the service may charge for it anyway: the amount stays held until the owner releases it.', charged: 'unknown' },
};

// ---------------------------------------------------------------- pure functions (complete)
/** The ledger row id of provider request `n` (1-based) of job `jobId`: never equal to a job id, so Governance.settleFor never touches it. */
export const generationLedgerId = (jobId: string, n: number): string => `${jobId}:gen${n}`;
/** The SQL LIKE pattern every generate row id matches (the monthly generate sum, limits.ts). */
export const GENERATION_LEDGER_LIKE = '%:gen%';
/**
 * The estimate in whole cents: ceil(units × usd × 100) per candidate, times candidates (plan §4). Integer, identical in Node and the
 * browser. null when the price is unknown (usd null) — the request is then refused, never sent at an unknown price.
 */
export function estimateCents(price: { usd: number | null } | null, units: number, candidates: number): number | null {
  if (!price || price.usd === null || !Number.isFinite(price.usd) || price.usd < 0) return null;
  if (!Number.isInteger(units) || units < 0 || !Number.isInteger(candidates) || candidates < 1) throw new RangeError('units is a whole number ≥ 0 and candidates a whole number ≥ 1');
  // the descriptor's USD figure has at most 4 decimals; work in 1/10,000 of a cent to keep the ceil exact
  const perUnitMicro = Math.round(price.usd * 1_000_000);
  return Math.ceil((perUnitMicro * units) / 10_000) * candidates;
}
/** A price read more than GEN_LIMITS.priceStaleDays before `now` (ISO dates). */
export function priceStale(readAt: string, now: Date): boolean {
  const t = Date.parse(readAt);
  if (!Number.isFinite(t)) return true;
  return now.getTime() - t > GEN_LIMITS.priceStaleDays * 86_400_000;
}
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));
/**
 * «מה נשלח» (C5), from the attachments of the BUILT request: «נשלח ל־Google: הטקסט בלבד» / «… הטקסט ותמונה אחת מהפרויקט ("חוף")».
 * `names` maps asset ids to the names shown (absent → the id). Pure; the job, the open-warnings row and the record all read it.
 */
export function sentLine(serviceName: GenBilingual, attachments: readonly Pick<GenAttachment, 'assetId' | 'what'>[], names: Readonly<Record<string, string>> = {}): GenBilingual {
  if (attachments.length === 0) return { he: `נשלח ל־${serviceName.he}: הטקסט בלבד`, en: `Sent to ${serviceName.en}: the words only` };
  const pics = attachments.filter((a) => a.what !== 'sound'), sounds = attachments.filter((a) => a.what === 'sound');
  const list = (xs: typeof attachments) => xs.map((a) => `"${names[a.assetId] ?? a.assetId}"`).join(', ');
  const he: string[] = [], en: string[] = [];
  if (pics.length) { he.push(`${plural(pics.length, 'תמונה אחת', '{n} תמונות')} מהפרויקט (${list(pics)})`); en.push(`${plural(pics.length, 'one picture', '{n} pictures')} from the project (${list(pics)})`); }
  if (sounds.length) { he.push(`${plural(sounds.length, 'קובץ קול אחד', '{n} קובצי קול')} מהפרויקט (${list(sounds)})`); en.push(`${plural(sounds.length, 'one sound', '{n} sounds')} from the project (${list(sounds)})`); }
  return { he: `נשלח ל־${serviceName.he}: הטקסט ו${he.join(' ו')}`, en: `Sent to ${serviceName.en}: the words and ${en.join(' and ')}` };
}
/** The generated files of a document by service and model (the export reminder line, the agent summary). Sorted, distinct. */
export function generatedOrigins(doc: { assets: Readonly<Record<string, { provenance: { generation?: { service: string; model: string } } }>> }): { service: string; model: string; assetIds: string[] }[] {
  const by = new Map<string, { service: string; model: string; assetIds: string[] }>();
  for (const [id, a] of Object.entries(doc.assets)) {
    const g = a.provenance.generation;
    if (!g) continue;
    const k = `${g.service}\u0000${g.model}`;
    const e = by.get(k) ?? { service: g.service, model: g.model, assetIds: [] };
    e.assetIds.push(id);
    by.set(k, e);
  }
  return [...by.values()].map((e) => ({ ...e, assetIds: e.assetIds.sort() })).sort((a, b) => (a.service + a.model < b.service + b.model ? -1 : 1));
}
