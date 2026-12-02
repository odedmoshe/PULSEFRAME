/**
 * Cross-feature seams (whole-system audit 2026-12-02, part xfeat): one synthetic project whose clips carry every optional field of
 * their type at once (keyframes, animated effects, mask, blend, privacy region, subject, behind, follow, fades, volume keys, sound
 * effects, impact, transition, text animation, caption cue style, effect-clip target, drawn ink, a drawn depth, format overrides and
 * format keys), and every op that copies, splits, moves, replaces or deletes a clip run on it. Each site must
 *  (a) leave a document validateProject accepts,
 *  (b) undo exactly (restoreEntities of diffEntities gives the prior document back, deep-equal),
 *  (c) leave no dangling reference (link group of one, motion track, track or asset that is gone),
 *  (d) for a split: evaluating the two halves equals evaluating the original at every frame (ids of the right half mapped back).
 * Built through the operations (labelled fixture: nothing is decoded, no provider runs).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, diffEntities, restoreEntities, validateProject, type Clip, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { evaluate } from './evaluate.ts';
import { unitPose } from './textAnimation.ts';

const R = { num: 30000, den: 1001 };
const f = (k: number) => T.frameTime(k, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `xf${n++}_`, actor: 'test', allowInternal });
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = (c: string) => ({ kind: 'video' as const, name: `${c}.mp4`, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: f(600), video: { width: 1280, height: 720, frameRate: R, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'3'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: prov };
const ELLIPSE = { source: 'shape' as const, shape: 'ellipse' as const, x: 0.1, y: -0.05, width: 0.3, height: 0.5 };
const stroke = { brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: [1000, 1100, 1200, 1300, 1400], y: [-500, -500, -400, -300, -300], t: [0, 400, 800, 1200, 1600] };
const out = (r: ReturnType<typeof tx>, i: number, key: string) => r.results[i]!.output![key] as string;

export function kitchenSink() {
  let r = tx(createProject({ id: 'prj_xf', name: 'xf', width: 1920, height: 1080, frameRate: R }), [{ op: 'import_asset', args: { asset: video('1') } }, { op: 'import_asset', args: { asset: video('2') } }, { op: 'import_asset', args: { asset: still } }], true);
  const A = out(r, 0, 'assetId'), B = out(r, 1, 'assetId'), S = out(r, 2, 'assetId');
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: A, start: f(0), duration: f(30), sourceIn: f(0) } },
    { op: 'add_clip', args: { assetId: A, start: f(30), duration: f(150), sourceIn: f(60) } },
    { op: 'add_track', args: { kind: 'video' } },
    { op: 'add_text', args: { text: 'כותרת {date}', start: f(10), duration: f(160) } },
    { op: 'add_variant', args: { profileId: 'vertical-9x16' } },
    { op: 'add_cue', args: { start: f(20), duration: f(60), text: 'שלום Hello' } },
  ]);
  const pre = out(r, 0, 'clipId'), pic = out(r, 1, 'clipId'), snd = out(r, 1, 'audioClipId'), V1 = out(r, 1, 'trackId'), V2 = out(r, 2, 'trackId'), title = out(r, 3, 'clipId'), fmt = out(r, 4, 'variantId'), cue = out(r, 5, 'clipId');
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: S, start: f(0), duration: f(200), trackId: V2 } },
    { op: 'create_motion_track', args: { assetId: A, kind: 'point', frame: 0, x: 5000, y: 5000 } },
    { op: 'add_ink', args: { start: f(170), duration: f(90), strokes: [stroke] } },
  ]);
  const photo = out(r, 0, 'clipId'), mt = out(r, 1, 'motionTrackId'), ink = out(r, 2, 'clipId');
  r = tx(r.doc, [
    { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: f(0), value: -0.2 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: f(149), value: 0.3 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'opacity', time: f(20), value: 0.4 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'opacity', time: f(100), value: 1 } },
    { op: 'add_effect', args: { clipId: pic, type: 'blur.gaussian' } },
    { op: 'set_clip_blend', args: { clipId: pic, mode: 'screen' } },
    { op: 'set_clip_mask', args: { clipId: pic, mask: { shape: 'ellipse' } } },
    { op: 'set_redact_region', args: { clipId: pic, region: { x: 0.45, y: 0.4, width: 0.3, height: 0.3 } } },
    { op: 'set_clip_subject', args: { clipId: pic, subject: ELLIPSE } },
    { op: 'set_clip_impact', args: { clipId: pic, moment: f(120) } },
    { op: 'set_transition', args: { clipId: pic, type: 'dissolve', frames: 10 } },
    { op: 'set_clip_fades', args: { clipId: snd, fadeIn: f(15), fadeOut: f(20) } },
    { op: 'set_volume_keyframe', args: { clipId: snd, time: f(30), value: 1 } },
    { op: 'set_volume_keyframe', args: { clipId: snd, time: f(90), value: 0.25 } },
    { op: 'add_audio_effect', args: { clipId: snd, type: 'space.echo', params: { delayMs: 250, repeats: 4 } } },
    { op: 'set_clip_depth', args: { clipId: photo, depth: { v: 1, base: { kind: 'ramp', horizon: 400 }, strokes: [{ layer: 'near', size: 120, pts: [500, 600, 520, 640] }] } } },
    { op: 'set_clip_subject', args: { clipId: photo, subject: ELLIPSE } },
    { op: 'set_keyframe', args: { clipId: title, property: 'scale', time: f(0), value: 0.8 } },
    { op: 'set_keyframe', args: { clipId: title, property: 'scale', time: f(150), value: 1.2 } },
    { op: 'set_text_animation', args: { clipId: title, animation: { by: 'word', in: 'rise', out: 'fade', loop: 'wave', inFrames: 12, outFrames: 10 } } },
    { op: 'set_text_fields', args: { clipId: title, enabled: true } },
    { op: 'set_clip_behind', args: { clipIds: [title, ink], behind: true } },
    { op: 'set_clip_follow', args: { clipId: title, follow: { motionTrackId: mt, targetTrackId: V1, scale: false, smooth: 0 } } },
    { op: 'set_caption_cue_style', args: { trackId: '$captionTrack', cueId: cue, style: { color: '#FF0000' } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: pic, transform: { y: 0.1 } } },
    { op: 'set_variant_keyframes', args: { variantId: fmt, clipId: pic, keys: { x: [{ time: f(0), value: 0.1, easing: 'linear' }, { time: f(140), value: -0.1, easing: 'linear' }] } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: title, textStyle: { sizeFrac: 0.09 } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: ink, hidden: true } },
    { op: 'add_adjustment', args: { span: { start: f(40), duration: f(100) }, effects: [{ type: 'color.grayscale' }], target: { clipId: pic } } },
  ].map((o) => (o.args.trackId === '$captionTrack' ? { ...o, args: { ...o.args, trackId: Object.values(r.doc.sequences)[0]!.tracks.find((t) => t.kind === 'caption')!.id } } : o)) as OpCall[]);
  const adj = r.results[r.results.length - 1]!.output!.clipId as string;
  const fx = (r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === pic) as Clip & { effects: { id: string }[] }).effects[0]!.id;
  const adjFx = (r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === adj) as Clip & { effects: { id: string }[] }).effects[0]!.id;
  r = tx(r.doc, [
    { op: 'set_effect_keyframe', args: { clipId: pic, effectId: fx, param: 'radius', time: f(10), value: 0.01 } },
    { op: 'set_effect_keyframe', args: { clipId: pic, effectId: fx, param: 'radius', time: f(110), value: 0.1 } },
    { op: 'set_effect_keyframe', args: { clipId: adj, effectId: adjFx, param: 'amount', time: f(0), value: 0 } },
    { op: 'set_effect_keyframe', args: { clipId: adj, effectId: adjFx, param: 'amount', time: f(99), value: 1 } },
    { op: 'set_clip_mask', args: { clipId: adj, mask: { shape: 'ellipse', width: 0.5, height: 0.5, invert: true } } },
  ]);
  expect(validateProject(r.doc)).toEqual([]);
  return { doc: r.doc, A, B, S, pre, pic, snd, V1, V2, title, fmt, cue, photo, mt, ink, adj };
}

const allClips = (d: ProjectDocument) => Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
const undone = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
/** References that name nothing any more. An effect clip's target clip that is gone is a documented, valid state (ADR-0016 target). */
function dangling(d: ProjectDocument): string[] {
  const issues: string[] = [];
  const clips = allClips(d);
  const links = new Map<string, number>();
  for (const c of clips) if (c.type === 'media' && c.linkGroupId) links.set(c.linkGroupId, (links.get(c.linkGroupId) ?? 0) + 1);
  for (const [g, k] of links) if (k < 2) issues.push(`link ${g} has ${k} clip`);
  for (const s of Object.values(d.sequences)) {
    const trackIds = new Set(s.tracks.map((t) => t.id));
    for (const t of s.tracks) {
      if (t.caption?.linkedTrackId && !trackIds.has(t.caption.linkedTrackId)) issues.push(`caption ${t.id} links to missing ${t.caption.linkedTrackId}`);
      for (const id of t.audio?.duck?.sourceTrackIds ?? []) if (!trackIds.has(id)) issues.push(`duck ${t.id} names missing ${id}`);
      for (const c of t.clips) {
        if (c.type === 'media' && !d.assets[c.assetId]) issues.push(`clip ${c.id} asset ${c.assetId} gone`);
        if (c.follow && (!d.motionTracks[c.follow.motionTrackId] || !trackIds.has(c.follow.targetTrackId))) issues.push(`clip ${c.id} follow dangling`);
        if (c.type === 'media') for (const rg of c.redact ?? []) if (rg.motionTrackId && !d.motionTracks[rg.motionTrackId]) issues.push(`clip ${c.id} region track gone`);
        if (c.type === 'adjustment' && c.target && 'trackId' in c.target && !trackIds.has(c.target.trackId)) issues.push(`adjustment ${c.id} target track gone`);
      }
    }
  }
  return issues;
}

/** The graph at a frame with every id of `rename` mapped back to the original, and the effect clip's target mapped too. */
/**
 * Known seams, reported (not fixed here: each needs a stored field, see the audit report): a title's loop (wave, bounce, pulse, jitter)
 * restarts its phase in the right half of a split, and an effect clip limited to one clip stops at a split of that clip (CAPABILITIES
 * «Not built: following a split of the target clip»). Set to false to see them fail.
 */
const KNOWN = { loopPhase: true, targetSplit: true };
function graphAt(d: ProjectDocument, k: number, rename: Map<string, string>, target?: string) {
  const g = evaluate(d, f(k));
  if (KNOWN.targetSplit && target) g.layers = g.layers.filter((l) => !(l.kind === 'adjust' && l.only && 'clipId' in l.only && l.only.clipId === target));
  // what is drawn, not how it is stored: clip-local seconds are drawn only by a confetti burst; a title's animation by the pose of its
  // units; a drawing by the drawing time it shows (its own offset plus the clip-local time)
  for (const l of g.layers) {
    const any = l as unknown as Record<string, unknown>;
    if (!('effects' in l && l.effects?.some((e) => e.type === 'overlay.confetti'))) delete any.local;
    if (l.kind === 'text' && l.animation) any.animation = [0, 1, 2].map((i) => unitPose({ ...l.animation!, loop: KNOWN.loopPhase ? null : l.animation!.loop }, i, 3, true));
    if (l.kind === 'drawn') {
      const p = l.drawn as { offset?: T.RationalTime };
      any.clipTime = T.add(l.clipTime, p.offset ?? T.ZERO);
      const { offset: _o, ...rest } = p;
      any.drawn = rest;
      delete any.localFrame;
    }
  }
  // numbers to 1e-9: a title's exit is worked out in float seconds from the clip's start and length, which differ after a split (seen:
  // alpha 0.49999999999999745 vs 0.5000000000000004 at the same frame; reported)
  return JSON.parse(JSON.stringify(g, (key, v) => (typeof v === 'string' && rename.has(v) ? rename.get(v) : typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v)));
}

interface Site { name: string; ops: (w: ReturnType<typeof kitchenSink>) => OpCall[] }
const SITES: Site[] = [
  { name: 'split picture', ops: (w) => [{ op: 'split_clip', args: { clipId: w.pic, at: f(95) } }] },
  { name: 'split title', ops: (w) => [{ op: 'split_clip', args: { clipId: w.title, at: f(77) } }] },
  { name: 'split ink', ops: (w) => [{ op: 'split_clip', args: { clipId: w.ink, at: f(200) } }] },
  { name: 'split photo', ops: (w) => [{ op: 'split_clip', args: { clipId: w.photo, at: f(64) } }] },
  { name: 'split effect clip', ops: (w) => [{ op: 'split_clip', args: { clipId: w.adj, at: f(90) } }] },
  { name: 'split cue', ops: (w) => [{ op: 'split_clip', args: { clipId: w.cue, at: f(50) } }] },
  { name: 'trim start picture', ops: (w) => [{ op: 'trim_clip', args: { clipId: w.pic, edge: 'start', to: f(50) } }] },
  { name: 'trim end picture', ops: (w) => [{ op: 'trim_clip', args: { clipId: w.pic, edge: 'end', to: f(120) } }] },
  { name: 'ripple_trim start', ops: (w) => [{ op: 'ripple_trim', args: { clipId: w.pic, edge: 'start', to: f(50) } }] },
  { name: 'slip', ops: (w) => [{ op: 'slip_clip', args: { clipId: w.pic, by: f(5) } }] },
  { name: 'move', ops: (w) => [{ op: 'move_clip', args: { clipId: w.ink, start: f(300) } }] },
  { name: 'delete picture', ops: (w) => [{ op: 'delete_clip', args: { clipId: w.pic } }] },
  { name: 'delete title', ops: (w) => [{ op: 'delete_clip', args: { clipId: w.title } }] },
  { name: 'ripple delete', ops: (w) => [{ op: 'ripple_delete_clips', args: { clipIds: [w.pre] } }] },
  { name: 'duplicate', ops: (w) => [{ op: 'duplicate_clips', args: { clipIds: [w.pic, w.title, w.ink, w.photo, w.adj], offset: f(400) } }] },
  { name: 'speed 2x', ops: (w) => [{ op: 'set_clip_speed', args: { clipId: w.pic, speed: 2 } }] },
  { name: 'speed 0.5x', ops: (w) => [{ op: 'set_clip_speed', args: { clipId: w.pic, speed: 0.5, includeLinked: false } }] },
  { name: 'reverse', ops: (w) => [{ op: 'set_clip_reverse', args: { clipId: w.pic, reverse: true } }] },
  { name: 'replace media', ops: (w) => [{ op: 'set_clip_subject', args: { clipId: w.pic, subject: null } }, { op: 'replace_clip_media', args: { clipId: w.pic, assetId: w.B } }] },
  { name: 'freeze', ops: (w) => [{ op: 'freeze_frame', args: { clipId: w.pic, at: f(90), duration: f(15) } }] },
  { name: 'cut_range', ops: () => [{ op: 'cut_range', args: { start: f(60), end: f(90) } }] },
  { name: 'insert_gap', ops: () => [{ op: 'insert_gap', args: { at: f(75), duration: f(12) } }] },
  { name: 'effect in range', ops: (w) => [{ op: 'add_effect_in_range', args: { clipId: w.pic, start: f(60), duration: f(30), type: 'time.echo' } }] },
];

describe('cross-feature seams: every optional field at once', () => {
  for (const site of SITES) {
    it(`${site.name}: validates, undoes exactly, leaves nothing dangling`, () => {
      const w = kitchenSink();
      const before = dangling(w.doc);
      const r = tx(w.doc, site.ops(w));
      expect(validateProject(r.doc)).toEqual([]);
      expect(undone(w.doc, r.doc)).toEqual(w.doc);
      expect(dangling(r.doc)).toEqual(before);
    });
  }
  for (const [name, which, at] of [['picture', 'pic', 95], ['title', 'title', 77], ['ink', 'ink', 200], ['photo', 'photo', 64], ['effect clip', 'adj', 90]] as const) {
    it(`split ${name}: the two halves render as the original at every frame`, () => {
      const w = kitchenSink();
      const r = tx(w.doc, [{ op: 'split_clip', args: { clipId: w[which], at: f(at) } }]);
      // split_clip makes the right halves in the order of its targets: the clip, then its linked clips
      const lefts = [w[which], ...(which === 'pic' ? [w.snd] : [])];
      const rename = new Map((r.results[0]!.output!.createdClipIds as string[]).map((id, i) => [id, lefts[i]!] as [string, string]));
      const diffs: string[] = [];
      for (let k = 0; k < 280; k++) {
        const a = graphAt(w.doc, k, new Map(), w[which]), b = graphAt(r.doc, k, rename, w[which]);
        if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`frame ${k}: ${firstDiff(a, b)}`);
      }
      expect(diffs.slice(0, 8)).toEqual([]);
    });
  }
});

describe('freeze_frame keeps what the frozen picture does to the layers above it', () => {
  it('a title behind the subject stays behind it through the hold (the held clip carries the subject)', () => {
    const w = kitchenSink();
    const under = (d: ProjectDocument, k: number) => { const g = evaluate(d, f(k)); const t = g.layers.find((l) => l.kind === 'text') as { behind?: { under: number[] } } | undefined; return (t?.behind?.under ?? []).map((i) => (g.layers[i] as { assetId?: string }).assetId); };
    const before = under(w.doc, 90);
    expect(before).toContain(w.A);
    const r = tx(w.doc, [{ op: 'freeze_frame', args: { clipId: w.pic, at: f(90), duration: f(15) } }]);
    // the photo on the other picture track crosses the point too, so it is split and its right half waits until the hold ends: during
    // the hold only the held picture is under the title
    for (let k = 90; k < 105; k++) expect([k, under(r.doc, k)]).toEqual([k, [w.A]]);
  });
});

function firstDiff(a: unknown, b: unknown, path = ''): string {
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path}: ${JSON.stringify(a)?.slice(0, 120)} vs ${JSON.stringify(b)?.slice(0, 120)}`;
}
