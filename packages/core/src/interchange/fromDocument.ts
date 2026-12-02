/**
 * Document → neutral form (wave 8 interchange). BUILDER W1 owns this file. Pure.
 *
 * What it does (plan §3.4 as corrected by verify C2, C9, C11):
 * - Reads core `projectOutput(doc, {sequenceId, variantId})` directly (C9; the route calls outputDoc first for its 404). A linked format
 *   or audience/language version is a variant: the projected result is what is written (ix_variant).
 * - Only video and audio tracks survive, picture tracks bottom-most first, then sound tracks, each in document order; text, caption
 *   and adjustment tracks are dropped (ix_track_dropped, the order of the picture tracks kept) with a note per kind of clip lost
 *   (ix_title_dropped, ix_drawn_dropped, ix_caption_track, ix_adjustment_dropped). Hidden picture / muted sound track → enabled false.
 * - C2: an audio crossfade (prev ends at clip.start + prev.fadeOut, prev.fadeOut = clip.fadeIn) is written as prev at its base length
 *   and a transition into the clip (in 0, out d): ix_crossfade. Other fades, volume keys, sound effects, track gain/pan/duck →
 *   ix_audio_dropped.
 * - Picture transitions: dissolve kept (in 0, out frames: ours plays over the incoming clip's first frames); every other type is
 *   written as a dissolve of the same length (ix_transition_approx), its own name kept on the neutral form.
 * - C11 rows: keepPitch, ramp (speedEnd / rampWindow / speedCurve: written at its start speed), multicam (flattened), follow /
 *   stabilise / impact / depth / mask / privacy regions / blend / subject shape («מאחורי הדמות»), effects, keyframes, transform: one note per code with count and first
 *   time. Reverse → ix_reverse_convention; gain ≠ 1 → kept in metadata only (ix_gain_metadata); generated, conformed and offset-origin
 *   files → ix_generated_media / ix_conformed / ix_source_from_zero; media written by name → ix_media_offline (both formats).
 * - Links: one neutral key per link group (`L1`, `L2`, … in document order).
 */
import * as T from '@pulseframe/time';
import { DEFAULT_TRANSFORM, type Asset, type MediaClip, type ProjectDocument, type Track } from '../schema.ts';
import { projectOutput } from '../sequences.ts';
import { cleanIxName, IX_LIMITS, type IxClip, type IxMediaRef, type IxNote, type IxTimeline, type IxTrack } from './contract.ts';
import { IxNoteBag } from './decimal.ts';

export interface ToInterchangeOptions { sequenceId?: string; variantId?: string }

const clipEnd = (c: { start: T.RationalTime; duration: T.RationalTime }) => T.add(c.start, c.duration);
const isDefaultTransform = (t: MediaClip['transform']) => (Object.keys(DEFAULT_TRANSFORM) as (keyof typeof DEFAULT_TRANSFORM)[]).every((k) => t[k] === DEFAULT_TRANSFORM[k]);

export function toInterchange(doc: ProjectDocument, opts: ToInterchangeOptions = {}): { timeline: IxTimeline; notes: IxNote[] } {
  const p = projectOutput(doc, { ...(opts.sequenceId !== undefined ? { sequenceId: opts.sequenceId } : {}), ...(opts.variantId !== undefined ? { variantId: opts.variantId } : {}) });
  const seq = p.sequences[p.mainSequenceId]!;
  const rate = p.settings.frameRate;
  const bag = new IxNoteBag();
  if (opts.variantId !== undefined) {
    const v = doc.variants[opts.variantId];
    bag.add('ix_variant', null, { name: cleanIxName(v?.name ?? opts.variantId, 120), width: p.settings.width, height: p.settings.height });
  }
  const media: IxMediaRef[] = [];
  const refOf = new Map<string, string>();
  const mediaRef = (asset: Asset, at: T.RationalTime): string => {
    const had = refOf.get(asset.id);
    if (had) return had;
    const ref = `m${media.length}`;
    refOf.set(asset.id, ref);
    const still = asset.kind === 'image';
    media.push({
      ref, name: cleanIxName(asset.name, IX_LIMITS.maxName) || asset.id, url: encodeURIComponent(cleanIxName(asset.name, IX_LIMITS.maxName) || asset.id),
      ...(still ? {} : { availableStart: T.ZERO, availableDuration: T.normalize(asset.duration) }),
      ...(asset.video ? { rate: asset.video.frameRate } : {}),
      hash: asset.contentHash,
    });
    const prov = asset.provenance;
    if (prov.origin === 'generated' || prov.origin === 'derived' || prov.procedural) bag.add('ix_generated_media', at, { name: cleanIxName(asset.name, 120) });
    if (asset.conform) bag.add('ix_conformed', at, { name: cleanIxName(asset.name, 120) });
    if (asset.timeOrigin && !T.isZero(asset.timeOrigin)) bag.add('ix_source_from_zero', at, { name: cleanIxName(asset.name, 120) });
    return ref;
  };
  const links = new Map<string, string>();
  const linkKey = (id: string) => { let k = links.get(id); if (!k) { k = `L${links.size + 1}`; links.set(id, k); } return k; };

  const toClip = (track: Track, c: MediaClip, duration: T.RationalTime, transitionIn: IxClip['transitionIn']): IxClip | null => {
    const asset = Object.hasOwn(p.assets, c.assetId) ? p.assets[c.assetId]! : undefined;
    if (!asset) return null;
    const at = c.start;
    if (c.speedEnd || c.rampWindow || c.speedCurve) bag.add('ix_ramp_dropped', at);
    if (c.keepPitch) bag.add('ix_keep_pitch_dropped', at);
    if (c.multicam) bag.add('ix_multicam_flattened', at);
    if (c.effects?.length) bag.add('ix_effects_dropped', at);
    if (c.keyframes && Object.values(c.keyframes).some((k) => k && k.length)) bag.add('ix_keyframes_dropped', at);
    if (!isDefaultTransform(c.transform)) bag.add('ix_transform_dropped', at);
    const extra = (['follow', 'stabilise', 'impact', 'depth', 'mask', 'redact', 'blend', 'subject', 'clockOffset'] as const).filter((k) => c[k] !== undefined);
    if (extra.length) bag.add('ix_clip_extra_dropped', at, { what: extra.join(', ') });
    if (c.volume || c.audioFx?.length) bag.add('ix_audio_dropped', at);
    if (c.reverse) bag.add('ix_reverse_convention', at);
    if (c.gain !== 1) bag.add('ix_gain_metadata', at);
    const speed = c.speed && c.speed.num !== c.speed.den && !c.freeze ? { num: c.speed.num, den: c.speed.den } : undefined;
    void track;
    return {
      kind: 'clip', name: cleanIxName(asset.name, IX_LIMITS.maxName), media: mediaRef(asset, at), at: T.normalize(at), duration: T.normalize(duration), sourceIn: T.normalize(c.sourceIn),
      ...(speed ? { speed } : {}), ...(c.reverse ? { reverse: true as const } : {}), ...(c.freeze ? { freeze: true as const } : {}),
      enabled: true, ...(c.gain !== 1 ? { gain: c.gain } : {}), ...(transitionIn ? { transitionIn } : {}),
      ...(c.linkGroupId ? { linkKey: linkKey(c.linkGroupId) } : {}),
    };
  };

  const video: IxTrack[] = [], audio: IxTrack[] = [];
  for (const track of seq.tracks) {
    if (track.kind !== 'video' && track.kind !== 'audio') {
      if (!track.clips.length) continue;
      bag.add('ix_track_dropped', track.clips[0]!.start, { kind: track.kind });
      for (const c of track.clips) {
        if (c.type === 'text') bag.add('ix_title_dropped', c.start);
        else if (c.type === 'drawn') bag.add('ix_drawn_dropped', c.start);
        else if (c.type === 'adjustment') bag.add('ix_adjustment_dropped', c.start);
      }
      if (track.kind === 'caption') bag.add('ix_caption_track', track.clips[0]!.start);
      continue;
    }
    if (track.kind === 'audio' && track.audio && (track.audio.gain !== 1 || track.audio.pan !== 0 || track.audio.duck)) bag.add('ix_audio_dropped', null, { what: 'track' });
    const clips = track.clips.filter((c): c is MediaClip => c.type === 'media');
    const items: IxClip[] = [];
    for (const c of clips) {
      let duration = c.duration;
      let transitionIn: IxClip['transitionIn'];
      if (track.kind === 'video' && c.transition) {
        const t = c.transition;
        const frames = T.frameTime(t.frames, rate);
        transitionIn = t.type === 'dissolve' && !t.velocity && !t.sync
          ? { type: 'dissolve', inOffset: T.ZERO, outOffset: frames }
          : { type: 'other', name: t.type, inOffset: T.ZERO, outOffset: frames };
        if (transitionIn.type === 'other') bag.add('ix_transition_approx', c.start, { type: t.type });
      }
      if (track.kind === 'audio') {
        // C2: the crossfade INTO c, and the crossfade tail OUT of c
        const fin = c.fadeIn;
        const prev = fin ? clips.find((o) => o !== c && o.fadeOut && T.eq(o.fadeOut, fin) && T.eq(T.sub(clipEnd(o), o.fadeOut), c.start) && T.lte(o.start, c.start)) : undefined;
        if (prev && fin) { transitionIn = { type: 'dissolve', inOffset: T.ZERO, outOffset: T.normalize(fin) }; bag.add('ix_crossfade', c.start); }
        else if (fin) bag.add('ix_audio_dropped', c.start, { what: 'fade' });
        const fout = c.fadeOut;
        const next = fout ? clips.find((o) => o !== c && o.fadeIn && T.eq(o.fadeIn, fout) && T.eq(T.sub(clipEnd(c), fout), o.start) && T.lte(c.start, o.start)) : undefined;
        if (next && fout) duration = T.sub(c.duration, fout);
        else if (fout) bag.add('ix_audio_dropped', clipEnd(c), { what: 'fade' });
      }
      const ix = toClip(track, c, duration, transitionIn);
      if (ix) items.push(ix);
    }
    const t: IxTrack = { kind: track.kind, name: cleanIxName(track.name, IX_LIMITS.maxTrackName), enabled: track.kind === 'video' ? !track.hidden : !track.muted, items };
    if (track.kind === 'video') video.push(t);
    else audio.push(...soundLanes(t, bag));
  }
  const markers = Object.values(p.markers ?? {}).filter((m) => m.sequenceId === seq.id).sort((a, b) => T.cmp(a.time, b.time) || (a.id < b.id ? -1 : 1))
    .map((m) => ({ at: T.normalize(m.time), label: cleanIxName(m.label, 200), color: m.color }));
  if (media.length) bag.add('ix_media_offline', null, { files: media.length });
  const name = cleanIxName(seq.id === doc.mainSequenceId ? doc.name : seq.name, IX_LIMITS.maxTimelineName) || 'PULSEFRAME';
  const timeline: IxTimeline = { name, rate, gridRate: rate, tracks: [...video, ...audio], markers, media };
  return { timeline, notes: bag.list() };
}

/**
 * Our sound tracks may hold overlapping clips; an OTIO track and an FCP7 XML track cannot. Each item goes on the first lane whose last
 * item ends at or before its start (record order); lanes after the first are extra sound tracks named «name (2)», … Nothing moves in
 * time; one ix_sound_lanes note (info) per moved clip, at the first. Crossfade pairs were already trimmed to their base length (C2).
 */
function soundLanes(t: IxTrack, bag: IxNoteBag): IxTrack[] {
  const lanes: IxClip[][] = [];
  const ends: T.RationalTime[] = [];
  for (const c of [...t.items].sort((a, b) => T.cmp(a.at, b.at))) {
    let j = ends.findIndex((e) => T.lte(e, c.at));
    if (j < 0) { j = lanes.length; lanes.push([]); ends.push(T.ZERO); }
    if (j > 0) bag.add('ix_sound_lanes', c.at);
    lanes[j]!.push(c);
    ends[j] = T.add(c.at, c.duration);
  }
  if (lanes.length <= 1) return [t];
  return lanes.map((items, j) => ({ ...t, name: j === 0 ? t.name : cleanIxName(`${t.name} (${j + 1})`, IX_LIMITS.maxTrackName), items }));
}
