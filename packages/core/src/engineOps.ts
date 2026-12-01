/**
 * apply_engine_result (internal, v1; «מנועים», wave 8 engines; engineContract.ts). Registered on import (index.ts). Issued by the
 * server's engine routes from a FINISHED run (never from caller-supplied pixels), committed as the credential that asked (open
 * semantics): one transaction, one undo, through the generic entity diff.
 *
 * PRE-PASS: registered with its arguments, wording and fuzz rows; the body refuses engine_not_built. W2 writes the body:
 * - one of place / replaceAssetId / replaceClipId, or none (library only); several → oneThen;
 * - each of `assets` parsed as AssetSchema without its id; each must carry provenance.engine (noRecord); `primary` must name one of them
 *   by its record's `output` (noPrimary); every asset is imported (dedup by contentHash), in the order given;
 * - the primary goes through the shared apply body applyMediaResult (mediaApply.ts) with ENGINE_OP_REFUSALS (replaceUnused, tooShort,
 *   thenKind) — C2: only clips the output can serve are replaced, a partner follows when the output serves it, else it is unlinked and
 *   listed (unlinkedClipIds → the route's warning engine_sound_unlinked); a video with sound is placed with its sound;
 * - the output is ApplyEngineResultOutput (assetIds by output name).
 * The engine record is checked against each file by validateProject at the end of the transaction (validate.ts engine_provenance).
 */
import { defineOp, OpError, type OpErrorCode } from './ops.ts';
import { ApplyEngineResultArgsSchema, ENGINE_BUILT, ENGINE_OP, ENGINE_OP_REFUSALS, type EngineRow } from './engineContract.ts';

/** A refusal of apply_engine_result: the row's code, its sentence and next step; details.why names the case. */
export function engineRefusal<K extends keyof typeof ENGINE_OP_REFUSALS>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof ENGINE_OP_REFUSALS)[K]['message']>): OpError {
  const r = ENGINE_OP_REFUSALS[key] as EngineRow<unknown[]>;
  return new OpError(r.code as OpErrorCode, r.message(...values), { ...details, why: r.why }, r.hint);
}

defineOp({
  name: ENGINE_OP,
  version: 1,
  internal: true,
  description: 'Bring the result of an engine run («מנועים»: FFmpeg and other programs the editor runs) into the project: import its outputs (each with its engine record, the recipe to make it again) and place the primary one (a video with its sound), replace it in every clip that can show it, replace one clip, or keep it in the library only. Issued by the server from a finished run (POST …/engines/runs, POST …/engines/runs/:jobId/apply); one undo.',
  args: ApplyEngineResultArgsSchema,
  apply(_d, a) {
    // W2 replaces this with the body described above (and flips ENGINE_BUILT.op)
    throw engineRefusal('notBuilt', { primary: a.primary, built: ENGINE_BUILT.op });
  },
});
