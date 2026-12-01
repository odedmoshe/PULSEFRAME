/**
 * apply_made_clip (internal, v1; «קליפ מקוד», wave 8 `motioncode`; madeContract.ts). Registered on import (index.ts).
 * Issued by the server's made routes from a FINISHED render job (never from caller-supplied pixels), committed as the credential
 * that asked (open semantics, decisions.md motioncode 2): one transaction, one undo, through the generic entity diff.
 *
 * The body (plan §3.2, verify C8):
 * - `asset` is parsed as AssetSchema without its id; refused with noRecord without provenance.made and notVideo unless kind 'video';
 *   then imported with import_asset's own deduplication by contentHash (the public op is called through getOp(..).apply, so the
 *   two cannot drift);
 * The import / place / replace steps are the shared apply body (mediaApply.ts applyMediaResult, owned by the engines pre-pass);
 * for a made file (no sound) it does exactly what this op did before:
 * - place: without trackId, add_track (video) on the sequence — new picture tracks go on top of the picture tracks (ops.ts newTrack)
 *   — then add_clip with withLinkedAudio false, both through getOp(..).apply as apply_take does (takeOps.ts); add_clip's own
 *   refusals (start not on a frame, a busy or non-picture track) pass on in their own words;
 * - replaceAssetId: replace_clip_media { clipId, assetId, linked: 'detach' } on every media clip on a picture track, in every
 *   sequence, that shows it (the clip keeps its id, place, length, transform, keyframes and effects); its out_of_bounds becomes
 *   tooShort with the clip id and the frames it needs (at the project rate, rounded up); none shows it → replaceUnused. When the
 *   rendered file is the same bytes as the one it replaces (dedup gives the same asset), nothing is replaced and the output says so
 *   (replacedClipIds empty);
 * - both place and replaceAssetId → placeAndReplace; neither → library only.
 * The made record is checked against the file by validateProject at the end of the transaction (validate.ts made_provenance:
 * frames, transparency, values) — a mismatch is refused as invalid_result, a fact about the file.
 */
import { defineOp, OpError, type OpErrorCode } from './ops.ts';
import { AssetSchema } from './schema.ts';
import { ApplyMadeClipArgsSchema, MADE_OP, MADE_OP_REFUSALS, type ApplyMadeClipOutput, type MadeRow } from './madeContract.ts';
import { applyMediaResult } from './mediaApply.ts';

/** A refusal of apply_made_clip: the row's code, its sentence and next step; details.why names the case. */
export function madeRefusal<K extends keyof typeof MADE_OP_REFUSALS>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof MADE_OP_REFUSALS)[K]['message']>): OpError {
  const r = MADE_OP_REFUSALS[key] as MadeRow<unknown[]>;
  return new OpError(r.code as OpErrorCode, r.message(...values), { ...details, why: r.why }, r.hint);
}

const MadeAssetSchema = AssetSchema.omit({ id: true });

defineOp({
  name: MADE_OP,
  version: 1,
  internal: true,
  description: 'Bring a clip made by a page («קליפ מקוד») into the project: import the rendered transparent video (with its made record) and place it on a new top track, replace it in every clip that shows an earlier version, or keep it in the library only. Issued by the server from a finished render job (POST …/made/render, POST …/made/jobs/:jobId/apply); one undo.',
  args: ApplyMadeClipArgsSchema,
  apply(d, a, ctx) {
    if (a.place && a.replaceAssetId !== undefined) throw madeRefusal('placeAndReplace', { replaceAssetId: a.replaceAssetId });
    const parsed = MadeAssetSchema.safeParse(a.asset);
    if (!parsed.success) throw new OpError('invalid_args', 'apply_made_clip: the asset is not a valid library file', { issues: parsed.error.issues.slice(0, 20) });
    const asset = parsed.data;
    if (!asset.provenance.made) throw madeRefusal('noRecord', { contentHash: asset.contentHash });
    if (asset.kind !== 'video' || !asset.video) throw madeRefusal('notVideo', { kind: asset.kind });
    // the shared apply body (mediaApply.ts, engines pre-pass): a made file has no sound, so only clips on picture tracks are served
    const r = applyMediaResult(d, { asset, by: MADE_OP, ...(a.sequenceId !== undefined ? { sequenceId: a.sequenceId } : {}), ...(a.place ? { place: a.place } : {}), ...(a.replaceAssetId !== undefined ? { replaceAssetId: a.replaceAssetId } : {}) }, ctx, {
      replaceUnused: (assetId) => madeRefusal('replaceUnused', { replaceAssetId: assetId }, assetId),
      tooShort: (clipId, frames, details) => madeRefusal('tooShort', details, clipId, frames),
      thenKind: (_kind, _then, details) => madeRefusal('notVideo', details),
    });
    const o = r.output;
    const out: ApplyMadeClipOutput = { assetId: o.assetId, deduplicated: o.deduplicated, ...(o.trackId ? { trackId: o.trackId } : {}), ...(o.clipId ? { clipId: o.clipId } : {}), ...(o.replacedClipIds ? { replacedClipIds: o.replacedClipIds } : {}) };
    return { affectedIds: r.affectedIds, summary: `Clip made by a page: ${r.parts.join('; ')}`, output: { ...out } };
  },
});
