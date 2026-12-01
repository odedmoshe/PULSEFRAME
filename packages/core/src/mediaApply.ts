/**
 * The shared apply body of a made file (wave 8): "import, then place / replace everywhere / replace one clip / library only", in the
 * caller's transaction. ONE helper, used by apply_made_clip (madeOps.ts) and apply_engine_result (engineOps.ts), owned by the engines
 * pre-pass (engines-verify.md "Lead decisions": shared apply body) with the replace rules of verify C2:
 *
 * - import: import_asset with its own deduplication by contentHash (the public op through getOp(..).apply, as apply_take does).
 * - place: a picture (video or image) goes on `trackId` or on a NEW video track (new picture tracks go on top), sound on `trackId` or a
 *   NEW audio track; a video WITH sound is placed with its linked sound (add_clip withLinkedAudio true; made files have no sound);
 *   an image takes `duration` or add_clip's own still default. add_clip's refusals (a start between frames, a busy track) pass on.
 * - replace (replaceAssetId: every media clip of every sequence that shows that file; replaceClipId: that one clip): only clips on a
 *   track the new file can serve are replaced (a video track needs a picture, an audio track sound); the others are left as they are
 *   and listed (skippedClipIds). A served clip's linked partners FOLLOW (replace_clip_media linked 'follow') when the new file can
 *   serve every partner's track and every partner shows the same file as the clip; otherwise the clip is unlinked from them
 *   (linked 'detach') and the partners keep the old file (unlinkedClipIds: the caller warns, engine_sound_unlinked). Partners that
 *   followed are not replaced twice. replace_clip_media's out_of_bounds becomes the caller's tooShort with the clip and the frames it
 *   needs (rounded up, plus a transition's spare frames). No served clip → replaceUnused (replaceAssetId) or thenKind (replaceClipId).
 *   When the new file is the same bytes as the old (dedup gives the old asset), nothing is replaced (replacedClipIds empty).
 * The refusals are the caller's own rows (MADE_OP_REFUSALS / ENGINE_OP_REFUSALS), passed in, so each op keeps its codes and words.
 */
import * as T from '@pulseframe/time';
import { findClip, getOp, OpError, partnersOf, type OpContext, type OpResult } from './ops.ts';
import type { Asset, Clip, ProjectDocument, Track } from './schema.ts';

type RT = T.RationalTime;
/** The caller's refusals (each returns the OpError to throw). */
export interface MediaApplyRefusals {
  replaceUnused(assetId: string): OpError;
  tooShort(clipId: string, frames: number, details: Record<string, unknown>): OpError;
  /** replaceClipId names a clip on a track the new file cannot serve */
  thenKind(kind: string, then: string, details: Record<string, unknown>): OpError;
}
export interface MediaApplyRequest {
  /** the asset as the server built it (AssetSchema without id, already parsed by the caller) */
  asset: Omit<Asset, 'id'>;
  sequenceId?: string;
  place?: { start: RT; trackId?: string; duration?: RT };
  replaceAssetId?: string;
  replaceClipId?: string;
  /** the op name, for "not registered" errors */
  by: string;
}
export interface MediaApplyOutput {
  assetId: string; deduplicated: boolean;
  trackId?: string; clipId?: string; linkedClipId?: string;
  replacedClipIds?: string[]; unlinkedClipIds?: string[]; skippedClipIds?: string[];
}

/** Run a public op as a step of the caller (parsed by its own schema, so its refusals are its own). */
export function stepOp(d: ProjectDocument, op: string, args: Record<string, unknown>, ctx: OpContext, by: string): OpResult {
  const def = getOp(op);
  if (!def) throw new OpError('unknown_op', `${by}: the operation ${op} is not registered`, { op });
  const parsed = def.args.safeParse(args);
  if (!parsed.success) throw new OpError('invalid_args', `${by}: invalid arguments for ${op}`, { op, issues: parsed.error.issues });
  return def.apply(d, parsed.data, ctx);
}
/** Whole frames at `rate` that cover `t` (rounded up). */
const framesUp = (t: RT, rate: { num: number; den: number }) => { const n = T.frameCount(t, rate); return T.lt(T.frameTime(n, rate), t) ? n + 1 : n; };
/** Can a file with this picture / sound serve a clip on this track? */
const serves = (asset: Pick<Asset, 'kind' | 'video' | 'image' | 'audio'>, track: Pick<Track, 'kind'>) =>
  track.kind === 'video' ? !!asset.video || (asset.kind === 'image' && !!asset.image) : track.kind === 'audio' ? !!asset.audio : false;

/**
 * Which clips showing `assetId` a new file of this shape would take (`served`) and which it cannot (`skipped`: a picture on a sound
 * clip's track, sound on a picture track). applyMediaResult replaces exactly `served` and refuses (replaceUnused) when it is empty; the
 * interface asks this same function to decide whether to offer «replace», so there is one rule.
 */
export function replaceableClips(d: Pick<ProjectDocument, 'sequences'>, asset: Pick<Asset, 'kind' | 'video' | 'image' | 'audio'>, assetId: string): { served: { track: Track; clip: Clip }[]; skipped: string[] } {
  const all = clipsShowing(d as ProjectDocument, assetId);
  return { served: all.filter((x) => serves(asset, x.track)), skipped: all.filter((x) => !serves(asset, x.track)).map((x) => x.clip.id) };
}

/** The media clips (with their track) of every sequence that show `assetId`. */
function clipsShowing(d: ProjectDocument, assetId: string): { track: Track; clip: Clip }[] {
  return Object.values(d.sequences).flatMap((sq) => sq.tracks.flatMap((track) => track.clips.filter((c) => c.type === 'media' && c.assetId === assetId).map((clip) => ({ track, clip }))));
}

/**
 * Import `req.asset` and do what the request says, inside the caller's transaction. Lookups that can refuse run before the import, so a
 * refused request changes nothing. Exactly one of place / replaceAssetId / replaceClipId, or none — the caller checks that first.
 */
export function applyMediaResult(d: ProjectDocument, req: MediaApplyRequest, ctx: OpContext, refuse: MediaApplyRefusals): { affectedIds: string[]; parts: string[]; output: MediaApplyOutput } {
  const { asset, by } = req;
  const sequenceId = req.sequenceId ?? d.mainSequenceId;
  if (!Object.hasOwn(d.sequences, sequenceId)) throw new OpError('not_found', `sequence ${sequenceId} not found`, { sequenceId });

  // the clips to replace, decided before the import (a replace of an unknown id changes nothing)
  let oldAssetId: string | undefined;
  let served: { track: Track; clip: Clip }[] = [];
  let skipped: string[] = [];
  if (req.replaceAssetId !== undefined) {
    oldAssetId = req.replaceAssetId;
    ({ served, skipped } = replaceableClips(d, asset, oldAssetId));
    if (served.length === 0) throw refuse.replaceUnused(oldAssetId);
  } else if (req.replaceClipId !== undefined) {
    const f = findClip(d, req.replaceClipId);
    if (!f) throw new OpError('not_found', `clip ${req.replaceClipId} not found`, { clipId: req.replaceClipId });
    if (f.clip.type !== 'media') throw new OpError('incompatible', 'only clips that play a file can take another file', { clipId: f.clip.id });
    if (!serves(asset, f.track)) throw refuse.thenKind(asset.kind, f.track.kind === 'audio' ? 'replace a sound clip' : 'replace a picture clip', { clipId: f.clip.id, trackKind: f.track.kind });
    oldAssetId = f.clip.assetId;
    served = [{ track: f.track, clip: f.clip }];
  }

  const affected = new Set<string>();
  const imp = stepOp(d, 'import_asset', { asset }, ctx, by);
  for (const id of imp.affectedIds) affected.add(id);
  const assetId = imp.output!.assetId as string;
  const out: MediaApplyOutput = { assetId, deduplicated: imp.output!.deduplicated === true };
  const parts: string[] = [imp.summary];

  if (req.place) {
    const picture = asset.kind === 'video' || asset.kind === 'image';
    let trackId = req.place.trackId;
    if (trackId === undefined) {
      const t = stepOp(d, 'add_track', { sequenceId, kind: picture ? 'video' : 'audio' }, ctx, by);
      for (const id of t.affectedIds) affected.add(id);
      trackId = t.output!.trackId as string;
    }
    const withSound = asset.kind === 'video' && !!asset.audio;
    const c = stepOp(d, 'add_clip', { sequenceId, assetId, trackId, start: req.place.start, ...(req.place.duration ? { duration: req.place.duration } : {}), withLinkedAudio: withSound }, ctx, by);
    for (const id of c.affectedIds) affected.add(id);
    out.trackId = c.output!.trackId as string;
    out.clipId = c.output!.clipId as string;
    if (typeof c.output!.audioClipId === 'string') out.linkedClipId = c.output!.audioClipId;
    parts.push(c.summary);
  } else if (oldAssetId !== undefined) {
    const done = new Set<string>(), replaced: string[] = [], unlinked: string[] = [];
    if (oldAssetId !== assetId) for (const { clip } of served) {
      if (done.has(clip.id)) continue;
      const partners = partnersOf(d, clip);
      const follow = partners.length > 0 && partners.every((p) => serves(asset, p.track) && p.clip.assetId === (clip.type === 'media' ? clip.assetId : undefined));
      let r: OpResult;
      try { r = stepOp(d, 'replace_clip_media', { clipId: clip.id, assetId, linked: follow ? 'follow' : 'detach' }, ctx, by); } catch (e) {
        if (e instanceof OpError && e.code === 'out_of_bounds') {
          const at = typeof e.details.clipId === 'string' ? e.details.clipId : clip.id;
          const c = findClip(d, at)?.clip ?? clip;
          const span = T.isRationalTime(e.details.needed) ? e.details.needed : c.duration;
          const spare = typeof e.details.nextClipId === 'string' ? (findClip(d, e.details.nextClipId)?.clip as { transition?: { frames: number } } | undefined)?.transition?.frames ?? 0 : 0;
          const frames = framesUp(span, d.settings.frameRate) + spare;
          throw refuse.tooShort(at, frames, { clipId: at, replaceAssetId: oldAssetId, frames, cause: e.message });
        }
        throw e;
      }
      for (const id of r.affectedIds) affected.add(id);
      done.add(clip.id); replaced.push(clip.id);
      if (follow) for (const p of partners) { done.add(p.clip.id); replaced.push(p.clip.id); }
      else for (const p of partners) if (!done.has(p.clip.id) && !unlinked.includes(p.clip.id)) unlinked.push(p.clip.id);
    }
    // a partner that was itself replaced later (it shows the old file on a track the new file serves) is not "left on the old file"
    out.replacedClipIds = replaced;
    const left = unlinked.filter((id) => !done.has(id));
    if (left.length) out.unlinkedClipIds = left;
    if (skipped.length) out.skippedClipIds = skipped.filter((id) => !done.has(id));
    parts.push(replaced.length ? `replaced the file in ${replaced.length} clip(s)` : 'the new file is the same as the old one; nothing replaced');
  }
  return { affectedIds: [...affected], parts, output: out };
}
