/**
 * apply_generation (internal, v1; «יצירה», wave 8 generate; generateContract.ts). Registered on import (index.ts). Issued only by the
 * server's apply route / MCP tool from a HELD candidate of a finished `generate.run` job (never from caller-supplied pixels), committed
 * as the credential that asked: one transaction, one undo, through the generic entity diff. LEAD PRE-PASS, COMPLETE (the shared apply
 * body, engines precedent):
 * - one of place / replaceClipId, or none (library only); both → oneThen;
 * - `asset` parsed as AssetSchema without its id; it must carry provenance.generation (noRecord);
 * - applyMediaResult (mediaApply.ts) with GENERATE_OP_REFUSALS (thenKind: a picture for a sound clip or a sound for a picture clip;
 *   tooShort); replaceAssetId is not offered by this op.
 * The record is checked against the file by validateProject at the end of the transaction (validate.ts generation_provenance).
 * A candidate that is gone (dismissed, collected) is refused by the server BEFORE the commit (gen_candidate_gone, 410).
 */
import { defineOp, OpError, type OpErrorCode } from './ops.ts';
import { AssetSchema } from './schema.ts';
import { ApplyGenerationArgsSchema, GENERATE_OP, GENERATE_OP_REFUSALS, type ApplyGenerationOutput, type GenRow } from './generateContract.ts';
import { applyMediaResult } from './mediaApply.ts';

/** A refusal of apply_generation: the row's code, its sentence and next step; details.why names the case. */
export function generateRefusal<K extends keyof typeof GENERATE_OP_REFUSALS>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof GENERATE_OP_REFUSALS)[K]['message']>): OpError {
  const r = GENERATE_OP_REFUSALS[key] as GenRow<unknown[]>;
  return new OpError(r.code as OpErrorCode, r.message(...values), { ...details, why: r.why }, r.hint);
}

const GeneratedAssetSchema = AssetSchema.omit({ id: true });

defineOp({
  name: GENERATE_OP,
  version: 1,
  internal: true,
  description: 'Bring one chosen candidate of a picture-generating request («יצירה»: a picture from words, or a still changed by words, made by a service the owner connected) into the project with its generation record (service, model, the words, what was sent, the cost): place it, replace one clip, or keep it in the library only. Issued by the server from a held candidate (POST …/generate/:jobId/apply); one undo.',
  args: ApplyGenerationArgsSchema,
  apply(d, a, ctx) {
    if (a.place !== undefined && a.replaceClipId !== undefined) throw generateRefusal('oneThen', { place: true, replaceClipId: a.replaceClipId });
    const parsed = GeneratedAssetSchema.safeParse(a.asset);
    if (!parsed.success) throw new OpError('invalid_args', `${GENERATE_OP}: the candidate is not a valid library file`, { issues: parsed.error.issues.slice(0, 20) });
    const asset = parsed.data;
    if (!asset.provenance.generation) throw generateRefusal('noRecord', { contentHash: asset.contentHash });
    const r = applyMediaResult(d, {
      asset, by: GENERATE_OP,
      ...(a.sequenceId !== undefined ? { sequenceId: a.sequenceId } : {}), ...(a.place ? { place: a.place } : {}),
      ...(a.replaceClipId !== undefined ? { replaceClipId: a.replaceClipId } : {}),
    }, ctx, {
      // unreachable: this op never sends replaceAssetId
      replaceUnused: (assetId) => new OpError('invalid_args', `${GENERATE_OP}: replacing every clip of a file is not offered`, { replaceAssetId: assetId }),
      tooShort: (clipId, frames, details) => generateRefusal('tooShort', details, clipId, frames),
      thenKind: (kind, then, details) => generateRefusal('thenKind', { ...details, kind, then }, kind, then),
    });
    const o = r.output;
    const out: ApplyGenerationOutput = {
      assetId: o.assetId, deduplicated: o.deduplicated,
      ...(o.trackId ? { trackId: o.trackId } : {}), ...(o.clipId ? { clipId: o.clipId } : {}), ...(o.linkedClipId ? { linkedClipId: o.linkedClipId } : {}),
      ...(o.replacedClipIds ? { replacedClipIds: o.replacedClipIds } : {}), ...(o.unlinkedClipIds ? { unlinkedClipIds: o.unlinkedClipIds } : {}),
    };
    return { affectedIds: r.affectedIds, summary: `Generated: ${r.parts.join('; ')}`, output: { ...out } };
  },
});
