/**
 * «ייבוא ציר זמן» — the internal op apply_timeline_import (wave 8 interchange; verify C7, C10). The REGISTRATION (name, version,
 * internal, args, description) is lead-built and frozen; the body is BUILDER W1's (built).
 *
 * What the body does (contract header; verify C10). Links are made BEFORE crossfades (a crossfade lengthens the earlier sound clip,
 * after which link_clips would see different lengths); transitions, links and crossfades reuse checkTransition and the bodies of
 * link_clips and set_audio_crossfade (getOp), so their rules are exactly the public ops' rules. A marker that is not on a whole frame
 * is listed in output.skipped under the key `m<index>` (reason not_aligned).
 *  - one new sequence (no format: the project frame) through add_sequence's own body semantics with 'empty' tracks (MAX_SEQUENCES
 *    applies: its refusal passes through); then its tracks in args order (picture tracks first), `off` → hidden / muted;
 *  - each clip, one by one, through the EXPORTED guards: asset exists and is video/audio/image (asset_missing / asset_kind), source
 *    bounds with speed (source span = duration × speed; source_outside), assertAligned (not_aligned), assertFree (overlap), the add_clip
 *    freeze rules (freeze_rule); a clip that fails is SKIPPED into output.skipped with its reason and the guard's message — never a
 *    refusal of the whole import. Write nothing for a clip before its checks pass (no partial clip to roll back);
 *  - then, on placed clips: transitionIn via checkTransition (ops.ts, exported for this) → else output.partial transition_handle;
 *    crossfadeIn with set_audio_crossfade's semantics (earlier clip lengthened, equal fades; handle checked) → else crossfade_handle;
 *    links per linkKey with link_clips' rules (same start, duration, speed, direction; no freeze; 2..8 clips; different tracks) → else
 *    link_rule;
 *  - markers (each frame-aligned, else skipped: validate.ts refuses an unaligned marker and would refuse the whole commit);
 *  - refuses `empty` only when no clip was placed and no marker was written.
 * Undo: the generic entity restore (store undo is a full diff); affectedIds list the sequence, its tracks, clips and markers.
 */
import * as T from '@pulseframe/time';
import { assertAligned, assertFree, checkTransition, defineOp, getOp, newTrack, OpError, sortClips, type OpContext } from '../ops.ts';
import type { MediaClip, ProjectDocument, Sequence, Track } from '../schema.ts';
import { DEFAULT_TRANSFORM } from '../schema.ts';
import { toSourceSpan } from '../speed.ts';
import type { Transition } from '../effects.ts';
import { trackOrderEntityId } from '../entities.ts';
import {
  ApplyTimelineImportArgsSchema, TIMELINE_IMPORT_OP, timelineImportRefusal,
  type ApplyTimelineImportArgs, type ApplyTimelineImportOutput, type IxPlannedClip, type IxSkipReason,
} from './contract.ts';

/** True once W1 has built the body (the fuzz test, the routes and the proof read it). */
export const TIMELINE_IMPORT_OP_BUILT: boolean = true;

class Skip extends Error { constructor(public reason: IxSkipReason, message: string) { super(message); } }
const opMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** The checks one planned clip must pass before anything of it is written (C10). Returns the clip to write. */
function checkClip(d: ProjectDocument, track: Track, p: IxPlannedClip, ctx: OpContext): MediaClip {
  if (!Object.hasOwn(d.assets, p.assetId)) throw new Skip('asset_missing', `file ${p.assetId} is not in the project`);
  const asset = d.assets[p.assetId]!;
  if (asset.kind === 'lut' || (asset.kind === 'image' && (track.kind !== 'video' || !asset.image))) throw new Skip('asset_kind', `file ${asset.id} (${asset.kind}) cannot be placed on a ${track.kind} track`);
  if (track.kind === 'video' && asset.kind !== 'image' && !asset.video) throw new Skip('asset_kind', `file ${asset.id} has no picture for a picture track`);
  if (track.kind === 'audio' && !asset.audio) throw new Skip('asset_kind', `file ${asset.id} has no sound for a sound track`);
  if (p.reverse && asset.kind === 'image') throw new Skip('asset_kind', 'a still picture cannot play backwards');
  try { assertAligned(d, p.start, 'start'); assertAligned(d, p.duration, 'duration'); } catch (e) { throw new Skip('not_aligned', opMessage(e)); }
  if (T.isNegative(p.start)) throw new Skip('not_aligned', 'start must be >= 0');
  if (!T.lt(T.ZERO, p.duration)) throw new Skip('not_aligned', 'duration must be positive');
  if (p.freeze && (track.kind !== 'video' || !asset.video)) throw new Skip('freeze_rule', 'a held frame needs a video file on a picture track');
  if (p.freeze && p.reverse) throw new Skip('freeze_rule', 'a held frame cannot play backwards');
  const clip: MediaClip = {
    id: '', type: 'media', assetId: asset.id, start: p.start, duration: p.duration, sourceIn: p.sourceIn, gain: p.gain, linkGroupId: null,
    transform: { ...DEFAULT_TRANSFORM },
    ...(p.speed && p.speed.num !== p.speed.den ? { speed: { ...p.speed } } : {}), ...(p.reverse ? { reverse: true as const } : {}), ...(p.freeze ? { freeze: true as const } : {}),
  };
  if (T.isNegative(p.sourceIn)) throw new Skip('source_outside', 'sourceIn is before the start of the file');
  if (asset.kind !== 'image') {
    if (p.freeze ? !T.lt(p.sourceIn, asset.duration) : T.lt(asset.duration, T.add(p.sourceIn, toSourceSpan(clip, p.duration))))
      throw new Skip('source_outside', 'the clip would read past the end of the file');
  }
  try { assertFree(track, p.start, T.add(p.start, p.duration)); } catch (e) { throw new Skip('overlap', opMessage(e)); }
  clip.id = ctx.newId('clp');
  return clip;
}

function applyImport(d: ProjectDocument, a: ApplyTimelineImportArgs, ctx: OpContext) {
  const added = getOp('add_sequence')!.apply(d, { name: a.name, tracks: 'empty' }, ctx); // MAX_SEQUENCES refusal passes through
  const sequenceId = String(added.output!.sequenceId);
  const seq: Sequence = d.sequences[sequenceId]!;
  const out: ApplyTimelineImportOutput = { sequenceId, trackIds: [], clipIds: {}, skipped: [], partial: [], markerIds: [] };
  const placed = new Map<string, { clip: MediaClip; track: Track; plan: IxPlannedClip }>();
  for (const tp of a.tracks) {
    const track = newTrack(seq, tp.kind, ctx, tp.name);
    if (tp.off) { if (tp.kind === 'video') track.hidden = true; else track.muted = true; }
    out.trackIds.push(track.id);
    for (const p of tp.clips) {
      try {
        const clip = checkClip(d, track, p, ctx);
        track.clips.push(clip);
        sortClips(track);
        placed.set(p.key, { clip, track, plan: p });
        out.clipIds[p.key] = clip.id;
      } catch (e) {
        if (!(e instanceof Skip)) throw e;
        out.skipped.push({ key: p.key, reason: e.reason, message: e.message });
      }
    }
  }
  const partial = (key: string, reason: IxSkipReason, e: unknown) => out.partial.push({ key, reason, message: opMessage(e) });
  // picture transitions (checkTransition: the handle rule and the rest)
  for (const [key, { clip, track, plan }] of placed) {
    if (!plan.transitionIn) continue;
    const tr: Transition = { type: plan.transitionIn.type, frames: plan.transitionIn.frames };
    try {
      if (track.kind !== 'video') throw new OpError('incompatible', 'transitions apply to picture clips on video tracks');
      checkTransition(d, track, clip, tr);
      clip.transition = tr;
    } catch (e) { if (!(e instanceof OpError)) throw e; partial(key, 'transition_handle', e); }
  }
  // links (before crossfades, which lengthen the earlier sound clip)
  const groups = new Map<string, string[]>();
  for (const [key, { plan }] of placed) if (plan.linkKey) { const g = groups.get(plan.linkKey); if (g) g.push(key); else groups.set(plan.linkKey, [key]); }
  const planned = new Map<string, number>();
  for (const tp of a.tracks) for (const p of tp.clips) if (p.linkKey) planned.set(p.linkKey, (planned.get(p.linkKey) ?? 0) + 1);
  const linkOp = getOp('link_clips')!;
  for (const [lk, keys] of groups) {
    if (keys.length < 2) { if ((planned.get(lk) ?? 0) > 1) partial(keys[0]!, 'link_rule', new Error('the clips it was linked to in the file were not placed')); continue; }
    if (keys.length > 8) { for (const k of keys) partial(k, 'link_rule', new Error('at most 8 clips can be linked')); continue; }
    try { linkOp.apply(d, { clipIds: keys.map((k) => placed.get(k)!.clip.id) }, ctx); }
    catch (e) { if (!(e instanceof OpError)) throw e; for (const k of keys) partial(k, 'link_rule', e); }
  }
  // audio crossfades, earliest first (set_audio_crossfade's own rules: the earlier clip is lengthened, equal fades, handle checked)
  const xfOp = getOp('set_audio_crossfade')!;
  const fades = [...placed.entries()].filter(([, v]) => v.plan.crossfadeIn).sort(([, x], [, y]) => T.cmp(x.clip.start, y.clip.start));
  for (const [key, { clip, track, plan }] of fades) {
    try {
      if (track.kind !== 'audio') throw new OpError('incompatible', 'crossfades apply to clips on audio tracks');
      xfOp.apply(d, { clipId: clip.id, duration: plan.crossfadeIn! }, ctx);
    } catch (e) { if (!(e instanceof OpError)) throw e; partial(key, 'crossfade_handle', e); }
  }
  a.markers.forEach((m, i) => {
    if (T.isNegative(m.time) || !T.isFrameAligned(m.time, d.settings.frameRate)) { out.skipped.push({ key: `m${i}`, reason: 'not_aligned', message: 'a marker must sit on a non-negative whole frame' }); return; }
    const id = ctx.newId('mrk');
    d.markers[id] = { id, sequenceId, time: m.time, label: m.label, color: m.color };
    out.markerIds.push(id);
  });
  if (!placed.size && !out.markerIds.length) throw timelineImportRefusal('empty', { skipped: out.skipped.length });
  const clipIds = Object.values(out.clipIds);
  return {
    affectedIds: [sequenceId, trackOrderEntityId(sequenceId), ...out.trackIds, ...clipIds, ...out.markerIds],
    summary: `Imported a timeline as sequence "${a.name}": ${clipIds.length} clips placed, ${out.skipped.filter((s) => !s.key.startsWith('m')).length} skipped, ${out.markerIds.length} markers`,
    output: out as unknown as Record<string, unknown>,
  };
}

defineOp({
  name: TIMELINE_IMPORT_OP,
  version: 1,
  internal: true,
  description: 'Add a timeline read from another editor\'s file as one new sequence, in one step: its picture and sound tracks with the clips the server planned (bound to files of the project, snapped to the project frames), its dissolves, crossfades, links and markers, and a red marker for each clip whose file is missing. A clip that cannot be placed is skipped and listed, never the whole import.',
  args: ApplyTimelineImportArgsSchema,
  apply(d, a, ctx) {
    return applyImport(d, a, ctx);
  },
});
