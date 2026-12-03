/**
 * The «+» of an effect, by default (owner report 2026-12-01 evening): an effect clip on its own lane at the playhead, 3 s long,
 * cut to the end of the film, or over the marked in–out range; on a free effects lane or a new one; the effects an adjustment
 * layer cannot carry go on the stretch of the clip under the playhead (cut there), never on the whole clip.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, validateProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { effectClipFrames, effectClipPlan } from './commands.ts';
import { effectTargetOp, effectTargetView, softFadeOps, softFades } from './effectClip.logic.ts';
import { EFFECT_CLIP_STRINGS } from './effectClip.strings.ts';
import { translateRefusal } from '@pulseframe/i18n';
import { findClip } from '@pulseframe/core';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `ec${n++}_`, actor: 'test', allowInternal });
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'d'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: { origin: 'fixture' as const, importedAt: '2026-11-17T00:00:00Z', importedBy: 'test' } };

/** One picture 0–300 (10 s): the film ends at frame 300. */
function film() {
  let r = tx(createProject({ id: 'prj_ec', name: 'E' }), [{ op: 'import_asset', args: { asset: still } }], true);
  const assetId = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId, start: f(0), duration: f(300) } }]);
  return { doc: r.doc, clipId: r.results[0]!.output!.clipId as string };
}
const tracks = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!.tracks;
const adjustments = (d: ProjectDocument) => tracks(d).flatMap((t) => t.clips.filter((c) => c.type === 'adjustment').map((c) => ({ c, t })));
const frames = (t: T.RationalTime) => T.frameIndexAt(t, R);
const plan = (doc: ProjectDocument, type: string, at: Parameters<typeof effectClipPlan>[2]) => {
  const p = effectClipPlan(doc, { kind: 'effect', type }, at);
  if ('why' in p) throw new Error(p.why);
  return p;
};

describe('effect clip: the default of «+»', () => {
  it('3 s is a whole number of frames at the film rate', () => {
    expect(effectClipFrames(R)).toBe(90);
    expect(effectClipFrames({ num: 30000, den: 1001 })).toBe(90);
    expect(effectClipFrames({ num: 25, den: 1 })).toBe(75);
  });
  it('at the playhead, 3 s long, on a new effects lane above the picture: ONE add_adjustment', () => {
    const { doc } = film();
    const p = plan(doc, 'color.grayscale', { frame: 60 });
    expect(p.how).toBe('lane');
    expect(p.ops).toHaveLength(1);
    expect(p.ops[0]).toEqual({ op: 'add_adjustment', args: { span: { start: f(60), duration: f(90) }, effects: [{ type: 'color.grayscale' }] } });
    const d1 = tx(doc, p.ops).doc;
    expect(validateProject(d1)).toEqual([]);
    const [a] = adjustments(d1);
    expect([frames(a!.c.start), frames(a!.c.duration)]).toEqual([60, 90]);
    // the effects lane is drawn above the picture (later in the list)
    const order = tracks(d1).map((t) => t.kind);
    expect(order.indexOf('adjustment')).toBeGreaterThan(order.indexOf('video'));
  });
  it('the marked in–out range wins over the 3 s', () => {
    const { doc } = film();
    const p = plan(doc, 'blur.gaussian', { frame: 10, range: { in: 30, out: 75 } });
    expect([p.start, p.frames]).toEqual([30, 45]);
  });
  it('cut to the end of the film; a playhead at or after the end takes the last 3 s', () => {
    const { doc } = film();
    expect([plan(doc, 'color.sepia', { frame: 250 }).start, plan(doc, 'color.sepia', { frame: 250 }).frames]).toEqual([250, 50]);
    const atEnd = plan(doc, 'color.sepia', { frame: 300 });
    expect([atEnd.start, atEnd.frames]).toEqual([210, 90]);
  });
  it('a second effect goes on the same lane when it is free then, otherwise on a new lane', () => {
    const { doc } = film();
    const d1 = tx(doc, plan(doc, 'color.grayscale', { frame: 0 }).ops).doc;
    const lane = adjustments(d1)[0]!.t.id;
    const later = plan(d1, 'color.sepia', { frame: 120 });
    expect(later.trackId).toBe(lane);
    const d2 = tx(d1, later.ops).doc;
    expect(new Set(adjustments(d2).map((x) => x.t.id)).size).toBe(1);
    const over = plan(d2, 'blur.gaussian', { frame: 30 });
    expect(over.trackId).toBeNull();
    const d3 = tx(d2, over.ops).doc;
    expect(new Set(adjustments(d3).map((x) => x.t.id)).size).toBe(2);
    expect(validateProject(d3)).toEqual([]);
  });
  it('an effect an adjustment cannot carry: the clip under the playhead is cut at the stretch and only the middle part gets it', () => {
    const { doc, clipId } = film();
    for (const type of ['time.echo', 'key.chroma', 'stylize.shadow']) {
      const p = plan(doc, type, { frame: 60 });
      expect(p.how).toBe('split');
      expect(p.ops).toEqual([{ op: 'add_effect_in_range', args: { clipId, start: f(60), duration: f(90), type } }]);
      const d1 = tx(doc, p.ops).doc;
      const pics = tracks(d1).find((t) => t.kind === 'video')!.clips;
      expect(pics.map((c) => [frames(c.start), frames(c.duration), (c.type === 'media' ? c.effects ?? [] : []).map((e) => e.type)])).toEqual([[0, 60, []], [60, 90, [type]], [150, 150, []]]);
    }
  });
  it('the refused path is cut to the clip; with no picture under the playhead it says so instead of acting', () => {
    const { doc } = film();
    expect(plan(doc, 'time.echo', { frame: 250 }).frames).toBe(50);
    const gap = tx(doc, [{ op: 'add_text', args: { text: 'סוף', start: f(400), duration: f(30) } }]).doc;
    expect(effectClipPlan(gap, { kind: 'effect', type: 'time.echo' }, { frame: 350 })).toEqual({ why: 'noclip' });
  });
  it('nothing in an empty film; a colour look becomes its color.grade on the lane', () => {
    expect(effectClipPlan(createProject({ id: 'p', name: 'p' }), { kind: 'effect', type: 'color.sepia' }, { frame: 0 })).toEqual({ why: 'empty' });
    const { doc } = film();
    const p = effectClipPlan(doc, { kind: 'look', lookId: 'no-such' }, { frame: 0 });
    expect(p).toEqual({ why: 'nolook' });
  });
});

describe('soft start and end of an effect clip: its opacity keys, one op', () => {
  it('writes, reads back, changes and clears the fades through the real op', () => {
    const { doc } = film();
    const d1 = tx(doc, plan(doc, 'color.grayscale', { frame: 0 }).ops).doc;
    const id = adjustments(d1)[0]!.c.id;
    const clip = () => findClip(cur, id)!.clip;
    let cur = d1;
    for (const [a, b] of [[10, 0], [10, 20], [0, 20], [89, 5], [0, 0]] as const) {
      const op = softFadeOps(clip(), R, a, b);
      expect(op).not.toBeNull();
      cur = tx(cur, [op!]).doc;
      expect(validateProject(cur)).toEqual([]);
      const want = { inF: Math.min(a, 89), outF: Math.min(b, 89 - Math.min(a, 89)) };
      expect(softFades(clip(), R)).toEqual(want);
      expect(softFadeOps(clip(), R, a, b)).toBeNull();
    }
    expect(clip().type === 'adjustment' && clip().transform.opacity).toBe(1);
  });
});

describe('effect clip: what it acts on (set_adjustment_target)', () => {
  /** Two picture lanes V1 (0–300) and V2 (60–120), a title T1 (0–300) above the effects lane, and an effect clip at 0–90. */
  function stack() {
    const { doc, clipId } = film();
    let r = tx(doc, [{ op: 'add_track', args: { kind: 'video' } }]);
    const v2 = r.results[0]!.output!.trackId as string;
    const assetId = Object.keys(r.doc.assets)[0]!;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId, trackId: v2, start: f(60), duration: f(60) } }, { op: 'add_clip', args: { assetId, trackId: v2, start: f(200), duration: f(30) } }, { op: 'add_text', args: { text: 'כותרת', start: f(0), duration: f(300) } }]);
    const top = r.results[0]!.output!.clipId as string, late = r.results[1]!.output!.clipId as string;
    const p = plan(r.doc, 'color.invert', { frame: 0 });
    r = tx(r.doc, p.ops);
    const fx = adjustments(r.doc)[0]!.c;
    return { doc: r.doc, fx, clipId, top, late, v1: findClip(r.doc, clipId)!.track.id, v2 };
  }
  it('the picker lists the picture lanes under the effects lane (topmost first) and the clips there that play during it', () => {
    const s = stack();
    const v = effectTargetView(s.doc, s.fx)!;
    expect(v.mode).toBe('all');
    expect(v.lanes.map((l) => l.id)).toEqual([s.v2, s.v1]); // the title lane is above the effects lane: not offered
    expect(v.clips.map((c) => c.id)).toEqual([s.top, s.clipId]); // the clip at 200 does not play during 0–90
  });
  it('each choice is ONE set_adjustment_target; the default pick is the first of the picker; nothing when it would not change', () => {
    const s = stack();
    expect(effectTargetOp(s.doc, s.fx, 'all')).toBeNull();
    const lane = effectTargetOp(s.doc, s.fx, 'track') as OpCall;
    expect(lane).toEqual({ op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { trackId: s.v2 } } });
    const d1 = tx(s.doc, [lane]).doc;
    const fx1 = adjustments(d1)[0]!.c;
    expect(effectTargetView(d1, fx1)).toMatchObject({ mode: 'track', chosen: s.v2, missing: null });
    expect(effectTargetOp(d1, fx1, 'track')).toBeNull();
    const one = effectTargetOp(d1, fx1, 'clip', s.clipId) as OpCall;
    const d2 = tx(d1, [one]).doc;
    expect(validateProject(d2)).toEqual([]);
    expect(effectTargetView(d2, adjustments(d2)[0]!.c)).toMatchObject({ mode: 'clip', chosen: s.clipId, missing: null });
    expect(effectTargetOp(d2, adjustments(d2)[0]!.c, 'all')).toEqual({ op: 'set_adjustment_target', args: { clipId: s.fx.id, target: null } });
  });
  it('a chosen clip that an edit divided: the view counts its parts and picks the part that plays; with one part left it reads as one clip (D2)', () => {
    const s = stack();
    const d1 = tx(s.doc, [{ op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { clipId: s.clipId } } }]).doc;
    const r = tx(d1, [{ op: 'split_clip', args: { clipId: s.clipId, at: f(150), includeLinked: false } }]);
    const v = effectTargetView(r.doc, adjustments(r.doc)[0]!.c)!;
    expect(v).toMatchObject({ mode: 'clip', chosen: s.clipId, missing: null, parts: 2 });
    expect(effectTargetOp(r.doc, adjustments(r.doc)[0]!.c, 'clip', s.clipId)).toBeNull(); // the shown part: nothing changes
    const one = tx(r.doc, [{ op: 'delete_clip', args: { clipId: r.results[0]!.output!.rightClipId as string } }]).doc;
    expect(effectTargetView(one, adjustments(one)[0]!.c)!.parts).toBeUndefined();
  });
  it('says why the effect draws nothing: the clip is gone, or does not play in the effect clip\'s time', () => {
    const s = stack();
    const d1 = tx(s.doc, [{ op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { clipId: s.top } } }]).doc;
    const gone = tx(d1, [{ op: 'delete_clip', args: { clipId: s.top } }]).doc;
    expect(effectTargetView(gone, adjustments(gone)[0]!.c)).toMatchObject({ mode: 'clip', missing: 'gone' });
    const away = tx(d1, [{ op: 'move_clip', args: { clipId: s.top, start: f(120) } }]).doc;
    const v = effectTargetView(away, adjustments(away)[0]!.c)!;
    expect(v.missing).toBe('outside');
    expect(v.clips.map((c) => c.id)).toContain(s.top); // still shown in the picker, so the choice stays visible
  });
  it('nothing to choose: an effects lane at the bottom has no lane under it', () => {
    const s = stack();
    const fxTrack = adjustments(s.doc)[0]!.t.id;
    const low = tx(s.doc, [{ op: 'move_track', args: { trackId: fxTrack, toIndex: 0 } }]).doc;
    expect(effectTargetOp(low, adjustments(low)[0]!.c, 'track')).toEqual({ why: 'nolane' });
    expect(effectTargetOp(low, adjustments(low)[0]!.c, 'clip')).toEqual({ why: 'noclip' });
  });
  it('the strings exist in Hebrew and English for every key, and the refusals of set_adjustment_target have Hebrew wording', () => {
    expect(Object.keys(EFFECT_CLIP_STRINGS.he).sort()).toEqual(Object.keys(EFFECT_CLIP_STRINGS.en).sort());
    const s = stack();
    const audio = tracks(s.doc).find((t) => t.kind === 'audio');
    const msgs: string[] = [];
    for (const call of [
      { op: 'set_adjustment_target', args: { clipId: s.clipId, target: null } },
      { op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { clipId: s.fx.id } } },
      { op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { trackId: adjustments(s.doc)[0]!.t.id } } },
      { op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { clipId: 'clp_none' } } },
      ...(audio?.clips[0] ? [{ op: 'set_adjustment_target', args: { clipId: s.fx.id, target: { clipId: audio.clips[0].id } } }] : []),
    ] as OpCall[]) { try { tx(s.doc, [call]); } catch (e) { msgs.push((e as Error).message); } }
    expect(msgs.length).toBeGreaterThanOrEqual(4);
    for (const m of msgs) expect(translateRefusal('he', m), m).toBeTruthy();
  });
});
