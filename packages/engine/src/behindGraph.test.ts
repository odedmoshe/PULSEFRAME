/**
 * «מאחורי הדמות» — the graph: resolveSubject, markBehind, describeMoment, the evaluate wiring (W1 owns this file; behind-w1.md). Each test is named after a check of the plan as corrected by
 * the verifier (behind-plan.md §6, behind-verify.md C5, C6, C7, C15). Synthetic documents built through the operations (core subject.testFixture.ts); nothing is decoded or drawn.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { lossFlags, ST, subjectPlacement, subjectPolygon, type MotionTrack, type OpCall, type ProjectDocument, type Subject } from '@pulseframe/core';
import { behindSetup, clipOf, f, tx } from '../../core/src/subject.testFixture.ts';
import { BEHIND_GRAPH_BUILT, resolveSubject } from './behind.ts';
import { describeMoment, evaluate, type ImageLayer, type Layer, type RenderGraph, type TextLayer, type VideoLayer } from './evaluate.ts';
import { frameKey } from './frameKey.ts';
import { ctxFor } from './frameKey.testDocs.ts';

const R30 = { num: 30, den: 1 };
const at = (doc: ProjectDocument, k: number) => evaluate(doc, T.frameTime(k, R30));
const rect = (x = 0, y = 0, width = 0.2, height = 0.4, motionTrackId: string | null = null, feather = 0) => ({ source: 'shape' as const, shape: 'rect' as const, x, y, width, height, motionTrackId, feather });
const subj = (clipId: string, subject: ReturnType<typeof rect> | Record<string, unknown> | null): OpCall => ({ op: 'set_clip_subject', args: { clipId, subject } });
const behind = (clipIds: string[], on = true): OpCall => ({ op: 'set_clip_behind', args: { clipIds, behind: on } });
const run = (doc: ProjectDocument, ops: OpCall[], internal = false) => tx(doc, ops, internal).doc;
/** Measured samples after the manual seed at frame 0 of a track: x moves 10 units a frame, every sample tracked (region: s grows 1 a frame). */
const attach = (mtk: string, n: number, region = false): OpCall => ({ op: 'attach_motion_track', args: { motionTrackId: mtk, from: 1, x: Array.from({ length: n }, (_, k) => 5000 + 10 * (k + 1)), y: Array.from({ length: n }, () => 4000), ...(region ? { s: Array.from({ length: n }, (_, k) => 1000 + (k + 1)) } : {}), q: Array.from({ length: n }, () => 90), st: Array.from({ length: n }, () => ST.tracked), method: 'test', params: {}, createdAt: 'test' } });
const layerOf = <L extends Layer>(g: RenderGraph, clipId: string) => g.layers.find((l) => 'clipId' in l && l.clipId === clipId) as L | undefined;
const titleOf = (g: RenderGraph, id: string) => layerOf<TextLayer>(g, id)!;
const idx = (g: RenderGraph, id: string) => g.layers.findIndex((l) => 'clipId' in l && l.clipId === id);
/** Runs of equal values: [value, length][] */
const runsOf = (xs: boolean[]) => xs.reduce<[boolean, number][]>((r, v) => { const last = r.at(-1); if (last && last[0] === v) last[1]++; else r.push([v, 1]); return r; }, []);

it('the graph is built (BEHIND_GRAPH_BUILT)', () => expect(BEHIND_GRAPH_BUILT).toBe(true));

describe('W1 — the graph (behind.ts resolveSubject, markBehind; evaluate.ts barePicture, describeMoment)', () => {
  it('resolveSubject: fixed as stored; a point track moves it, a region track also scales it; nothing rotates (subjectPlacement)', () => {
    const s = behindSetup();
    let doc = run(s.doc, [attach(s.mtA, 200), attach(s.mtB, 200, true)], true);
    doc = run(doc, [subj(s.stillClip, rect(0.1, -0.1)), subj(s.pic, rect(0.05, 0, 0.2, 0.4, s.mtA)), subj(s.picB, { source: 'shape', shape: 'polygon', points: [[0, -0.1], [0.1, 0.1], [-0.1, 0.1]], motionTrackId: s.mtB, feather: 0.004 }),
      { op: 'set_clip_transform', args: { clipId: s.pic, transform: { rotation: 30, scale: 1.3 } } }]);
    for (const k of [0, 7, 33, 59]) {
      const g = at(doc, k);
      const still = layerOf<ImageLayer>(g, s.stillClip)!.subject!;
      expect(still).toEqual({ v: 1, shape: 'rect', polygon: subjectPolygon('rect', { x: 0.1, y: -0.1, width: 0.2, height: 0.4 }), feather: 0, state: 'fixed', active: true, sourceFrame: 0 });
      const a = layerOf<VideoLayer>(g, s.pic)!.subject!;
      const u = (5000 + 10 * k) / 10000 - 0.5, v = (k === 0 ? 5000 : 4000) / 10000 - 0.5;
      expect(a.sourceFrame).toBe(k);
      expect(a.state).toBe(k === 0 ? 'manual' : 'tracked');
      expect(a.active).toBe(true);
      // moved by the sample, never turned by the clip's 30° (layer units); a rectangle stays axis-aligned
      const want = [[u + 0.05 - 0.1, v - 0.2], [u + 0.05 + 0.1, v - 0.2], [u + 0.05 + 0.1, v + 0.2], [u + 0.05 - 0.1, v + 0.2]];
      a.polygon.forEach((p, i) => { expect(p[0]).toBeCloseTo(want[i]![0]!, 12); expect(p[1]).toBeCloseTo(want[i]![1]!, 12); });
      const b = layerOf<VideoLayer>(g, s.picB)!.subject!;
      const kk = (1000 + k) / 1000;
      expect(b.feather).toBe(0.004);
      b.polygon.forEach((p, i) => { const w = [[u, v - kk * 0.1], [u + kk * 0.1, v + kk * 0.1], [u - kk * 0.1, v + kk * 0.1]][i]!; expect(p[0]).toBeCloseTo(w[0]!, 12); expect(p[1]).toBeCloseTo(w[1]!, 12); });
      // the evaluator's subject is exactly the contract's geometry at that frame
      const t = doc.motionTracks[s.mtB]!;
      expect(b.polygon).toEqual(subjectPolygon('polygon', subjectPlacement(clipOf(doc, s.picB).subject as Subject, t, { x: t.x[k]!, y: t.y[k]!, s: t.s![k]!, q: t.q[k]!, st: t.st[k]!, outside: false })));
    }
  });

  it('C5: a track with a markLost span: the subject is inactive there (lossFlags weakIsLost=false), active elsewhere, no active or inactive run shorter than H+1 source frames; outside the track inactive', () => {
    const s = behindSetup();
    // outside: the track is one sample at frame 0
    let doc = run(s.doc, [subj(s.pic, rect(0, 0, 0.2, 0.2, s.mtA))]);
    // frame 0 is the manual seed, but one good frame alone is shorter than H+1: the closing filter flags it too
    expect(lossFlags(doc.motionTracks[s.mtA]!, 30, false)[0]).toBe(1);
    expect(layerOf<VideoLayer>(at(doc, 0), s.pic)!.subject).toMatchObject({ active: false, state: 'manual', polygon: [] });
    expect(layerOf<VideoLayer>(at(doc, 5), s.pic)!.subject).toEqual({ v: 1, shape: 'rect', polygon: [], feather: 0, state: 'outside', active: false, sourceFrame: 5 });
    // a lost stretch, a short lost blip and a weak stretch (weak is NOT lost)
    doc = run(doc, [attach(s.mtA, 239)], true);
    doc = run(doc, [{ op: 'edit_motion_track', args: { motionTrackId: s.mtA, markLost: { from: 40, to: 60 } } }, { op: 'edit_motion_track', args: { motionTrackId: s.mtA, markLost: { from: 80, to: 81 } } }]);
    const t = doc.motionTracks[s.mtA]!;
    const weak: MotionTrack = { ...t, st: t.st.map((v, i) => (i >= 95 && i < 110 ? ST.weak : v)) };
    doc = { ...doc, motionTracks: { ...doc.motionTracks, [s.mtA]: weak } };
    const flags = lossFlags(weak, 30, false);
    const active = Array.from({ length: 120 }, (_, k) => layerOf<VideoLayer>(at(doc, k), s.pic)!.subject!);
    active.forEach((sub, k) => { expect(sub.active).toBe(flags[k] !== 1); expect(sub.polygon.length).toBe(sub.active ? 4 : 0); });
    expect(active.slice(40, 61).every((x) => !x.active)).toBe(true);
    expect(active.slice(95, 110).every((x) => x.active && x.state === 'weak')).toBe(true);
    const H = Math.ceil(30 / 3);
    const runs = runsOf(active.map((x) => x.active));
    expect(runs.length).toBeGreaterThan(1);
    for (const [, n] of runs.slice(1, -1)) expect(n).toBeGreaterThanOrEqual(H + 1);
  });

  it('C7: a ramp at a transition keeps the shown frame\'s subject (evaluate end to end, not only withPictureOf)', () => {
    const s = behindSetup();
    let doc = run(s.doc, [attach(s.mtA, 239)], true);
    doc = run(doc, [subj(s.pic, rect(0, 0, 0.2, 0.2, s.mtA)), { op: 'split_clip', args: { clipId: s.pic, at: f(60) } }]);
    const second = doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.id === s.V1)!.clips.find((c) => c.id !== s.pic)!.id;
    doc = run(doc, [{ op: 'set_transition', args: { clipId: second, type: 'dissolve', frames: 10 } }, { op: 'set_transition_options', args: { clipId: second, velocity: 3 } }]);
    let shifted = 0;
    for (let k = 60; k < 70; k++) {
      const g = at(doc, k);
      for (const id of [s.pic, second]) {
        const l = layerOf<VideoLayer>(g, id)!;
        expect(l.transition).toBeDefined();
        if (l.sourceFrameIndex !== k) shifted++;
        expect(l.subject!.sourceFrame).toBe(l.sourceFrameIndex);
        expect(l.subject).toEqual(resolveSubject(doc, clipOf(doc, id), doc.assets[s.A]!, l.sourceFrameIndex));
      }
    }
    expect(shifted).toBeGreaterThan(0); // the ramp really shows other source frames
  });

  it('markBehind: under lists only lower pictures with an active subject and no transition; a picture above the title, hidden, deleted or moved away is not under it; behind is absent when under is empty', () => {
    const s = behindSetup();
    const base = run(s.doc, [subj(s.pic, rect()), subj(s.stillClip, rect(0.2)), behind([s.title])]);
    let g = at(base, 10);
    expect(titleOf(g, s.title).behind).toEqual({ under: [idx(g, s.pic), idx(g, s.stillClip)] });
    expect(idx(g, s.picB)).toBeGreaterThan(-1); // B has no subject: not under
    // the still's track moved above the title's track (list index 3 = after the text track)
    const stillTrack = base.sequences[base.mainSequenceId]!.tracks[2]!.id;
    g = at(run(base, [{ op: 'move_track', args: { trackId: stillTrack, toIndex: 3 } }]), 10);
    expect(idx(g, s.stillClip)).toBeGreaterThan(idx(g, s.title));
    expect(titleOf(g, s.title).behind).toEqual({ under: [idx(g, s.pic)] });
    // hidden
    g = at(run(base, [{ op: 'update_track', args: { trackId: s.V1, hidden: true } }]), 10);
    expect(titleOf(g, s.title).behind).toEqual({ under: [idx(g, s.stillClip)] });
    // deleted and moved away: nothing under, no field at all
    const none = run(base, [{ op: 'delete_clip', args: { clipId: s.stillClip } }, { op: 'move_clip', args: { clipId: s.pic, start: f(200) } }]);
    g = at(none, 10);
    expect('behind' in titleOf(g, s.title)).toBe(false);
    // a title without behind is never marked
    g = at(run(base, [behind([s.title], false)]), 10);
    expect('behind' in titleOf(g, s.title)).toBe(false);
  });

  it('C6: on every transition frame of the subject picture (its in layer and the previous clip\'s out layer) the title has no behind', () => {
    const s = behindSetup();
    let doc = run(s.doc, [subj(s.pic, rect()), { op: 'add_text', args: { text: 'כל הסרט', start: f(0), duration: f(120) } }]);
    const long = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text' && c.text === 'כל הסרט')!.id;
    doc = run(doc, [behind([long]), { op: 'split_clip', args: { clipId: s.pic, at: f(60) } }]);
    const second = doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.id === s.V1)!.clips.find((c) => c.id !== s.pic)!.id;
    doc = run(doc, [{ op: 'set_transition', args: { clipId: second, type: 'dissolve', frames: 12 } }]);
    for (let k = 55; k < 80; k++) {
      const g = at(doc, k);
      const inTransition = k >= 60 && k < 72;
      const l = titleOf(g, long);
      if (inTransition) {
        expect(layerOf<VideoLayer>(g, s.pic)!.transition?.role).toBe('out');
        expect(layerOf<VideoLayer>(g, second)!.transition?.role).toBe('in');
        expect('behind' in l).toBe(false);
      } else expect(l.behind).toEqual({ under: [idx(g, k < 60 ? s.pic : second)] });
    }
  });

  it('check 11: a behind title over frames with no subject below gives a graph equal to the same title without behind (no buffer path either)', () => {
    const s = behindSetup();
    // a subject outside its track (inactive) and none on the others
    const plain = run(s.doc, [subj(s.pic, rect(0, 0, 0.2, 0.2, s.mtA))]);
    const marked = run(plain, [behind([s.title])]);
    for (let k = 0; k < 60; k++) {
      const g = at(marked, k);
      expect(g).toEqual(at(plain, k));
      expect('behind' in titleOf(g, s.title)).toBe(false);
    }
    // the control: with measured samples the same title is behind
    const tracked = run(marked, [attach(s.mtA, 239)], true);
    expect(titleOf(at(tracked, 10), s.title).behind).toEqual({ under: [0] });
  });

  it('check 12: splitting the picture at its middle leaves the graphs of all its frames equal; a trim leaves the uncovered frames without behind', () => {
    const s = behindSetup();
    let doc = run(s.doc, [attach(s.mtA, 239)], true);
    doc = run(doc, [subj(s.pic, rect(0, 0, 0.2, 0.2, s.mtA)), behind([s.title])]);
    const cut = run(doc, [{ op: 'split_clip', args: { clipId: s.pic, at: f(30), includeLinked: false } }]);
    const second = cut.sequences[cut.mainSequenceId]!.tracks.find((t) => t.id === s.V1)!.clips.find((c) => c.id !== s.pic)!.id;
    // the second half is another clip id, and its clip-local seconds start again at 0: everything else is equal
    const norm = (g: RenderGraph) => JSON.parse(JSON.stringify({ ...g, layers: g.layers.map((l) => { if (l.kind !== 'video') return l; const { local: _l, ...rest } = l; return rest; }) }).replaceAll(second, s.pic)) as RenderGraph;
    for (let k = 0; k < 60; k++) {
      expect(norm(at(cut, k))).toEqual(norm(at(doc, k)));
      expect(titleOf(at(cut, k), s.title).behind).toEqual({ under: [0] });
    }
    const trimmed = run(doc, [{ op: 'trim_clip', args: { clipId: s.pic, edge: 'end', to: f(30), includeLinked: false } }]);
    for (let k = 0; k < 60; k++) {
      const l = titleOf(at(trimmed, k), s.title);
      if (k < 30) expect(l.behind).toBeDefined(); else expect('behind' in l).toBe(false);
    }
  });

  it('describeMoment: subject {source, state, active} on pictures and behind {under: clipIds} on overlays; never a point or a shape number (C15)', () => {
    const s = behindSetup();
    let doc = run(s.doc, [attach(s.mtA, 239)], true);
    doc = run(doc, [subj(s.pic, rect(0.123457, 0, 0.2, 0.2, s.mtA, 0.00731)), subj(s.stillClip, { source: 'shape', shape: 'polygon', points: [[0.111111, 0.222222], [0.333333, 0.1], [0.2, 0.444444]], motionTrackId: null, feather: 0 }), behind([s.title]),
      { op: 'add_effect', args: { clipId: s.pic, type: 'time.echo', params: { count: 3, delay: 2 } } }]);
    const m = describeMoment(doc, f(10));
    const byId = (id: string) => m.layers.find((l) => 'clipId' in l && l.clipId === id) as Record<string, unknown>;
    expect(byId(s.pic).subject).toEqual({ source: 'shape', state: 'tracked', active: true });
    expect(byId(s.stillClip).subject).toEqual({ source: 'shape', state: 'fixed', active: true });
    expect(byId(s.title).behind).toEqual({ under: [s.pic, s.stillClip] });
    expect('subject' in byId(s.picB)).toBe(false);
    const taps = (byId(s.pic).time as { taps: Record<string, unknown>[] }).taps;
    expect(taps.length).toBeGreaterThan(1);
    for (const tp of taps) expect(tp.subject).toEqual({ source: 'shape', state: 'tracked', active: true });
    const text = JSON.stringify(m);
    for (const n of ['polygon', 'feather', '0.1234', '0.00731', '0.1111', '0.4444', 'points']) expect(text).not.toContain(n);
  });

  it('a picture deleted or moved out from under the title: the title draws in front there (graph without behind), and back behind when it returns', () => {
    const s = behindSetup();
    const doc = run(s.doc, [subj(s.pic, rect()), behind([s.title])]);
    expect(titleOf(at(doc, 10), s.title).behind).toBeDefined();
    const away = run(doc, [{ op: 'move_clip', args: { clipId: s.pic, start: f(150) } }]);
    expect('behind' in titleOf(at(away, 10), s.title)).toBe(false);
    const back = run(away, [{ op: 'move_clip', args: { clipId: s.pic, start: f(0) } }]);
    expect(at(back, 10)).toEqual(at(doc, 10));
    const gone = run(doc, [{ op: 'delete_clip', args: { clipId: s.pic } }]);
    expect('behind' in titleOf(at(gone, 10), s.title)).toBe(false);
  });

  it('check 18: the frame key changes when feather changes and when a point moves; nothing else in the frame changes', () => {
    const s = behindSetup();
    const poly = (p: [number, number][], feather = 0) => subj(s.stillClip, { source: 'shape', shape: 'polygon', points: p, motionTrackId: null, feather });
    const P: [number, number][] = [[0, -0.1], [0.1, 0.1], [-0.1, 0.1]];
    const a = run(s.doc, [poly(P), behind([s.title])]);
    const b = run(a, [poly(P, 0.005)]);
    const c = run(a, [poly([[0, -0.1], [0.1, 0.1], [-0.1, 0.12]])]);
    const strip = (g: RenderGraph) => ({ ...g, layers: g.layers.map((l) => { if (l.kind !== 'image') return l; const { subject: _s, ...rest } = l; return rest; }) });
    const ka = frameKey(a, 10, ctxFor(a)), kb = frameKey(b, 10, ctxFor(b)), kc = frameKey(c, 10, ctxFor(c));
    expect(new Set([ka, kb, kc]).size).toBe(3);
    expect(frameKey(run(b, [poly(P)]), 10, ctxFor(a))).toBe(ka); // back to the same shape: the same key
    expect(strip(at(b, 10))).toEqual(strip(at(a, 10)));
    expect(strip(at(c, 10))).toEqual(strip(at(a, 10)));
    expect(layerOf<ImageLayer>(at(b, 10), s.stillClip)!.subject!.feather).toBe(0.005);
  });
});
