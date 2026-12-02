/**
 * The format planner of «עקבו אחרי הדמות» (wave 8 subject; subjectContract.ts). W2 owns this file after the pre-pass. Pure.
 *
 * What it does (subject-verify C5, C7, C8, C12; plan §3.3 and §4; lead decisions 2026-12-02 and the confirmation line):
 * - planFormatReframe reads `projectOutput(doc, {sequenceId, variantId})` (sequences.ts), never projectVariant alone: the frame and fit
 *   are the format's, the clips are the format's visible ones (hidden-in-format clips are already gone), the clip's placement is what the
 *   format shows today.
 * - reframe.ts is NOT edited (C7). x: reframe.ts cameraPath as it is (planReframe's rule, planAxis below, on samples padded beyond the
 *   clip's edges so the end of a clip does not lag: padEdges), on reframe.ts trackSamples' u. y: the same call with
 *   the axes swapped (`{frame:{width:H,height:W}, source:{width:Hs,height:Ws}, samples: v…}`; fitScale is symmetric; geometry.ts puts
 *   the centre at H/2 + y·H, the same sign) on trackSamplesV's v. A contain format is the same picture at a smaller effective framing
 *   (the factor reframeOps uses, symmetric on both axes).
 * - Per visible media clip on a visible video track, ONE operation (the confirmation line: about 200 clips fit one undo):
 *   - when an axis moves, or the format already holds keys for that clip: one set_variant_keyframes whose x and y are the camera keys of
 *     a moving axis, or ONE key at clip time 0 for an axis that does not move (one key holds for the whole clip, and keys win over the
 *     format's fixed value and the master's keys — the same picture a fixed override gives); scale one key = framing when the shown
 *     scale is not the framing or is animated;
 *   - otherwise one set_variant_override with a fixed x and y (never null, C5: the master's keys would still apply) and scale = framing
 *     when the shown scale is not the framing or is animated.
 *   So an axis that does not move is always fixed, x and y are always written, and the shown scale is always the framing the clamp was
 *   worked out for. Warning master_animation_replaced (with the properties) when the master's x/y/scale keys stop applying here.
 * - Default subject per clip: the newest motion track (origin.createdAt; on equal times the later one in the document) of its file
 *   covering ≥ SUBJECT_TRACK_MIN_COVER of the clip-local frames' source frames; frames outside the track get u = v = null and the camera
 *   holds (no track lists, no extra tracks created). Else the centre (clip_centred). `subjects[assetId] = 'centre'` centres without a
 *   warning (it was asked for).
 * - Skipped with a warning, keeping what they have (warn and continue): clips under a backdrop blur (backdrop_skipped), clips with
 *   `follow` (follow_skipped), rotated clips (rotated_skipped; reframeOps throws for those, the planner does not). Stills: still_centred.
 *   Contain fit with framing 1: format_contain (the plan still writes the centre). track_mostly_lost as reframe.ts.
 * - Refusals (SubjectPlanError → SUBJECT_ROUTE_REFUSALS): badSubject (checked first, for every entry of `subjects`), planTooLarge above
 *   MAX_FORMAT_PLAN_OPS, cap when formatKeyCount after the plan exceeds MAX_FORMAT_KEYS_TOTAL.
 * Key times are T.frameTime(j, rate) (exact); values are IEEE + − × ÷ only (reframe.ts), so Node and Chromium agree.
 * The dead zone, speed limit and smoothing are the shorts planner's numbers: a rule of thumb nobody has looked at (SUBJECT_PLAN_NOTE).
 */
import * as T from '@pulseframe/time';
import type { OpCall } from './ops.ts';
import type { Asset, Keyframe, MediaClip, ProjectDocument } from './schema.ts';
import { BACKDROP_MIN_BLUR, REFRAME_DEFAULTS, type ReframeInput, type ReframeResult, type ReframeSample } from './shortsContract.ts';
import { fitScale } from './geometry.ts';
import { cameraPath, simplify, trackSamples } from './reframe.ts';
import { projectOutput } from './sequences.ts';
import { sourceFrameIndexAt } from './speed.ts';
import { isUsable, lossFlags, TRACK_UNIT, trackLength, trackSampleAt, type MotionTrack } from './tracking.ts';
import {
  formatKeyCount, FORMAT_KEY_PROPS, MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, SUBJECT_ROUTE_REFUSALS, SUBJECT_TRACK_MIN_COVER,
  type FormatKeyProp, type FormatReframeBody, type FormatReframePlan, type FormatReframeShot, type FormatReframeWarning, type SubjectRouteRefusalKey, type SubjectSample,
} from './subjectContract.ts';

/** A refusal of the planner; the route maps it to SUBJECT_ROUTE_REFUSALS[key] (status, code, sentence, next step). */
export class SubjectPlanError extends Error {
  readonly code: string;
  constructor(readonly key: Exclude<SubjectRouteRefusalKey, 'notBuilt' | 'notFormat'>, readonly details: Record<string, unknown>, readonly values: unknown[]) {
    const r = SUBJECT_ROUTE_REFUSALS[key] as { code: string; message: (...a: unknown[]) => string };
    super(r.message(...values));
    this.code = r.code;
  }
}

type VideoAsset = Pick<Asset, 'duration'> & { video: NonNullable<Asset['video']> };
const hasVideo = (a: Asset): a is Asset & { video: NonNullable<Asset['video']> } => !!a.video;

/** v of the motion track at each clip-local frame: reframe.ts trackSamples' rule exactly, on y (TRACK_UNIT of the source height). */
function samplesV(asset: VideoAsset, clip: MediaClip, mt: MotionTrack, rate: { num: number; den: number }): ReframeSample[] {
  const flags = lossFlags(mt, asset.video.frameRate.num / asset.video.frameRate.den, true);
  return Array.from({ length: T.frameIndexAt(clip.duration, rate) }, (_, j) => {
    const idx = sourceFrameIndexAt(asset, clip, T.add(clip.start, T.frameTime(j, rate)), rate);
    const s = trackSampleAt(mt, idx, 2);
    const usable = !s.outside && isUsable(s.st) && !flags[idx - mt.from];
    return { u: usable ? s.y / TRACK_UNIT : null, conf: s.q / 100 };
  });
}

/** The share of the clip's frames whose source frame lies inside the track's range (0..1). */
function coverOf(asset: VideoAsset, clip: MediaClip, mt: MotionTrack, rate: { num: number; den: number }): number {
  const n = T.frameIndexAt(clip.duration, rate);
  if (!n) return 0;
  const end = mt.from + trackLength(mt);
  let inside = 0;
  for (let j = 0; j < n; j++) { const idx = sourceFrameIndexAt(asset, clip, T.add(clip.start, T.frameTime(j, rate)), rate); if (idx >= mt.from && idx < end) inside++; }
  return inside / n;
}

function findMediaClip(doc: ProjectDocument, clipId: string): MediaClip | undefined {
  for (const seq of Object.values(doc.sequences)) for (const tr of seq.tracks) for (const c of tr.clips) if (c.id === clipId && c.type === 'media') return c as MediaClip;
  return undefined;
}

/** u and v of a motion track at each clip-local frame of a clip (null where not usable; reframe.ts isUsable and lossFlags, weak as lost). */
export function trackSamplesV(doc: ProjectDocument, clipId: string, motionTrackId: string): SubjectSample[] {
  const clip = findMediaClip(doc, clipId);
  if (!clip) throw new Error(`trackSamplesV: no media clip ${clipId}`);
  const mt = Object.hasOwn(doc.motionTracks ?? {}, motionTrackId) ? doc.motionTracks[motionTrackId]! : undefined;
  if (!mt || mt.assetId !== clip.assetId) throw new SubjectPlanError('badSubject', { assetId: clip.assetId, motionTrackId }, [clip.assetId]);
  const asset = doc.assets[clip.assetId];
  if (!asset || !hasVideo(asset)) throw new SubjectPlanError('badSubject', { assetId: clip.assetId, motionTrackId }, [clip.assetId]);
  const rate = doc.settings.frameRate;
  const u = trackSamples(asset, clip, mt, rate), v = samplesV(asset, clip, mt, rate);
  return u.map((s, j) => ({ frame: j, u: s.u, v: v[j]!.u }));
}

/**
 * The edge padding of the format planner (lead decision 2026-12-02, the end-of-clip lag). cameraPath's moving average over ±r frames
 * (r = round(smoothSeconds·fps), reframe.ts) is cut short in the first and last r frames of a clip, so near the end the target lags a
 * moving subject (and leads it near the start). reframe.ts is not edited (the shorts stay byte-identical); instead the planner pads r
 * samples beyond each edge, runs cameraPath on the padded list and cuts the path back to the clip.
 * - 'velocity' (used): continue the edge sample with the velocity between it and the farthest usable sample within r frames inward,
 *   clamped to the source frame (0..1). A subject moving steadily then gets a full, centred window at the last frame.
 * - 'hold': repeat the edge sample (kept for the comparison test; it halves the lag instead of removing it).
 * An edge whose own sample is unusable is not padded: padding with null would change nothing (cameraPath skips nulls), and a lost
 * subject must not be extrapolated. A subject at rest pads with its own value, so a still path stays one fixed value.
 * Measured on the proof's disc in pure form (subjectReframe.test.ts, 9:16 from 1920×1080, u 0.35 → 0.65 over 3 s): worst
 * |camera − target| over frames 80..89 of the key path: unpadded 0.1186 frame widths, 'hold' 0.0992, 'velocity' 0.0797 (check 5's bound is
 * dead zone + 0.02 = 0.10; 'hold' passes it by 0.0008, so 'velocity' is used). Measurements against a synthetic disc; a heuristic.
 */
export type EdgePad = 'none' | 'hold' | 'velocity';
export function padEdges(samples: readonly ReframeSample[], r: number, mode: EdgePad = 'velocity'): { samples: ReframeSample[]; lead: number } {
  const n = samples.length;
  if (!n || r <= 0 || mode === 'none') return { samples: samples.slice(), lead: 0 };
  const ok = (s: ReframeSample | undefined): s is ReframeSample & { u: number } => !!s && s.u !== null && Number.isFinite(s.u);
  const side = (edge: number, inward: 1 | -1): ReframeSample[] => {
    const e = samples[edge];
    if (!ok(e)) return [];
    let vel = 0;
    if (mode === 'velocity') for (let m = Math.min(r, n - 1); m >= 1; m--) { const s = samples[edge + inward * m]; if (ok(s)) { vel = (e.u - s.u) / m; break; } }
    return Array.from({ length: r }, (_, i) => ({ u: Math.min(1, Math.max(0, e.u + vel * (i + 1))), conf: e.conf }));
  };
  const before = side(0, 1).reverse(), after = side(n - 1, -1);
  return { samples: [...before, ...samples, ...after], lead: before.length };
}

/**
 * planReframe's rule (reframe.ts) on the edge-padded samples: cameraPath over the padded list, cut back to the clip, then the same
 * "moving?" test, RDP and key doubling. Held frames are those of the clip (padding never makes an unheld frame held or the reverse:
 * a side is padded only when its edge sample is usable, and that sample lies in every window that reaches the padding).
 */
export function planAxis(i: ReframeInput, mode: EdgePad = 'velocity'): ReframeResult {
  const r = Math.max(0, Math.round((i.smoothSeconds ?? REFRAME_DEFAULTS.smoothSeconds) * (i.rate.num / i.rate.den)));
  const n = i.samples.length;
  const padded = padEdges(i.samples, r, mode);
  const full = cameraPath({ ...i, samples: padded.samples });
  const path = full.path.subarray(padded.lead, padded.lead + n);
  let epsilon = i.epsilon ?? REFRAME_DEFAULTS.epsilon;
  if (!n) return { x: 0, keys: null, limit: full.limit, epsilon, heldFrames: 0 };
  let moving = false;
  for (let j = 1; j < n; j++) if (path[j] !== path[0]) { moving = true; break; }
  if (!moving) return { x: path[0]!, keys: null, limit: full.limit, epsilon, heldFrames: full.heldFrames };
  let frames = simplify(path, epsilon);
  while (frames.length > REFRAME_DEFAULTS.maxKeys) { epsilon *= 2; frames = simplify(path, epsilon); }
  const keys: Keyframe[] = frames.map((j) => ({ time: T.frameTime(j, i.rate), value: path[j]!, easing: 'linear' }));
  return { x: keys[0]!.value, keys, limit: full.limit, epsilon, heldFrames: full.heldFrames };
}

const isBackdrop = (clip: MediaClip) => (clip.effects ?? []).some((e) => e.enabled && e.type === 'blur.gaussian' && typeof e.params.radius === 'number' && e.params.radius >= BACKDROP_MIN_BLUR);

/** The plan of one format of one sequence (see the header). Throws SubjectPlanError for its refusals and OutputTargetError for an unknown sequence or format. */
export function planFormatReframe(doc: ProjectDocument, variantId: string, body: FormatReframeBody): FormatReframePlan {
  const sequenceId = body.sequenceId ?? doc.mainSequenceId;
  const out = projectOutput(doc, { sequenceId, variantId });
  const variant = doc.variants[variantId]!;
  const framing = body.framing ?? 1;
  const motionTracks = doc.motionTracks ?? {};
  // badSubject first, for every entry (an agent's typo is answered even when that file has no clip in this sequence)
  for (const [assetId, s] of Object.entries(body.subjects ?? {})) {
    if (s === 'centre') continue;
    const mt = Object.hasOwn(motionTracks, s) ? motionTracks[s] : undefined;
    if (!mt || mt.assetId !== assetId) throw new SubjectPlanError('badSubject', { assetId, motionTrackId: s }, [assetId]);
  }
  const frame = { width: out.settings.width, height: out.settings.height };
  const fit = out.settings.fit ?? 'contain';
  const rate = doc.settings.frameRate;
  const t0 = T.frameTime(0, rate);
  const only = body.clipIds ? new Set(body.clipIds) : null;
  const operations: OpCall[] = [], shots: FormatReframeShot[] = [], warnings: FormatReframeWarning[] = [];
  const warn = (code: FormatReframeWarning['code'], clipId: string, details: Record<string, unknown> = {}) => warnings.push({ code, clipId, details });
  let keyTotal = formatKeyCount(doc);
  const seq = out.sequences[out.mainSequenceId]!;
  for (const track of seq.tracks) {
    if (track.kind !== 'video' || track.hidden) continue;
    for (const c of track.clips) {
      if (c.type !== 'media' || (only && !only.has(c.id))) continue;
      const clip = c as MediaClip;
      const asset = Object.hasOwn(out.assets, clip.assetId) ? out.assets[clip.assetId] : undefined;
      const size = asset?.video ?? asset?.image;
      if (!asset || !size) continue;
      if (isBackdrop(clip)) { warn('backdrop_skipped', clip.id); continue; }
      if (clip.follow) { warn('follow_skipped', clip.id, { motionTrackId: clip.follow.motionTrackId }); continue; }
      if (clip.transform.rotation !== 0 || clip.keyframes?.rotation?.length) { warn('rotated_skipped', clip.id, { rotation: clip.transform.rotation, rotationKeys: clip.keyframes?.rotation?.length ?? 0 }); continue; }
      const n = T.frameIndexAt(clip.duration, rate);
      // the subject
      let mt: MotionTrack | undefined;
      if (!hasVideo(asset)) warn('still_centred', clip.id);
      else {
        const chosen = body.subjects && Object.hasOwn(body.subjects, clip.assetId) ? body.subjects[clip.assetId]! : undefined;
        if (chosen !== undefined) mt = chosen === 'centre' ? undefined : motionTracks[chosen];
        else {
          let best: { mt: MotionTrack; cover: number } | undefined;
          for (const cand of Object.values(motionTracks)) {
            if (cand.assetId !== clip.assetId) continue;
            const cover = coverOf(asset, clip, cand, rate);
            if (cover < SUBJECT_TRACK_MIN_COVER) continue;
            if (!best || cand.origin.createdAt >= best.mt.origin.createdAt) best = { mt: cand, cover };
          }
          mt = best?.mt;
          if (!mt) warn('clip_centred', clip.id);
        }
      }
      const centre = (): ReframeSample[] => Array.from({ length: n }, () => ({ u: 0.5, conf: 1 }));
      const u = mt && hasVideo(asset) ? trackSamples(asset, clip, mt, rate) : centre();
      const v = mt && hasVideo(asset) ? samplesV(asset, clip, mt, rate) : centre();
      // a contain frame is the same picture at a smaller effective framing (reframeOps' factor; symmetric on both axes)
      const fitRatio = fit === 'cover' ? 1 : fitScale(frame.width, frame.height, size.width, size.height, 'contain') / fitScale(frame.width, frame.height, size.width, size.height, 'cover');
      const eff = framing * fitRatio;
      const rx = planAxis({ frame, source: { width: size.width, height: size.height }, framing: eff, rate, samples: u });
      const ry = planAxis({ frame: { width: frame.height, height: frame.width }, source: { width: size.height, height: size.width }, framing: eff, rate, samples: v });
      if (fit === 'contain' && framing === 1) warn('format_contain', clip.id);
      // the operation
      const stored = Object.hasOwn(variant.overrides, clip.id) ? variant.overrides[clip.id] : undefined;
      const storedKeys = stored?.keyframes;
      const hadFormatKeys = FORMAT_KEY_PROPS.some((p) => (storedKeys?.[p]?.length ?? 0) > 0);
      const needScale = clip.transform.scale !== framing || (clip.keyframes?.scale?.length ?? 0) > 0;
      const written: FormatKeyProp[] = needScale ? ['x', 'y', 'scale'] : ['x', 'y'];
      const replaced = written.filter((p) => (clip.keyframes?.[p]?.length ?? 0) > 0 && !(storedKeys?.[p]?.length));
      if (replaced.length) warn('master_animation_replaced', clip.id, { properties: replaced });
      if (rx.keys || ry.keys || hadFormatKeys) {
        const one = (value: number): Keyframe[] => [{ time: t0, value, easing: 'linear' }];
        const keys: Partial<Record<FormatKeyProp, Keyframe[]>> = { x: rx.keys ?? one(rx.x), y: ry.keys ?? one(ry.x) };
        if (needScale) keys.scale = one(framing);
        for (const p of FORMAT_KEY_PROPS) if (keys[p]) keyTotal += keys[p]!.length - (storedKeys?.[p]?.length ?? 0);
        operations.push({ op: 'set_variant_keyframes', args: { variantId, clipId: clip.id, keys } });
      } else {
        const transform: Record<string, number> = { x: rx.x, y: ry.x };
        if (needScale) transform.scale = framing;
        operations.push({ op: 'set_variant_override', args: { variantId, clipId: clip.id, transform } });
      }
      shots.push({ clipId: clip.id, source: mt ? 'track' : 'centre', motionTrackId: mt?.id ?? null, xKeys: rx.keys?.length ?? 0, yKeys: ry.keys?.length ?? 0, heldFrames: rx.heldFrames });
      if (mt && n > 0 && rx.heldFrames * 2 > n) warn('track_mostly_lost', clip.id, { motionTrackId: mt.id, heldFrames: rx.heldFrames, frames: n });
    }
  }
  if (operations.length > MAX_FORMAT_PLAN_OPS) throw new SubjectPlanError('planTooLarge', { operations: operations.length, max: MAX_FORMAT_PLAN_OPS }, [operations.length, MAX_FORMAT_PLAN_OPS]);
  if (keyTotal > MAX_FORMAT_KEYS_TOTAL) throw new SubjectPlanError('cap', { keys: keyTotal, max: MAX_FORMAT_KEYS_TOTAL }, [keyTotal, MAX_FORMAT_KEYS_TOTAL]);
  return { operations, shots, warnings };
}
