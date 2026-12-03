/**
 * The server side of «יצירה» (wave 8 `generate`; core generateContract.ts, providers generate/). LEAD-OWNED and frozen after the
 * pre-pass: the route and MCP names (re-exported from core), the runtime interface W1 builds (routes.ts calls it after its checks),
 * the not-built runtime, the route errors and the deps.
 *
 * RULES (decisions «generate» 2026-12-02; verify C1–C9):
 * - Scope: any credential that may edit the project (governance 'job') may estimate, generate, apply and dismiss; observe reads.
 *   A propose-only credential is refused (a candidate is applied through an internal op). Guarded mode: the owner's session only
 *   (`generate_guarded`, read through actsAsOwner: OPEN_GATES G1). Open mode: every stamped agent, no approval step; an agent's
 *   request logs `agent_generate` in the open warnings (service, estimate, the sent line) — a log, not a stop.
 * - Keys: `PUT/DELETE /api/v1/generate/:service/credentials` are the KEY FLOOR (FLOOR_SITES C9e, isOwnerFloor): a readable key spends
 *   the owner's money elsewhere. The key is read per call (generate/keys.ts generateKeyFor: a stored `generate.<id>` key, else the
 *   agent's key of the same provider, read-through and said on the card), never in a job row, a log, an error or an MCP answer; every
 *   provider text passes generateRedactor (C4). API calls use allowHosts = the descriptor's apiHosts and secretHeaders = [keyHeader].
 *   No result URL and no poll URL with a query is ever stored in a job row (agents read job rows).
 * - Money: generate/limits.ts (complete): one ledger row per provider request `<jobId>:gen<n>` for EVERY principal; per-request,
 *   monthly and the agents' budget checked in ONE immediate transaction; settle / release / unknown explicitly, never settleFor. The
 *   limits are the owner's (PUT /api/v1/generate/limits reads ownerKeeps: an agent cannot raise its own limit); held amounts are
 *   released through the EXISTING POST /api/v1/jobs/:ledgerId/budget/release (C3; no second door).
 * - «מה נשלח» from the built body (C5): the job stores adapter.build(req).attachments BEFORE sending.
 * - Candidates: held as blobs, each pinned until applied, dismissed or 7 days after the job (storage.ts GENERATE_JOB_TYPE branch, C8).
 */
import type { Context, Hono } from 'hono';
import { GENERATE_API, type GenerateApiKey, type GenerateApplyAnswer, type GenerateApplyBody, type GenerateEstimateAnswer, type GenerateRequestBody, type GenerationJobView, type GeneratorStateView } from '@pulseframe/core';
import type { GenBuiltRequest, GeneratorAdapter, GeneratorDescriptor } from '@pulseframe/providers';
import type { Scope } from '../auth.ts';
import type { AutonomySettings } from '../autonomy.ts';
import type { Config } from '../config.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';

export { GENERATE_JOB_TYPE, GENERATE_MCP_TOOLS, GENERATE_ROUTES } from '@pulseframe/core';
/** The data-directory file of the owner's generate limits (no secret; generate/limits.ts readGenerateLimits). */
export const GENERATE_FILE = 'generate.json' as const;
/** The ledger group of the owner's own requests (agents spend from their grant or `open-agents`, agent/ledger.ts ledgerGroup). */
export const GENERATE_OWNER_LEDGER = 'generate-owner' as const;

export function generateError<K extends GenerateApiKey>(key: K, details: Record<string, unknown> = {}, ...args: Parameters<(typeof GENERATE_API)[K]['message']>): ApiError {
  const r = GENERATE_API[key] as { status: number; code: string; message: (...a: unknown[]) => string; hint: string };
  return new ApiError(r.status, r.code, r.message(...args), details, r.hint);
}

/**
 * W1 builds it (apps/server/src/generate/runtime.ts). The checks before each call are routes.ts's (createGenerateService): scope,
 * project, propose refused, guarded (G1), governance 'job' (pause 423), the body schema.
 */
export interface GenerateRuntime {
  /** GET /api/v1/generate: services, models, prices with read dates, terms, setup state; NO network call */
  list(p: Principal): GeneratorStateView[];
  /** pure: build (no send) + price; refuses unknown service/model/size, an input that is not an image of the project */
  estimate(p: Principal, projectId: string, body: GenerateRequestBody): Promise<GenerateEstimateAnswer>;
  /** creates the durable job synchronously (idempotencyKey returns the first job), reserves, sends; 202 with the job view */
  start(p: Principal, projectId: string, body: GenerateRequestBody): Promise<GenerationJobView>;
  get(p: Principal, projectId: string, jobId: string): GenerationJobView;
  cancel(p: Principal, projectId: string, jobId: string): Promise<GenerationJobView>;
  /** the held candidate's bytes (range reads); 410 gen_candidate_gone once collected or dismissed */
  candidate(p: Principal, projectId: string, jobId: string, index: number, range: string | null): Promise<Response>;
  /** ONE gov commit of apply_generation (allowInternal) as the caller; gen_candidate_gone BEFORE the commit */
  apply(p: Principal, projectId: string, jobId: string, body: GenerateApplyBody): Promise<GenerateApplyAnswer>;
  dismiss(p: Principal, projectId: string, jobId: string, candidates: number[] | null): GenerationJobView;
}
const notBuilt = (): never => { throw generateError('notBuilt'); };
export const notBuiltGenerateRuntime: GenerateRuntime = {
  list: () => notBuilt(), estimate: async () => notBuilt(), start: async () => notBuilt(), get: () => notBuilt(), cancel: async () => notBuilt(),
  candidate: async () => notBuilt(), apply: async () => notBuilt(), dismiss: () => notBuilt(),
};

/** What W1's runtime is built from (http.ts passes it; tests and the proof inject adapters and the downloader's test policy). */
export interface GenerateDeps {
  cfg: Config; store: Store; gov: Governance;
  /** the server mode and the agents' owner-wide budget (autonomy.ts) */ autonomy: AutonomySettings | null;
  /** the adapters by service id (production: createGeminiAdapter; tests and the proof: the same adapter against the labelled double) */
  adapters?: Readonly<Record<string, GeneratorAdapter>>;
  /** TEST and PROOF only (labelled): the safe downloader's address policy that calls the double's address public */
  addressPolicy?: import('../sources/contract.ts').AddressPolicy;
  /** the network edge (W2 transport.ts); tests may inject a recording one */ transport?: GenerateTransport;
}

/**
 * The network edge (W2: apps/server/src/generate/transport.ts), the seam W1's job calls. ONE provider request through safeOpen with
 * allowHosts = descriptor.apiHosts, secretHeaders = [auth.keyHeader], the key added in that header, the answer read capped at
 * GEN_LIMITS.maxAnswerBytes. Never retries. The C6 split is its result: `sent: false` = no byte reached the service (link_address_refused,
 * host_not_allowed, link_not_http, a connect failure) → the job releases the row; `sent: true` with `lost` = written but the answer is
 * gone (header_timeout, stalled, canceled after writing, network) → the row stays 'unknown'.
 */
export type GenerateSendResult =
  | { sent: true; lost: false; status: number; headers: Record<string, string | string[] | undefined>; body: Uint8Array }
  | { sent: true; lost: true; reason: string }
  | { sent: false; reason: string };
export interface GenerateTransport {
  send(d: GeneratorDescriptor, built: GenBuiltRequest, key: string, opts: { signal: AbortSignal; policy?: import('../sources/contract.ts').AddressPolicy }): Promise<GenerateSendResult>;
  /**
   * an output given as a URL: fetched with no key, allowHosts = `hosts` (the descriptor's outputHosts, every hop) on top of the address
   * floor, capped per task; a host outside them (or an empty list) is refused before connecting (GenerateOutputError 'output_host')
   */
  fetchOutput(url: string, maxBytes: number, opts: { signal: AbortSignal; hosts: readonly string[]; policy?: import('../sources/contract.ts').AddressPolicy }): Promise<{ bytes: Uint8Array; contentType: string | null }>;
}

export type GenerateEnv = { Variables: { principal: Principal } };
export type GenerateApp = Hono<GenerateEnv>;
export interface GenerateRouteDeps extends Omit<GenerateDeps, 'autonomy'> { autonomy?: AutonomySettings | null; need: (c: Context<GenerateEnv>, scope: Scope) => Principal; runtime?: GenerateRuntime }
