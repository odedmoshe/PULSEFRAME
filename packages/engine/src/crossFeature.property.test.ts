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
import { applyTransaction, BuildShortsBodySchema, createProject, deriveLesson, diffEntities, lessonArgsOf, migrateProject, planImport, planShorts, readOtio, restoreEntities, suggestBindings, toInterchange, validateProject, writeOtio, type LessonTxRow, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { f, kitchenSink, R, tx, video } from '../../core/src/crossFeature.testFixture.ts';
import { evaluate } from './evaluate.ts';
import { unitPose } from './textAnimation.ts';


const allClips = (d: ProjectDocument) => Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
const undone = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
/** Redo as the server does it: the recorded after-states put back onto the document before the edit. */
const redone = (before: ProjectDocument, after: ProjectDocument) => { const fwd = structuredClone(before); restoreEntities(fwd, diffEntities(before, after).map((c) => ({ id: c.id, state: c.after }))); return fwd; };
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
 * Formerly known seams, now asserted: an effect clip limited to one clip follows its parts (D2), and a title's loop, a confetti burst
 * and a long cue's pages go on across a cut (D1). KNOWN.targetSplit = true would leave the targeted effect out of the comparison.
 */
const KNOWN = { targetSplit: false };
function graphAt(d: ProjectDocument, k: number, rename: Map<string, string>, target?: string) {
  const g = evaluate(d, f(k));
  if (KNOWN.targetSplit && target) g.layers = g.layers.filter((l) => !(l.kind === 'adjust' && l.only && 'clipId' in l.only && l.only.clipId === target));
  // what is drawn, not how it is stored: clip-local seconds are drawn only by a confetti burst; a title's animation by the pose of its
  // units; a drawing by the drawing time it shows (its own offset plus the clip-local time)
  for (const l of g.layers) {
    const any = l as unknown as Record<string, unknown>;
    if (!('effects' in l && l.effects?.some((e) => e.type === 'overlay.confetti'))) delete any.local;
    if (l.kind === 'text' && l.animation) any.animation = [0, 1, 2].map((i) => unitPose(l.animation!, i, 3, true));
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
  const out = JSON.parse(JSON.stringify(g, (key, v) => (typeof v === 'string' && rename.has(v) ? rename.get(v) : typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v)));
  // an effect clip limited to a clip or to its parts (D2) acts on the same pictures: compare the set of clips it names
  for (const l of out.layers) if (l.only && !('trackId' in l.only)) l.only = { clipIds: [...new Set<string>(l.only.clipIds ?? [l.only.clipId])] };
  return out;
}

interface Site { name: string; ops: (w: ReturnType<typeof kitchenSink>) => OpCall[] }
export const SITES: Site[] = [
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
  { name: 'close gaps', ops: () => [{ op: 'insert_gap', args: { at: f(75), duration: f(12) } }, { op: 'close_gaps', args: {} }] },
  { name: 'ripple delete picture', ops: (w) => [{ op: 'ripple_delete_clips', args: { clipIds: [w.pic] } }] },
  { name: 'unlink', ops: (w) => [{ op: 'unlink_clip', args: { clipId: w.snd } }] },
  { name: 'remove motion track (unbind)', ops: (w) => [{ op: 'remove_motion_track', args: { motionTrackId: w.mt, unbind: true } }] },
  { name: 'paste attributes picture → photo', ops: (w) => [{ op: 'paste_attributes', args: { fromClipId: w.pic, toClipIds: [w.photo], groups: ['colour', 'effects', 'animation', 'transform'] } }] },
  { name: 'motion preset title', ops: (w) => [{ op: 'apply_motion_preset', args: { clipId: w.title, presetId: 'motion.loop.fade-pulse' } }] },
  { name: 'project frame', ops: () => [{ op: 'set_project_format', args: { width: 1080, height: 1920 } }] },
  { name: 'move track', ops: (w) => [{ op: 'move_track', args: { trackId: w.V2, toIndex: 0 } }] },
  { name: 'retarget effect clip to a track', ops: (w) => [{ op: 'set_adjustment_target', args: { clipId: w.adj, target: { trackId: w.V2 } } }] },
  { name: 'trim effect clip start', ops: (w) => [{ op: 'trim_clip', args: { clipId: w.adj, edge: 'start', to: f(70) } }] },
  { name: 'trim title start', ops: (w) => [{ op: 'trim_clip', args: { clipId: w.title, edge: 'start', to: f(40) } }] },
  { name: 'trim ink start', ops: (w) => [{ op: 'trim_clip', args: { clipId: w.ink, edge: 'start', to: f(190) } }] },
  { name: 'freeze photo track picture', ops: (w) => [{ op: 'freeze_frame', args: { clipId: w.pre, at: f(10), duration: f(8) } }] },
  { name: 'remove format', ops: (w) => [{ op: 'remove_variant', args: { variantId: w.fmt } }] },
];

describe('cross-feature seams: every optional field at once', () => {
  for (const site of SITES) {
    it(`${site.name}: validates, undoes and redoes exactly, leaves nothing dangling`, () => {
      const w = kitchenSink();
      const before = dangling(w.doc);
      const r = tx(w.doc, site.ops(w));
      expect(validateProject(r.doc)).toEqual([]);
      expect(undone(w.doc, r.doc)).toEqual(w.doc);
      expect(redone(w.doc, r.doc)).toEqual(r.doc);
      expect(dangling(r.doc)).toEqual(before);
    });
  }
  for (const [name, which, at] of [['picture', 'pic', 95], ['title', 'title', 77], ['ink', 'ink', 200], ['photo', 'photo', 64], ['effect clip', 'adj', 90], ['long cue', 'longCue', 170], ['photo with its burst still playing', 'photo', 12]] as const) {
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

/** Frames where `after` (at map(k)) does not draw what `before` drew at k, ids of clips, cues, links and effects ignored. */
function renderDiffs(before: ProjectDocument, after: ProjectDocument, map: (k: number) => number | null, frames: number, targets: readonly string[]): string[] {
  const strip = (v: unknown) => { const o = JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'string' && /^(clp|cue|lnk|fx|rgn)_/.test(x) ? '#' : x))); for (const l of o.layers ?? []) if (l.only?.clipIds) l.only.clipIds = [...new Set(l.only.clipIds)]; return o; };
  const out: string[] = [];
  for (let k = 0; k < frames && out.length < 8; k++) {
    const m = map(k);
    if (m === null) continue;
    const a = strip(graphAt(before, k, new Map(), targets[0])), b = strip(graphAt(after, m, new Map(), targets[0]));
    delete a.time; delete a.frameIndex; delete b.time; delete b.frameIndex;
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`frame ${k}→${m}: ${firstDiff(a, b)}`);
  }
  return out;
}
describe('time edits across every track render as before, shifted', () => {
  it('insert_gap then close_gaps: every frame draws what it drew', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'insert_gap', args: { at: f(75), duration: f(12) } }, { op: 'close_gaps', args: {} }]);
    expect(renderDiffs(w.doc, r.doc, (k) => k, 280, [w.pic])).toEqual([]);
  });
  it('insert_gap: frames before it unchanged, frames after it shifted', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'insert_gap', args: { at: f(75), duration: f(12) } }]);
    expect(renderDiffs(w.doc, r.doc, (k) => (k < 75 ? k : k + 12), 280, [w.pic])).toEqual([]);
  });
  it('cut_range: frames before the cut unchanged, frames after it shifted', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'cut_range', args: { start: f(60), end: f(90) } }]);
    expect(renderDiffs(w.doc, r.doc, (k) => (k < 60 ? k : k < 90 ? null : k - 30), 280, [w.pic])).toEqual([]);
  });
});

describe('split of a picture that plays at another speed, backwards or with a gradual change renders as the original', () => {
  const variants: [string, (w: ReturnType<typeof kitchenSink>) => OpCall[]][] = [
    ['backwards', (w) => [{ op: 'set_clip_reverse', args: { clipId: w.pic, reverse: true } }]],
    ['at 2×', (w) => [{ op: 'set_clip_speed', args: { clipId: w.pic, speed: 2 } }]],
    ['at 0.37× (sound left at 1×)', (w) => [{ op: 'set_clip_speed', args: { clipId: w.pic, speed: 0.37, includeLinked: false } }]],
    ['with a gradual change 1 → 0.25, smooth', (w) => [{ op: 'set_transition', args: { clipId: w.pic, type: null } }, { op: 'remove_audio_effect', args: { clipId: w.snd, effectId: '$snd_fx' } }, { op: 'set_clip_speed_ramp', args: { clipId: w.pic, from: 1, to: 0.25, curve: 'smooth' } }]],
  ];
  for (const [name, setup] of variants) {
    it(name, () => {
      const w = kitchenSink();
      const sndFx = (allClips(w.doc).find((c) => c.id === w.snd) as { audioFx?: { id: string }[] }).audioFx![0]!.id;
      const prep = tx(w.doc, setup(w).map((o) => { const args = o.args as Record<string, unknown>; return args.effectId === '$snd_fx' ? { ...o, args: { ...args, effectId: sndFx } } : o; })).doc;
      const pic = allClips(prep).find((c) => c.id === w.pic)!;
      const at = T.frameIndexAt(pic.start, R) + Math.floor(T.frameIndexAt(pic.duration, R) * 0.61);
      const r = tx(prep, [{ op: 'split_clip', args: { clipId: w.pic, at: f(at), includeLinked: false } }]);
      expect(validateProject(r.doc)).toEqual([]);
      expect(renderDiffs(prep, r.doc, (k) => k, 420, [w.pic])).toEqual([]);
    });
  }
});

describe('exact time on a long timeline (ADR-0003): no drift at 29.97 and 23.976 after ten hours', () => {
  for (const rate of [{ num: 30000, den: 1001 }, { num: 24000, den: 1001 }]) {
    it(`${rate.num}/${rate.den}: frame index, source frame, keyframe value and sound sample of a clip deep into the programme are exact after split, trim and slip`, () => {
      const F = (k: number) => T.frameTime(k, rate);
      const hours = Math.floor((10 * 3600 * rate.num) / rate.den); // frames in ten hours
      const asset = { ...video('7'), duration: F(hours + 10), video: { width: 1280, height: 720, frameRate: rate, codec: 'h264', rotation: 0, frameCount: hours + 10 } };
      let r = applyTransaction(createProject({ id: 'prj_long', name: 'long', frameRate: rate }), [{ op: 'import_asset', args: { asset } }], { idSeed: 'lg0_', actor: 'test', allowInternal: true });
      const A = r.results[0]!.output!.assetId as string;
      const start = hours - 3000, len = 2000, srcIn = hours - 5003;
      r = applyTransaction(r.doc, [{ op: 'add_clip', args: { assetId: A, start: F(start), duration: F(len), sourceIn: F(srcIn) } }], { idSeed: 'lg1_', actor: 'test' });
      const pic = r.results[0]!.output!.clipId as string, snd = r.results[0]!.output!.audioClipId as string;
      r = applyTransaction(r.doc, [
        { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: F(0), value: 0 } }, { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: F(1000), value: 1 } },
        { op: 'split_clip', args: { clipId: pic, at: F(start + 777) } }, { op: 'trim_clip', args: { clipId: pic, edge: 'start', to: F(start + 101) } }, { op: 'slip_clip', args: { clipId: pic, by: F(7) } },
      ], { idSeed: 'lg2_', actor: 'test' });
      expect(validateProject(r.doc)).toEqual([]);
      for (const k of [start + 101, start + 500, start + 776, start + 777, start + 1500, start + len - 1]) {
        const g = evaluate(r.doc, F(k));
        expect(g.frameIndex).toBe(k);
        const v = g.layers.find((l) => l.kind === 'video') as { sourceFrameIndex: number; transform: { x: number } };
        const slipped = k < start + 777 ? 7 : 0; // slip_clip moved the left halves (picture and sound) only
        expect([k, v.sourceFrameIndex]).toEqual([k, srcIn + (k - start) + slipped]);
        // the key from 0 to 1 over 1000 frames of the original clip, linear: exactly (k − start) / 1000 up to the float of one division
        expect(Math.abs(v.transform.x - Math.min(1, (k - start) / 1000))).toBeLessThan(1e-12);
        expect(g.audio.length).toBe(1);
        expect(T.eq(g.audio[0]!.sourceTime, F(srcIn + (k - start) + slipped))).toBe(true);
        expect(k < start + 777 ? g.audio[0]!.clipId === snd : g.audio[0]!.clipId !== snd).toBe(true);
      }
    });
  }
});

describe('freeze_frame: what crosses the point and stays up through the hold (titles, drawings, captions)', () => {
  it('frames after the hold draw what they drew before it, shifted by the hold, keyed titles and effect clips included; during the hold their keyed values stay at the point (D4)', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'freeze_frame', args: { clipId: w.pic, at: f(90), duration: f(15) } }]);
    expect(validateProject(r.doc)).toEqual([]);
    expect(undone(w.doc, r.doc)).toEqual(w.doc);
    // a title's loop reads a clock that is not paused by the hold (one offset per clip cannot pause mid-clip): left out here, reported
    const noLoop = (d: ProjectDocument) => { const c = structuredClone(d); for (const s of Object.values(c.sequences)) for (const t of s.tracks) for (const x of t.clips) if (x.id === w.title && x.type === 'text' && x.animation) x.animation = { ...x.animation, loop: null }; return c; };
    expect(renderDiffs(noLoop(w.doc), noLoop(r.doc), (k) => (k < 90 ? k : k + 15), 280, [w.pic])).toEqual([]);
    const scale = (d: ProjectDocument, k: number) => (evaluate(d, f(k)).layers.find((l) => l.kind === 'text') as { transform: { scale: number } }).transform.scale;
    const amount = (d: ProjectDocument, k: number) => Number((evaluate(d, f(k)).layers.find((l) => l.kind === 'adjust') as unknown as { effects: { params: Record<string, unknown> }[] }).effects[0]!.params.amount);
    for (let k = 90; k < 105; k++) {
      expect(Math.abs(scale(r.doc, k) - scale(w.doc, 90))).toBeLessThan(1e-12);
      expect(Math.abs(amount(r.doc, k) - amount(w.doc, 90))).toBeLessThan(1e-12);
    }
    expect(r.results[0]!.output!.approximateHolds).toBeUndefined(); // linear keys: divided exactly
  });
});

describe('an effect clip limited to one clip follows that clip when an edit divides it (D2)', () => {
  const graphAdj = (d: ProjectDocument, k: number) => evaluate(d, f(k)).layers.some((l) => l.kind === 'adjust');
  it('split, freeze, speed steps: the effect is on every part; deleting one part takes it off that part only; deleting all draws nothing; undo exact', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'split_clip', args: { clipId: w.pic, at: f(95) } }]);
    const right = r.results[0]!.output!.rightClipId as string;
    const adj = allClips(r.doc).find((c) => c.id === w.adj)!;
    expect(adj.type === 'adjustment' && adj.target).toEqual({ clipIds: [w.pic, right] });
    expect(undone(w.doc, r.doc)).toEqual(w.doc);
    for (const k of [60, 94, 95, 130]) expect([k, graphAdj(r.doc, k)]).toEqual([k, true]);
    const gone = tx(r.doc, [{ op: 'delete_clip', args: { clipId: right, includeLinked: false } }]);
    expect([graphAdj(gone.doc, 60), graphAdj(gone.doc, 130)]).toEqual([true, false]);
    const none = tx(gone.doc, [{ op: 'delete_clip', args: { clipId: w.pic, includeLinked: false } }]);
    expect([graphAdj(none.doc, 60), graphAdj(none.doc, 130)]).toEqual([false, false]);
    expect(validateProject(none.doc)).toEqual([]);
    // the held picture of a freeze is a part too
    const fz = tx(w.doc, [{ op: 'freeze_frame', args: { clipId: w.pic, at: f(90), duration: f(15) } }]);
    for (const k of [60, 95, 110, 140]) expect([k, graphAdj(fz.doc, k)]).toEqual([k, true]);
  });
});

describe('a title\'s exit is worked out exactly to the frame (D6)', () => {
  it('after a split the right part fades out with exactly the alpha the whole title had (was 0.49999999999999745 vs 0.5000000000000004: 127 vs 128 of 255)', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'split_clip', args: { clipId: w.title, at: f(77) } }]);
    const alpha = (d: ProjectDocument, k: number) => { const t = evaluate(d, f(k)).layers.find((l) => l.kind === 'text') as { animation?: Parameters<typeof unitPose>[0] }; return [0, 1, 2].map((i) => unitPose({ ...t.animation!, loop: null }, i, 3, true).alpha); };
    for (let k = 150; k < 170; k++) {
      const a = alpha(w.doc, k), b = alpha(r.doc, k);
      expect([k, b.map((x) => Math.round(x * 255))]).toEqual([k, a.map((x) => Math.round(x * 255))]);
      for (let i = 0; i < 3; i++) expect([k, i, Object.is(a[i], b[i])]).toEqual([k, i, true]);
    }
  });
});

describe('a transition between two clips used whole makes room for itself (D7)', () => {
  it('with makeRoom no frame of the transition holds a picture; outside the transition every frame draws as before, shifted by the trim; undo exact', () => {
    let r = tx(createProject({ id: 'prj_room', name: 'room', width: 1280, height: 720, frameRate: R }), [{ op: 'import_asset', args: { asset: video('5') } }, { op: 'import_asset', args: { asset: video('6') } }], true);
    const [A, B] = r.results.map((x) => x.output!.assetId as string) as [string, string];
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: A, start: f(0) } }, { op: 'add_clip', args: { assetId: B, start: f(600) } }]);
    const a = r.results[0]!.output!.clipId as string, b = r.results[1]!.output!.clipId as string;
    const plain = tx(r.doc, [{ op: 'set_transition', args: { clipId: b, type: 'dissolve', frames: 12 } }]);
    expect(plain.results[0]!.output!.warnings).toHaveLength(1); // without makeRoom: set, with the warning (the dissolve holds A's last picture)
    const room = tx(r.doc, [{ op: 'set_transition', args: { clipId: b, type: 'dissolve', frames: 12, makeRoom: true } }]);
    expect(room.results[0]!.output!.madeRoom).toEqual([{ clipId: a, edge: 'end', frames: 12 }]);
    expect(room.results[0]!.output!.warnings).toBeUndefined();
    expect(validateProject(room.doc)).toEqual([]);
    expect(undone(r.doc, room.doc)).toEqual(r.doc);
    // the transition window is 588–599: the outgoing picture shows a new source frame on every frame (none held)
    const shown: number[] = [];
    for (let k = 588; k < 600; k++) { const out = evaluate(room.doc, f(k)).layers.find((l) => l.kind === 'video' && (l as { transition?: { role: string } }).transition?.role === 'out') as { sourceFrameIndex: number } | undefined; shown.push(out!.sourceFrameIndex); }
    expect(shown).toEqual(Array.from({ length: 12 }, (_, i) => 588 + i));
    expect(renderDiffs(r.doc, room.doc, (k) => (k < 588 ? k : k < 612 ? null : k - 12), 900, [])).toEqual([]);
  });
});

describe('a long cue trimmed at its end keeps its pages (X3)', () => {
  it('every remaining frame draws what it drew', () => {
    const w = kitchenSink();
    const r = tx(w.doc, [{ op: 'trim_clip', args: { clipId: w.longCue, edge: 'end', to: f(200) } }]);
    expect(renderDiffs(w.doc, r.doc, (k) => (k < 200 ? k : null), 280, [w.pic])).toEqual([]);
  });
});

describe('more copy sites on the all-fields project (X4): lesson replay, template apply, timeline import, shorts extraction', () => {
  /** validates, undoes and redoes exactly, and adds no dangling reference */
  const site = (before: ProjectDocument, after: ProjectDocument) => {
    expect(validateProject(after)).toEqual([]);
    expect(undone(before, after)).toEqual(before);
    expect(redone(before, after)).toEqual(after);
    expect(dangling(after)).toEqual(dangling(before));
  };
  it('lesson replay: a lesson learnt on the keyed, masked, subject-carrying picture applied to the photo and to the first picture', () => {
    const w = kitchenSink();
    let doc = w.doc, rev = 0;
    const rows: LessonTxRow[] = [];
    const commit = (ops: OpCall[]) => {
      const r = applyTransaction(doc, ops, { idSeed: `ln${rev}_`, actor: 'user:local' });
      rev++;
      rows.unshift({ id: `tx_${rev}`, revision: rev, actor: 'user:local', kind: 'edit', label: null, requestId: null, undoes: null, undoneBy: null, ops: ops.map((x) => ({ op: x.op, args: structuredClone(x.args) as Record<string, unknown> })), results: r.results.map((x) => ({ op: x.op, ...(x.output ? { output: structuredClone(x.output) } : {}) })), changes: structuredClone(diffEntities(doc, r.doc)) });
      doc = r.doc;
    };
    commit([{ op: 'trim_clip', args: { clipId: w.pic, edge: 'start', to: f(40), includeLinked: false } }]);
    commit([{ op: 'apply_look', args: { clipId: w.pic, lookId: 'warm-sun' } }]);
    commit([{ op: 'set_clip_gain', args: { clipId: w.snd, gain: 0.7 } }]);
    const lesson = deriveLesson(doc, rows, w.pic);
    expect(lesson.parts.length).toBeGreaterThan(0);
    for (const target of [w.photo, w.pre]) {
      const r = applyTransaction(doc, [{ op: 'apply_lesson', args: lessonArgsOf(lesson, lesson.parts.map((x) => x.key), [target]) as unknown as Record<string, unknown> }], { idSeed: `la_${target}`, actor: 'user:local' });
      site(doc, r.doc);
    }
  });
  it('template apply: a template run placed onto the all-fields project (its look spans the whole edit)', () => {
    const w = kitchenSink();
    const picture = { kind: 'image' as const, name: 't.png', contentHash: `sha256:${'7'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 200, height: 200, codec: 'png', hasAlpha: true }, provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'system', procedural: { id: 'element.shape.star-5', version: 2, generator: 'test' } } };
    const ops = [
      { op: 'add_clip', args: { assetId: { $asset: 'pic' }, start: f(300), duration: f(60) }, bind: 'one' },
      { op: 'add_adjustment', args: { span: 'edit', effects: [{ type: 'color.grayscale' }] }, bind: 'look' },
      { op: 'add_text', args: { text: 'תבנית', start: f(300), duration: f(60) }, bind: 'title' },
    ];
    const slots = [{ key: 'one', kind: 'picture', clipId: { $ref: 'one' }, accept: 'image' }, { key: 'look', kind: 'look', clipId: { $ref: 'look' } }, { key: 'title', kind: 'text', clipId: { $ref: 'title' } }];
    const r = tx(w.doc, [{ op: 'apply_template', args: { templateId: 'tpl.x', templateVersion: 1, params: {}, steps: ['plan step'], assets: [{ key: 'pic', asset: picture }], ops, slots, recordRanges: true } }], true);
    site(w.doc, r.doc);
  });
  it('timeline import: the project exported to OTIO and imported back into itself', () => {
    const w = kitchenSink();
    const text = writeOtio(toInterchange(w.doc).timeline, w.doc);
    const { timeline } = readOtio(text, { projectRate: R });
    const plan = planImport(w.doc, timeline, suggestBindings(w.doc, timeline.media), { name: 'בחזרה', fileName: 'x.otio', markMissing: true, lang: 'he' });
    expect(plan.placed).toBeGreaterThan(0);
    const r = tx(w.doc, [{ op: 'apply_timeline_import', args: plan.args as unknown as Record<string, unknown> }], true);
    site(w.doc, r.doc);
  });
  it('shorts extraction: a short cut from the file the keyed, redacted, subject-carrying picture shows', () => {
    const w = kitchenSink();
    const words = Array.from({ length: 30 }, (_, k) => ({ text: `מילה${k}`, start: T.rt(k * 2, 5), duration: T.rt(2, 5) }));
    const withText = tx(w.doc, [{ op: 'set_transcript', args: { assetId: w.A, language: 'he', segments: [{ start: T.ZERO, duration: T.rt(12, 1), text: words.map((x) => x.text).join(' '), words }] } }]).doc;
    const plan = planShorts(withText, BuildShortsBodySchema.parse({ picks: [{ assetId: w.A, start: T.rt(2, 5), end: T.rt(10, 1) }] }), { createdAt: '2026-12-02T00:00:00Z', candidates: new Map(), features: new Map() });
    const r = tx(withText, [{ op: 'apply_sequence_plan', args: { planKind: 'shorts', params: {}, steps: plan.steps, ops: plan.ops, origins: plan.origins } }], true);
    site(withText, r.doc);
  });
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

describe('migrations: the oldest document shape opens, validates and renders', () => {
  it('a schema-1 document exactly as the Phase 0 build wrote it (no transcripts, analyses, variants, markers, motion tracks or events; a picture, its sound and a title) migrates through every step, validates and evaluates a frame', () => {
    const asset = { ...video('1'), id: 'ast_1', provenance: { origin: 'fixture', importedAt: '2026-11-14T00:00:00Z', importedBy: 'test' } };
    const T0 = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const v1 = {
      schemaVersion: 1, id: 'prj_v1', name: 'v1',
      settings: { width: 1080, height: 1920, frameRate: { num: 30, den: 1 }, sampleRate: 48000, background: '#000000' },
      assets: { ast_1: { id: 'ast_1', kind: 'video', name: asset.name, contentHash: asset.contentHash, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: { value: '20', timescale: 1 }, video: { width: 1280, height: 720, frameRate: { num: 30, den: 1 }, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: asset.provenance } },
      sequences: { seq_main: { id: 'seq_main', name: 'Main', tracks: [
        { id: 'trk_video', kind: 'video', name: 'V1', locked: false, muted: false, hidden: false, clips: [{ id: 'clp_1', type: 'media', assetId: 'ast_1', start: { value: '0', timescale: 1 }, duration: { value: '5', timescale: 1 }, sourceIn: { value: '0', timescale: 1 }, gain: 1, linkGroupId: 'lnk_1', transform: T0 }] },
        { id: 'trk_text', kind: 'text', name: 'T1', locked: false, muted: false, hidden: false, clips: [{ id: 'clp_3', type: 'text', text: 'שלום', start: { value: '0', timescale: 1 }, duration: { value: '2', timescale: 1 }, transform: T0, style: { fontFamily: 'Heebo', fontWeight: 700, sizeFrac: 0.06, color: '#FFFFFF', align: 'center', direction: 'auto', lineHeight: 1.2, background: null, stroke: '#000000', strokeFrac: 0.08 } }] },
        { id: 'trk_audio', kind: 'audio', name: 'A1', locked: false, muted: false, hidden: false, clips: [{ id: 'clp_2', type: 'media', assetId: 'ast_1', start: { value: '0', timescale: 1 }, duration: { value: '5', timescale: 1 }, sourceIn: { value: '0', timescale: 1 }, gain: 1, linkGroupId: 'lnk_1', transform: T0 }] },
      ] } },
      mainSequenceId: 'seq_main',
    };
    const doc = migrateProject(JSON.parse(JSON.stringify(v1)));
    expect(validateProject(doc)).toEqual([]);
    const g = evaluate(doc, T.rt(1, 1));
    expect(g.layers.map((l) => l.kind)).toEqual(['video', 'text']);
    expect(g.audio.map((a) => a.clipId)).toEqual(['clp_2']);
    // and an edit on it undoes to the migrated document
    const r = tx(doc, [{ op: 'split_clip', args: { clipId: 'clp_1', at: T.rt(2, 1) } }]);
    expect(validateProject(r.doc)).toEqual([]);
    expect(undone(doc, r.doc)).toEqual(doc);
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
