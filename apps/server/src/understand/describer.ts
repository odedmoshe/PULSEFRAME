/**
 * The describer of «מה יש בקליפ» on the agent track's adapters (wave 8 understand, W2; decision 1, verify C1). No second wire client:
 * ONE `adapter.turn` per span with 1–4 JPEG frames in ONE user message, `tools: []` (both families leave an empty list out of the
 * body), `maxOutputTokens: UNDERSTAND_LIMITS.replyMaxTokens` (800), `cache: false`, `parallelToolCalls: false`, and no temperature
 * (the request type has no such field). A describe request is a single turn: no providerState is kept.
 *
 * Money (agent/ledger.ts): one budget_ledger row per call, `modelCallLedgerId(jobId, n)`: reserved before (boundCents: the ledger's
 * labelled heuristic, request JSON characters / 4 at the row's prices, 0 when unpriced), settled with costCents(row, usage) after,
 * released on a provider error that charged nothing, left `unknown` otherwise (and for a call in flight at a crash: recover()).
 * 402 budget_reached comes out of reserveModelCall unchanged: the job stops failed with its words.
 *
 * The producer (who wrote a notes file): describer = the adapter's family ('mock-scripted' → 'TEST-DOUBLE-describer', the labelled
 * test double), providerId, model, modelFile null (no local weights ledger in v1), prompt pf-describe/1, long side 768, density,
 * frames per span, minimum span; id = the first 16 hex of sha256(producerCanonical(body)).
 */
import { createHash } from 'node:crypto';
import { DESCRIBE_PROMPT_ID, DESCRIBE_SYSTEM, describeUserText, producerCanonical, sourceTimeOfFrame, UNDERSTAND_LIMITS, type Asset, type DescriberKind, type NotesProducer, type NotesProducerBody } from '@pulseframe/core';
import { AgentProviderError, costCents, type AgentModelRow, type AgentTurnRequest, type AgentTurnResponse } from '@pulseframe/providers';
import { chargedIsUnknown, markModelCallUnknown, releaseModelCall, reserveModelCall, settleModelCall } from '../agent/ledger.ts';
import type { ResolvedProvider } from '../agent/contract.ts';
import type { Principal } from '../governance.ts';
import type { Store } from '../store.ts';
import type { DescribeFrame, Describer } from './contract.ts';
import { jpegSize } from './testDescriber.ts';

export const describerKindOf = (family: ResolvedProvider['adapter']['family']): DescriberKind => (family === 'mock-scripted' ? 'TEST-DOUBLE-describer' : family);

export function producerOf(resolved: ResolvedProvider, framesPerSpan: number, density: number, longSide: number = UNDERSTAND_LIMITS.longSide): NotesProducer {
  const body: NotesProducerBody = {
    describer: describerKindOf(resolved.adapter.family), providerId: resolved.endpoint.providerId, model: resolved.endpoint.model, modelFile: null,
    prompt: DESCRIBE_PROMPT_ID, longSide, density, framesPerSpan, minSpanSeconds: UNDERSTAND_LIMITS.minSpanSeconds,
  };
  return { ...body, id: createHash('sha256').update(producerCanonical(body), 'utf8').digest('hex').slice(0, 16) };
}

/** The describe request of one span (exported for the request-shape test). */
export function describeRequest(frames: readonly DescribeFrame[]): AgentTurnRequest {
  return {
    system: DESCRIBE_SYSTEM,
    messages: [{ role: 'user', text: describeUserText(frames), images: frames.map((f) => ({ mediaType: 'image/jpeg' as const, base64: Buffer.from(f.jpeg).toString('base64'), label: f.label })) }],
    tools: [],
    maxOutputTokens: UNDERSTAND_LIMITS.replyMaxTokens,
    cache: false,
    parallelToolCalls: false,
  };
}

export function createDescriber(resolved: ResolvedProvider, framesPerSpan: number): Describer {
  return {
    kind: describerKindOf(resolved.adapter.family),
    providerId: resolved.endpoint.providerId,
    model: resolved.endpoint.model,
    local: resolved.preset.local,
    framesPerSpan,
    describe: (frames, signal) => resolved.adapter.turn(describeRequest(frames), resolved.endpoint, resolved.key, signal),
  };
}

/** «frame time» label of a key frame in the file's own time: mm:ss.s (display only; nothing stored as seconds). A photo: "a photo". */
export function frameLabel(asset: Asset, frame: number): string {
  if (!asset.video) return 'a photo';
  const t = sourceTimeOfFrame(asset, frame);
  const tenths = Number((BigInt(t.value) * 10n) / BigInt(t.timescale));
  const m = Math.floor(tenths / 600), s = Math.floor((tenths % 600) / 10), d = tenths % 10;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

export interface LedgerCtx { store: Store; principal: Principal; jobId: string; ownerBudgetCents: number | null; row: AgentModelRow | null }
export type DescribeOutcome = { ok: true; res: AgentTurnResponse } | { ok: false; error: AgentProviderError };

/**
 * Estimated input tokens of one describe request (a HEURISTIC, labelled wherever it is shown): text ≈ characters / 4; a picture ≈ one
 * token per 28×28 pixel patch of its size read from the JPEG header (packages/providers agentCost.ts's rule for pictures; the
 * base64 characters are NOT counted as text, which would over-reserve about 30 times). The provider's own `usage` settles the call.
 */
export function estimateRequestTokens(frames: readonly DescribeFrame[]): { text: number; images: number; total: number } {
  const req = describeRequest(frames);
  const text = Math.ceil((req.system.length + (req.messages[0] as { text: string }).text.length) / 4);
  const images = frames.reduce((n, f) => { const { w, h } = jpegSize(f.jpeg); return n + Math.ceil(w / 28) * Math.ceil(h / 28); }, 0);
  return { text, images, total: text + images };
}
/** The reserved bound of one call in cents: the estimate above plus the full reply limit at the row's prices; 0 when unpriced. */
export function spanBoundCents(row: AgentModelRow | null, frames: readonly DescribeFrame[]): number {
  const c = costCents(row, { inputTokens: estimateRequestTokens(frames).total, outputTokens: UNDERSTAND_LIMITS.replyMaxTokens });
  return c === null ? 0 : Math.ceil(c * 10000) / 10000;
}

/**
 * One describe call with its ledger row `n`. Throws ApiError 402 budget_reached (nothing sent) and whatever is not a provider's
 * answer (an abort: the row is left unknown, the call may have been sent).
 */
export async function describeWithLedger(ctx: LedgerCtx, n: number, describer: Describer, frames: readonly DescribeFrame[], signal: AbortSignal): Promise<DescribeOutcome> {
  reserveModelCall(ctx.store, ctx.principal, ctx.jobId, n, spanBoundCents(ctx.row, frames), ctx.ownerBudgetCents);
  let res: AgentTurnResponse;
  try { res = await describer.describe(frames, signal); }
  catch (e) {
    if (e instanceof AgentProviderError) {
      if (chargedIsUnknown(e.code)) markModelCallUnknown(ctx.store, ctx.jobId, n); else releaseModelCall(ctx.store, ctx.jobId, n);
      return { ok: false, error: e };
    }
    markModelCallUnknown(ctx.store, ctx.jobId, n);
    throw e;
  }
  settleModelCall(ctx.store, ctx.jobId, n, res.usage ? costCents(ctx.row, res.usage) : null);
  return { ok: true, res };
}
