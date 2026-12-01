/**
 * apply_engine_result (internal, v1; «מנועים», wave 8 engines; engineContract.ts). Registered on import (index.ts). Issued by the
 * server's engine routes from a FINISHED run (never from caller-supplied pixels), committed as the credential that asked (open
 * semantics): one transaction, one undo, through the generic entity diff.
 *
 * Body (W2):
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
import { AssetSchema, type Asset } from './schema.ts';
import { ApplyEngineResultArgsSchema, ENGINE_OP, ENGINE_OP_REFUSALS, type ApplyEngineResultOutput, type EngineRow } from './engineContract.ts';
import { applyMediaResult, stepOp } from './mediaApply.ts';

/** A refusal of apply_engine_result: the row's code, its sentence and next step; details.why names the case. */
export function engineRefusal<K extends keyof typeof ENGINE_OP_REFUSALS>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof ENGINE_OP_REFUSALS)[K]['message']>): OpError {
  const r = ENGINE_OP_REFUSALS[key] as EngineRow<unknown[]>;
  return new OpError(r.code as OpErrorCode, r.message(...values), { ...details, why: r.why }, r.hint);
}

const EngineAssetSchema = AssetSchema.omit({ id: true });

defineOp({
  name: ENGINE_OP,
  version: 1,
  internal: true,
  description: 'Bring the result of an engine run («מנועים»: FFmpeg and other programs the editor runs) into the project: import its outputs (each with its engine record, the recipe to make it again) and place the primary one (a video with its sound), replace it in every clip that can show it, replace one clip, or keep it in the library only. Issued by the server from a finished run (POST …/engines/runs, POST …/engines/runs/:jobId/apply); one undo.',
  args: ApplyEngineResultArgsSchema,
  apply(d, a, ctx) {
    const thens = [a.place !== undefined, a.replaceAssetId !== undefined, a.replaceClipId !== undefined].filter(Boolean).length;
    if (thens > 1) throw engineRefusal('oneThen', { place: !!a.place, replaceAssetId: a.replaceAssetId ?? null, replaceClipId: a.replaceClipId ?? null });
    const assets: Omit<Asset, 'id'>[] = a.assets.map((raw, i) => {
      const parsed = EngineAssetSchema.safeParse(raw);
      if (!parsed.success) throw new OpError('invalid_args', `${ENGINE_OP}: output ${i + 1} is not a valid library file`, { index: i, issues: parsed.error.issues.slice(0, 20) });
      if (!parsed.data.provenance.engine) throw engineRefusal('noRecord', { index: i, contentHash: parsed.data.contentHash });
      return parsed.data;
    });
    const names = assets.map((x) => x.provenance.engine!.output);
    if (new Set(names).size !== names.length) throw new OpError('invalid_args', `${ENGINE_OP}: two files name the same output`, { outputs: names });
    const primaryAt = names.indexOf(a.primary);
    if (primaryAt < 0) throw engineRefusal('noPrimary', { primary: a.primary, outputs: names }, a.primary);

    const affected = new Set<string>();
    const parts: string[] = [];
    const assetIds: Record<string, string> = {};
    // the primary first (its lookups refuse before anything is imported), then the others in the order given
    const r = applyMediaResult(d, {
      asset: assets[primaryAt]!, by: ENGINE_OP,
      ...(a.sequenceId !== undefined ? { sequenceId: a.sequenceId } : {}), ...(a.place ? { place: a.place } : {}),
      ...(a.replaceAssetId !== undefined ? { replaceAssetId: a.replaceAssetId } : {}), ...(a.replaceClipId !== undefined ? { replaceClipId: a.replaceClipId } : {}),
    }, ctx, {
      replaceUnused: (assetId) => engineRefusal('replaceUnused', { replaceAssetId: assetId }, assetId),
      tooShort: (clipId, frames, details) => engineRefusal('tooShort', details, clipId, frames),
      thenKind: (kind, then, details) => engineRefusal('thenKind', { ...details, kind, then }, kind, then),
    });
    for (const id of r.affectedIds) affected.add(id);
    parts.push(...r.parts);
    assetIds[a.primary] = r.output.assetId;
    const o = r.output;
    const out: ApplyEngineResultOutput = {
      assetIds, primaryAssetId: o.assetId, deduplicated: o.deduplicated,
      ...(o.trackId ? { trackId: o.trackId } : {}), ...(o.clipId ? { clipId: o.clipId } : {}), ...(o.linkedClipId ? { linkedClipId: o.linkedClipId } : {}),
      ...(o.replacedClipIds ? { replacedClipIds: o.replacedClipIds } : {}), ...(o.unlinkedClipIds ? { unlinkedClipIds: o.unlinkedClipIds } : {}),
      ...(o.skippedClipIds && o.skippedClipIds.length ? { skippedClipIds: o.skippedClipIds } : {}),
    };
    assets.forEach((asset, i) => {
      if (i === primaryAt) return;
      const imp = stepOp(d, 'import_asset', { asset }, ctx, ENGINE_OP);
      for (const id of imp.affectedIds) affected.add(id);
      assetIds[names[i]!] = imp.output!.assetId as string;
      parts.push(imp.summary);
    });
    return { affectedIds: [...affected], summary: `Engine result: ${parts.join('; ')}`, output: { ...out } };
  },
});
