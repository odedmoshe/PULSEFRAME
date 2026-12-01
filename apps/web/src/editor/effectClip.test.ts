/**
 * The «+» of an effect, by default (owner report 2026-12-01 evening): an effect clip on its own lane at the playhead, 3 s long,
 * cut to the end of the film, or over the marked in–out range; on a free effects lane or a new one; the effects an adjustment
 * layer cannot carry go on the stretch of the clip under the playhead (cut there), never on the whole clip.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, validateProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { effectClipFrames, effectClipPlan } from './commands.ts';
import { softFadeOps, softFades } from './effectClip.logic.ts';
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
