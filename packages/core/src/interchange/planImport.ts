/**
 * Neutral form → the internal op's arguments (wave 8 interchange). BUILDER W1 owns this file. Pure; the op re-runs every guard (C10).
 *
 * What it plans (plan §3.5 as corrected by verify C2, C3, C10):
 * - Picture tracks first (bottom-most first), then sound tracks, in the timeline's order; a disabled track → `off`; empty names → V1… / A1….
 * - A disabled clip is skipped (ix_clip_disabled). A clip whose media is unbound (or bound to a file that is not in the project) is not
 *   placed: with markMissing it leaves a red marker «חסר: name» / «Missing: name» at its start (ix_media_missing).
 * - A bound file that is not video / audio / image, or that has no picture for a picture track / no sound for a sound track → not
 *   planned (ix_clip_skipped, reason asset_kind). A source span outside the file (sourceIn < 0, or sourceIn + duration × speed past its
 *   end; a freeze holds one picture inside it; stills have no end) → not planned (ix_source_outside).
 * - C3: a picture transition is placed AT the cut with frames = in_offset + out_offset (≤ 150; ix_transition_shifted when in_offset > 0,
 *   capped with ix_transition_dropped detail), its type our own when the file carries one of ours, else a dissolve (ix_transition_type).
 * - C2: a transition on a sound track becomes crossfadeIn (set_audio_crossfade semantics), shifted the same way.
 * - Bindings by name → ix_name_match; a file length off by more than a frame → ix_duration_differs.
 */
import * as T from '@pulseframe/time';
import type { ProjectDocument } from '../schema.ts';
import { TRANSITION_IDS, type TransitionType } from '../effects.ts';
import { toSourceSpan } from '../speed.ts';
import {
  ApplyTimelineImportArgsSchema, cleanIxName, IX_LIMITS, IX_MISSING_PREFIX,
  type ApplyTimelineImportArgs, type IxBinding, type IxNote, type IxPlannedClip, type IxTimeline,
} from './contract.ts';
import { IxNoteBag } from './decimal.ts';

export interface PlanImportOptions { name: string; fileName: string; markMissing: boolean; /** the language of the «חסר: name» marker labels (IX_MISSING_PREFIX) */ lang: 'he' | 'en' }

export function planImport(doc: ProjectDocument, timeline: IxTimeline, bindings: readonly IxBinding[], opts: PlanImportOptions): { args: ApplyTimelineImportArgs; notes: IxNote[]; placed: number; missing: number } {
  const bag = new IxNoteBag();
  const rate = doc.settings.frameRate;
  const bound = new Map<string, string | null>();
  for (const b of bindings) {
    bound.set(b.ref, b.assetId);
    if (b.assetId && b.how === 'name') bag.add('ix_name_match', null);
    if (b.assetId && b.durationOffFrames !== undefined) bag.add('ix_duration_differs', null, { frames: b.durationOffFrames }, ['frames']);
  }
  const mediaName = new Map(timeline.media.map((m) => [m.ref, m.name]));
  const ordered = [...timeline.tracks.filter((t) => t.kind === 'video'), ...timeline.tracks.filter((t) => t.kind === 'audio')];
  const counts = { video: 0, audio: 0 };
  const missingMarkers: ApplyTimelineImportArgs['markers'] = [];
  let placed = 0, missing = 0;
  const tracks: ApplyTimelineImportArgs['tracks'] = ordered.map((tr, ti) => {
    counts[tr.kind]++;
    const clips: IxPlannedClip[] = [];
    tr.items.forEach((c, ci) => {
      if (!c.enabled) { bag.add('ix_clip_disabled', c.at, { name: c.name }); return; }
      const assetId = c.media ? bound.get(c.media) ?? null : null;
      const asset = assetId && Object.hasOwn(doc.assets, assetId) ? doc.assets[assetId]! : null;
      if (!asset) {
        missing++;
        bag.add('ix_media_missing', c.at, { name: (c.media ? mediaName.get(c.media) : undefined) ?? c.name });
        if (opts.markMissing) missingMarkers.push({ time: c.at, label: cleanIxName(`${IX_MISSING_PREFIX[opts.lang]}${(c.media ? mediaName.get(c.media) : undefined) || c.name || '?'}`, 200), color: 'red' });
        return;
      }
      const fits = asset.kind === 'image' ? tr.kind === 'video' && !!asset.image : asset.kind === 'video' || asset.kind === 'audio' ? (tr.kind === 'video' ? !!asset.video : !!asset.audio) : false;
      if (!fits) { bag.add('ix_clip_skipped', c.at, { reason: 'asset_kind', name: c.name }); return; }
      if (asset.kind !== 'image') {
        const probe = { type: 'media', speed: c.speed, freeze: c.freeze } as unknown as Parameters<typeof toSourceSpan>[0];
        const end = c.freeze ? c.sourceIn : T.add(c.sourceIn, toSourceSpan(probe, c.duration));
        const inside = !T.isNegative(c.sourceIn) && (c.freeze ? T.lt(c.sourceIn, asset.duration) : T.lte(end, asset.duration));
        if (!inside) { bag.add('ix_source_outside', c.at, { name: c.name }); return; }
      }
      const p: IxPlannedClip = {
        key: `t${ti}c${ci}`, assetId: asset.id, start: c.at, duration: c.duration, sourceIn: c.sourceIn,
        ...(c.speed ? { speed: c.speed } : {}), ...(c.reverse ? { reverse: true as const } : {}), ...(c.freeze ? { freeze: true as const } : {}),
        gain: c.gain ?? 1, ...(c.linkKey ? { linkKey: c.linkKey } : {}),
      };
      const tin = c.transitionIn;
      if (tin) {
        const inF = T.nearestFrameIndex(tin.inOffset, rate), outF = T.nearestFrameIndex(tin.outOffset, rate);
        let frames = Math.max(0, inF) + Math.max(0, outF);
        if (inF > 0 && frames > 0) bag.add('ix_transition_shifted', c.at, { frames, inOffsetFrames: inF }, ['frames']);
        if (frames > IX_LIMITS.maxTransitionFrames) { bag.add('ix_transition_dropped', c.at, { why: 'longer than 150 frames: capped', frames }); frames = IX_LIMITS.maxTransitionFrames; }
        if (frames > 0) {
          if (tr.kind === 'video') {
            const ours = tin.type === 'other' && tin.name && (TRANSITION_IDS as readonly string[]).includes(tin.name) ? (tin.name as TransitionType) : null;
            if (tin.type === 'other' && !ours) bag.add('ix_transition_type', c.at, { type: tin.name ?? 'other' });
            p.transitionIn = { type: ours ?? 'dissolve', frames };
          } else p.crossfadeIn = T.frameTime(frames, rate);
        }
      }
      clips.push(p);
      placed++;
    });
    const name = cleanIxName(tr.name, IX_LIMITS.maxTrackName) || `${tr.kind === 'video' ? 'V' : 'A'}${counts[tr.kind]}`;
    return { kind: tr.kind, name, ...(tr.enabled ? {} : { off: true as const }), clips };
  });
  const room = IX_LIMITS.maxMarkers - timeline.markers.length;
  if (missingMarkers.length > room) bag.add('ix_media_missing', null, { markersLeftOut: missingMarkers.length - room });
  const markers = [...timeline.markers.map((m) => ({ time: m.at, label: m.label, color: m.color })), ...missingMarkers.slice(0, Math.max(0, room))];
  const fileName = cleanIxName(opts.fileName, IX_LIMITS.maxFileName);
  const steps = [
    `read ${fileName || 'a timeline file'}: ${timeline.tracks.length} tracks, ${timeline.tracks.reduce((n, t) => n + t.items.length, 0)} clips, ${timeline.markers.length} markers`.slice(0, 400),
    `planned ${placed} clips on ${tracks.length} tracks; ${missing} with a missing file${opts.markMissing ? ' (red markers)' : ''}`.slice(0, 400),
  ];
  const args = ApplyTimelineImportArgsSchema.parse({
    name: cleanIxName(opts.name, IX_LIMITS.maxSequenceName) || cleanIxName(timeline.name, IX_LIMITS.maxSequenceName) || 'Imported timeline',
    fileName, tracks, markers, steps,
  });
  return { args, notes: bag.list(), placed, missing };
}
