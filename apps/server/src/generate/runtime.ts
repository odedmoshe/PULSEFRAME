/**
 * The «יצירה» runtime (wave 8 generate; contract.ts GenerateRuntime). BUILDER W1 owns this file (with job.ts, validate.ts and the
 * runtime's tests). Until W1 builds it every call answers 501 generate_not_built (GENERATE_RUNTIME_BUILT false: the proof reads it).
 *
 * What W1 builds (.artifacts/wave8/generate-w1.md; plan §3.7 as corrected by verify C1–C3, C6–C8):
 * - list: GENERATORS with each adapter's ready(keySet), generateKeyFor's source, prices with priceStale, terms; no network call;
 * - estimate: the model row and size (unknownModel / badSize), the input picture (inputNotImage), adapter.build(req) for the
 *   attachments, estimateCents per request (null → cents null, basis 'unknown'), overLimit from limits.ts sums, sentLine;
 * - start: the durable job GENERATE_JOB_TYPE created synchronously (idempotencyKey → the first job), intent + clientRequestId +
 *   attachments persisted BEFORE send; price unknown → generate_price_unknown (nothing reserved); reserveGeneration (all requests,
 *   one transaction); open mode + agent → openWarning('agent_generate', {service, cents, sent}) logged; send each request through
 *   safeOpen with allowHosts = descriptor.apiHosts, secretHeaders = [auth.keyHeader]; the C6 split (never sent → release; sent and
 *   lost → unknown, job failed answer_unknown); parse; refused → release + job failed provider_refused with the redacted quote;
 *   collect + validate (sniffMedia + describeMedia agree with GEN_TASK_KIND, decodes, sides ≥ 16 px, byte caps); settle; hold;
 * - cancel (abort the request; after writing → unknown), get, candidate (bytes, range), apply (gen_candidate_gone BEFORE the commit;
 *   one gov.commitAs allowInternal apply_generation with the record; generate_not_held), dismiss.
 */
import { notBuiltGenerateRuntime, type GenerateDeps, type GenerateRuntime } from './contract.ts';

/** True once W1 has built the runtime. */
export const GENERATE_RUNTIME_BUILT: boolean = false;

export function createGenerateRuntime(deps: GenerateDeps): GenerateRuntime {
  void deps;
  return notBuiltGenerateRuntime;
}
