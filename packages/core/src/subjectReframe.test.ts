/**
 * planFormatReframe and trackSamplesV («עקבו אחרי הדמות», wave 8 subject; subject-verify C5, C7, C8, C12). Pure planner tests on
 * documents built through the real ops. Applying a plan here uses a LABELLED STAND-IN for set_variant_keyframes (`standInApply`:
 * it writes the keys straight into the override, the shape W1's body writes) until W1's op body is merged; set_variant_override goes
 * through the real op. The shorts goldens are reframe.test.ts, untouched.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, cameraPath, padEdges, planAxis, sampleKeyframes, coverLimit, createProject, fitScale, formatKeyCount, MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, OutputTargetError, planFormatReframe, planReframe,
  projectOutput, REFRAME_DEFAULTS, SUBJECT_OPS_BUILT, SubjectPlanError, SUBJECT_ROUTE_REFUSALS, trackSamples, trackSamplesV, transformAt, TRACK_UNIT,
  type Keyframe, type MediaClip, type OpCall, type ProjectDocument,
} from './index.ts';
import { undone } from './gradeCurves.testFixture.ts';

const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
let seedN = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `sr${seedN++}_`, actor: 'test', allowInternal: true });
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const videoAsset = (w: number, h: number, frames = 600) => ({ kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${String(w).padStart(64, '1')}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(frames, 30), video: { width: w, height: h, frameRate: R, codec: 'h264', rotation: 0, frameCount: frames }, provenance: prov });
const imageAsset = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'2'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.rt(0, 1), image: { width: 1920, height: 1080, codec: 'png', hasAlpha: false }, provenance: prov };

/** STAND-IN for W1's set_variant_keyframes body (labelled): per property replace, null clears. Everything else through the real ops. */
function standInApply(doc: ProjectDocument, ops: OpCall[]): ProjectDocument {
  let d = doc;
  for (const o of ops) {
    if (o.op !== 'set_variant_keyframes') { d = tx(d, [o]).doc; continue; }
    const a = o.args as { variantId: string; clipId: string; keys: Record<string, Keyframe[] | null> };
    d = structuredClone(d);
    const ov = (d.variants[a.variantId]!.overrides[a.clipId] ??= {});
    const k = { ...(ov.keyframes ?? {}) } as Record<string, Keyframe[]>;
    for (const [p, v] of Object.entries(a.keys)) { if (v === null) delete k[p]; else k[p] = v; }
    ov.keyframes = k;
  }
  return d;
}

interface World { doc: ProjectDocument; variantId: string; clipId: string; assetId: string; mt: string }
/**
 * A 1920×1080 project, one video clip (source frames 30..149) and a track whose subject walks u 0.2 → 0.8 and v 0.3 → 0.7 across source
 * frames 0..299. A format of `profileId`.
 */
function world(opts: { profileId?: string; src?: [number, number]; track?: boolean; framesFrom?: number; trackFrom?: number; trackLen?: number } = {}): World {
  const [sw, sh] = opts.src ?? [1920, 1080];
  let r = tx(createProject({ id: 'prj_sr', name: 'S', width: 1920, height: 1080, frameRate: R }), [{ op: 'import_asset', args: { asset: videoAsset(sw, sh) } }]);
  const assetId = Object.keys(r.doc.assets)[0]!;
  r = tx(r.doc, [{ op: 'add_clip', args: { sequenceId: r.doc.mainSequenceId, assetId, trackId: 'trk_video', start: f(0), sourceIn: f(opts.framesFrom ?? 30), duration: f(120) } }, { op: 'add_variant', args: { profileId: opts.profileId ?? 'vertical-9x16' } }]);
  const clipId = (r.results[0]!.output as { clipId: string }).clipId;
  const variantId = (r.results[1]!.output as { variantId: string }).variantId;
  let doc = r.doc, mt = '';
  if (opts.track !== false) {
    const from = opts.trackFrom ?? 0, k = opts.trackLen ?? 300;
    const c = tx(doc, [{ op: 'create_motion_track', args: { assetId, kind: 'point', frame: from, x: 2000, y: 3000, name: 'subject' } }]);
    doc = c.doc;
    mt = (c.results[0]!.output as { motionTrackId: string }).motionTrackId;
    doc = tx(doc, [{ op: 'attach_motion_track', args: { motionTrackId: mt, from, x: Array.from({ length: k }, (_, i) => Math.round(2000 + ((from + i) * 6000) / 299)), y: Array.from({ length: k }, (_, i) => Math.round(3000 + ((from + i) * 4000) / 299)), q: Array.from({ length: k }, () => 90), st: Array.from({ length: k }, () => 1), method: 'test', params: {}, createdAt: '2026-12-02T00:00:00Z' } }]).doc;
  }
  return { doc, variantId, clipId, assetId, mt };
}
const clipIn = (d: ProjectDocument, id: string) => { for (const s of Object.values(d.sequences)) for (const t of s.tracks) for (const c of t.clips) if (c.id === id) return c as MediaClip; throw new Error(id); };
const err = (fn: () => unknown): SubjectPlanError => { try { fn(); } catch (e) { if (e instanceof SubjectPlanError) return e; throw e; } throw new Error('not refused'); };

describe('trackSamplesV', () => {
  it('u is reframe.ts trackSamples exactly; v is the same rule on y; frames outside the track are null', () => {
    const w = world({ trackFrom: 60, trackLen: 240 });
    const s = trackSamplesV(w.doc, w.clipId, w.mt);
    const clip = clipIn(w.doc, w.clipId), asset = w.doc.assets[w.assetId]! as never;
    expect(s.map((x) => x.u)).toEqual(trackSamples(asset, clip, w.doc.motionTracks[w.mt]!, R).map((x) => x.u));
    expect(s.length).toBe(120);
    expect(s[0]).toEqual({ frame: 0, u: null, v: null }); // source frame 30 lies before the track (from 60)
    const j = 100, src = 30 + j; // inside: v is the track's y at that source frame (±2 smoothing of a straight line)
    expect(s[j]!.v).toBeCloseTo(Math.round(3000 + (src * 4000) / 299) / TRACK_UNIT, 3);
    expect(() => trackSamplesV(w.doc, 'clp_none', w.mt)).toThrow();
  });
});

describe('planFormatReframe: the camera paths (C7)', () => {
  it('x keys are planReframe/cameraPath unchanged on u; y keys are the swapped-axes call on v; one op per clip', () => {
    const w = world();
    const plan = planFormatReframe(w.doc, w.variantId, { framing: 1.3 });
    expect(plan.operations).toHaveLength(1);
    const op = plan.operations[0]!;
    expect(op.op).toBe('set_variant_keyframes');
    const keys = (op.args as { keys: Record<string, Keyframe[]> }).keys;
    const s = trackSamplesV(w.doc, w.clipId, w.mt);
    const frame = { width: 1080, height: 1920 }, src = { width: 1920, height: 1080 };
    const u = s.map((x) => ({ u: x.u, conf: 1 })), v = s.map((x) => ({ u: x.v, conf: 1 }));
    // planAxis = planReframe's rule on edge-padded samples (lead decision 2026-12-02); planReframe pads the clip's end only since 2026-12-02 (shorts end-of-clip lag)
    const rx = planAxis({ frame, source: src, framing: 1.3, rate: R, samples: u });
    const ry = planAxis({ frame: { width: 1920, height: 1080 }, source: { width: 1080, height: 1920 }, framing: 1.3, rate: R, samples: v });
    expect(planAxis({ frame, source: src, framing: 1.3, rate: R, samples: u }, 'none')).toEqual(planReframe({ frame, source: src, framing: 1.3, rate: R, samples: u }, 'none'));
    expect(planAxis({ frame: { width: 1920, height: 1080 }, source: { width: 1080, height: 1920 }, framing: 1.3, rate: R, samples: v }, 'none')).toEqual(planReframe({ frame: { width: 1920, height: 1080 }, source: { width: 1080, height: 1920 }, framing: 1.3, rate: R, samples: v }, 'none'));
    expect(rx.keys && ry.keys).toBeTruthy();
    expect(keys.x).toEqual(rx.keys);
    expect(keys.y).toEqual(ry.keys);
    expect(keys.scale).toEqual([{ time: f(0), value: 1.3, easing: 'linear' }]);
    expect(plan.shots).toEqual([{ clipId: w.clipId, source: 'track', motionTrackId: w.mt, xKeys: rx.keys!.length, yKeys: ry.keys!.length, heldFrames: 0 }]);
    // the subject walks right and down: the picture moves left and up
    expect(keys.x!.at(-1)!.value).toBeLessThan(keys.x![0]!.value);
    expect(keys.y!.at(-1)!.value).toBeLessThan(keys.y![0]!.value);
    // cameraPath per frame equals what the keys were simplified from (ε)
    const { path } = cameraPath({ frame, source: src, framing: 1.3, rate: R, samples: u });
    expect(path.length).toBe(120);
  });
  it('applied (stand-in for the op): every projected frame keeps |value| ≤ the cover clamp and moves ≤ maxSpeed/fps + ε on both axes', () => {
    for (const [profileId, srcSize, framing] of [['vertical-9x16', [1920, 1080], 1], ['vertical-9x16', [1920, 1080], 1.3], ['square-1x1', [1920, 1080], 1.5], ['portrait-4x5', [1920, 1080], 1.1]] as const) {
      const w = world({ profileId, src: [...srcSize] });
      const plan = planFormatReframe(w.doc, w.variantId, { framing });
      const d = standInApply(w.doc, plan.operations);
      const shown = clipIn(projectOutput(d, { variantId: w.variantId }), w.clipId);
      const out = projectOutput(d, { variantId: w.variantId }).settings;
      const fc = fitScale(out.width, out.height, srcSize[0], srcSize[1], 'cover');
      const limX = coverLimit(out.width, srcSize[0], fc, framing), limY = coverLimit(out.height, srcSize[1], fc, framing);
      const step = REFRAME_DEFAULTS.maxSpeed / 30 + 1e-9;
      let prev = transformAt(shown, f(0));
      for (let j = 0; j < 120; j++) {
        const t = transformAt(shown, f(j));
        expect(Math.abs(t.x), `${profileId} x at ${j}`).toBeLessThanOrEqual(limX + 1e-9);
        expect(Math.abs(t.y), `${profileId} y at ${j}`).toBeLessThanOrEqual(limY + 1e-9);
        expect(t.scale).toBe(framing);
        expect(Math.abs(t.x - prev.x)).toBeLessThanOrEqual(step);
        expect(Math.abs(t.y - prev.y)).toBeLessThanOrEqual(step);
        prev = t;
      }
    }
  });
  it('a vertical source in a 16:9 cover format follows on y (fixture C in pure form); x has no room and gets one key', () => {
    const w = world({ src: [1080, 1920], profileId: 'vertical-9x16' });
    let d = tx(w.doc, [{ op: 'add_variant', args: { profileId: 'landscape-16x9' } }]).doc;
    const wide = Object.keys(d.variants).find((id) => id !== w.variantId)!;
    d = tx(d, [{ op: 'update_variant', args: { variantId: wide, fit: 'cover' } }]).doc;
    const plan = planFormatReframe(d, wide, { framing: 1 });
    const keys = (plan.operations[0]!.args as { keys: Record<string, Keyframe[]> }).keys;
    expect(keys.y!.length).toBeGreaterThan(1);
    expect(keys.x).toEqual([{ time: f(0), value: 0, easing: 'linear' }]);
    expect(plan.shots[0]).toMatchObject({ xKeys: 0 });
  });
});

/**
 * The proof's disc in pure form (subject-proof.ts fixture A, verify C9): 1920×1080, 90 frames, the subject at u = 0.35 + 0.1·k/30 exactly,
 * a 9:16 format. The measured error is |camera − target| per frame in frame widths (target = −(u − ½)·k), the quantity check 5 reads off
 * the stills. Its bound is check 5's tolerance (dead zone + 0.02), never widened. Before the edge padding (lead decision 2026-12-02) the
 * last frames lagged by more than the bound because cameraPath's ±0.25 s average is cut short at the clip's end.
 */
function discWorld(axis: 'x' | 'y') {
  const [sw, sh] = axis === 'x' ? [1920, 1080] : [1080, 1920];
  let r = tx(createProject({ id: 'prj_disc', name: 'D', width: sw, height: sh, frameRate: R }), [{ op: 'import_asset', args: { asset: videoAsset(sw, sh, 90) } }]);
  const assetId = Object.keys(r.doc.assets)[0]!;
  r = tx(r.doc, [{ op: 'add_clip', args: { sequenceId: r.doc.mainSequenceId, assetId, trackId: 'trk_video', start: f(0), sourceIn: f(0), duration: f(90) } }, { op: 'add_variant', args: { profileId: axis === 'x' ? 'vertical-9x16' : 'landscape-16x9' } }]);
  const clipId = (r.results[0]!.output as { clipId: string }).clipId;
  const variantId = (r.results[1]!.output as { variantId: string }).variantId;
  let doc = r.doc;
  if (axis === 'y') doc = tx(doc, [{ op: 'update_variant', args: { variantId, fit: 'cover' } }]).doc;
  const along = (k: number) => 0.35 + (0.1 * k) / 30;
  const pos = Array.from({ length: 90 }, (_, k) => Math.round(along(k) * TRACK_UNIT));
  const c = tx(doc, [{ op: 'create_motion_track', args: { assetId, kind: 'point', frame: 0, x: 5000, y: 5000, name: 'disc' } }]);
  const mt = (c.results[0]!.output as { motionTrackId: string }).motionTrackId;
  const fixed = Array(90).fill(5000);
  doc = tx(c.doc, [{ op: 'attach_motion_track', args: { motionTrackId: mt, from: 0, x: axis === 'x' ? pos : fixed, y: axis === 'y' ? pos : fixed, q: Array(90).fill(90), st: Array(90).fill(1), method: 'test', params: {}, createdAt: '2026-12-02T00:00:00Z' } }]).doc;
  const plan = planFormatReframe(doc, variantId, { framing: 1 });
  const shown = clipIn(projectOutput(tx(doc, plan.operations).doc, { variantId }), clipId);
  const out = projectOutput(doc, { variantId }).settings;
  const k = axis === 'x' ? (sw * fitScale(out.width, out.height, sw, sh, 'cover')) / out.width : (sh * fitScale(out.width, out.height, sw, sh, 'cover')) / out.height;
  const err = Array.from({ length: 90 }, (_, j) => { const t = transformAt(shown, f(j)); return Math.abs((axis === 'x' ? t.x : t.y) + (along(j) - 0.5) * k); });
  return { err, plan };
}

describe.runIf(SUBJECT_OPS_BUILT)('planFormatReframe: no extra lag at the clip\'s edges (end-of-clip camera lag, lead decision 2026-12-02)', () => {
  for (const axis of ['x', 'y'] as const) {
    it(`${axis}: after the first 0.5 s every frame up to the last stays within dead zone + 0.02 of the proof's disc`, () => {
      const { err } = discWorld(axis);
      const tol = REFRAME_DEFAULTS.deadZone + 0.02;
      const worstTail = Math.max(...err.slice(80));
      expect(worstTail, `worst |camera − target| over frames 80..89: ${worstTail.toFixed(4)}`).toBeLessThanOrEqual(tol);
      expect(Math.max(...err.slice(15))).toBeLessThanOrEqual(tol);
    });
  }
  it('the two paddings compared on the disc\'s camera path (frames 80..89): velocity < hold < none; the plan uses velocity', () => {
    const along = (k: number) => 0.35 + (0.1 * k) / 30;
    const samples = Array.from({ length: 90 }, (_, k) => ({ u: along(k), conf: 1 }));
    const input = { frame: { width: 1080, height: 1920 }, source: { width: 1920, height: 1080 }, framing: 1, rate: R, samples };
    const k = (1920 * fitScale(1080, 1920, 1920, 1080, 'cover')) / 1080;
    const tail = (mode: 'none' | 'hold' | 'velocity') => {
      const keys = planAxis(input, mode).keys!;
      return Math.max(...Array.from({ length: 10 }, (_, i) => 80 + i).map((j) => Math.abs(sampleKeyframes(keys, f(j), { min: -100, max: 100 }) + (along(j) - 0.5) * k)));
    };
    const m = { none: tail('none'), hold: tail('hold'), velocity: tail('velocity') };
    expect(m.velocity).toBeLessThan(m.hold);
    expect(m.hold).toBeLessThan(m.none);
    expect(m.none).toBeGreaterThan(REFRAME_DEFAULTS.deadZone + 0.02); // the lag the padding removes
    expect(m.velocity).toBeLessThanOrEqual(REFRAME_DEFAULTS.deadZone + 0.02);
    console.log(`edge padding, worst |camera − target| frames 80..89 (frame widths): ${JSON.stringify(Object.fromEntries(Object.entries(m).map(([a, b]) => [a, Number(b.toFixed(4))])))}`);
  });
  it('padEdges: an unusable edge is not padded; a subject at rest pads with its own value; values stay in 0..1', () => {
    expect(padEdges([{ u: null, conf: 0 }, { u: 0.5, conf: 1 }, { u: null, conf: 0 }], 3)).toEqual({ samples: [{ u: null, conf: 0 }, { u: 0.5, conf: 1 }, { u: null, conf: 0 }], lead: 0 });
    expect(padEdges([{ u: 0.4, conf: 1 }, { u: 0.4, conf: 1 }], 2)).toEqual({ samples: Array(6).fill({ u: 0.4, conf: 1 }), lead: 2 });
    const p = padEdges([{ u: 0.02, conf: 1 }, { u: 0.5, conf: 1 }, { u: 0.98, conf: 1 }], 4);
    expect(p.lead).toBe(4);
    expect(p.samples.map((x) => x.u)).toEqual([0, 0, 0, 0, 0.02, 0.5, 0.98, 1, 1, 1, 1]);
    expect(padEdges([{ u: 0.3, conf: 1 }, { u: 0.4, conf: 1 }], 2, 'hold').samples.map((x) => x.u)).toEqual([0.3, 0.3, 0.3, 0.4, 0.4, 0.4]);
  });
});

describe('planFormatReframe: what each clip gets', () => {
  it('without a track: one fixed set_variant_override (never null), clip_centred; framing ≠ 1 sets the scale', () => {
    const w = world({ track: false });
    expect(planFormatReframe(w.doc, w.variantId, { framing: 1 })).toEqual({
      operations: [{ op: 'set_variant_override', args: { variantId: w.variantId, clipId: w.clipId, transform: { x: 0, y: 0 } } }],
      shots: [{ clipId: w.clipId, source: 'centre', motionTrackId: null, xKeys: 0, yKeys: 0, heldFrames: 0 }],
      warnings: [{ code: 'clip_centred', clipId: w.clipId, details: {} }],
    });
    expect(planFormatReframe(w.doc, w.variantId, { framing: 1.2 }).operations[0]!.args).toMatchObject({ transform: { x: 0, y: 0, scale: 1.2 } });
  });
  it('"centre" asked for a file centres it without a warning; a track of another file is badSubject (checked first)', () => {
    const w = world();
    const p = planFormatReframe(w.doc, w.variantId, { framing: 1, subjects: { [w.assetId]: 'centre' } });
    expect(p.operations[0]!.op).toBe('set_variant_override');
    expect(p.warnings).toEqual([]);
    const e = err(() => planFormatReframe(w.doc, w.variantId, { framing: 1, subjects: { ast_other: w.mt } }));
    expect([e.key, e.code, e.message]).toEqual(['badSubject', 'subject_track_invalid', SUBJECT_ROUTE_REFUSALS.badSubject.message('ast_other')]);
    expect(err(() => planFormatReframe(w.doc, w.variantId, { framing: 1, subjects: { [w.assetId]: 'mtk_none' } })).key).toBe('badSubject');
  });
  it('the default subject is the newest track covering at least half the clip; one covering less is not used', () => {
    const w = world({ trackFrom: 100, trackLen: 40 }); // covers source 100..139 of the clip's 30..149: 40/120 < 0.5
    expect(planFormatReframe(w.doc, w.variantId, { framing: 1 }).warnings.map((x) => x.code)).toEqual(['clip_centred']);
    // a second, newer, covering track wins over an older covering one
    const w2 = world();
    const c = tx(w2.doc, [{ op: 'create_motion_track', args: { assetId: w2.assetId, kind: 'point', frame: 0, x: 8000, y: 5000, name: 'other' } }]);
    const newer = (c.results[0]!.output as { motionTrackId: string }).motionTrackId;
    let d = tx(c.doc, [{ op: 'attach_motion_track', args: { motionTrackId: newer, from: 0, x: Array(300).fill(8000), y: Array(300).fill(5000), q: Array(300).fill(90), st: Array(300).fill(1), method: 'test', params: {}, createdAt: '2026-12-02T00:00:00Z' } }]).doc;
    d = structuredClone(d);
    d.motionTracks[newer]!.origin.createdAt = '2026-12-03T00:00:00Z';
    d.motionTracks[w2.mt]!.origin.createdAt = '2026-12-01T00:00:00Z';
    expect(planFormatReframe(d, w2.variantId, { framing: 1 }).shots[0]!.motionTrackId).toBe(newer);
    d.motionTracks[newer]!.origin.createdAt = '2026-11-01T00:00:00Z';
    expect(planFormatReframe(d, w2.variantId, { framing: 1 }).shots[0]!.motionTrackId).toBe(w2.mt);
  });
  it('master x/scale keys: master_animation_replaced, and the projected clip no longer shows them', () => {
    const w = world({ track: false });
    const d = tx(w.doc, [{ op: 'replace_clip_keyframes', args: { clipId: w.clipId, property: 'x', keys: [{ time: f(0), value: -0.1, easing: 'linear' }, { time: f(60), value: 0.1, easing: 'linear' }] } }, { op: 'replace_clip_keyframes', args: { clipId: w.clipId, property: 'scale', keys: [{ time: f(0), value: 1, easing: 'linear' }, { time: f(100), value: 1.2, easing: 'linear' }] } }]).doc;
    const p = planFormatReframe(d, w.variantId, { framing: 1 });
    expect(p.warnings).toContainEqual({ code: 'master_animation_replaced', clipId: w.clipId, details: { properties: ['x', 'scale'] } });
    expect(p.operations).toEqual([{ op: 'set_variant_override', args: { variantId: w.variantId, clipId: w.clipId, transform: { x: 0, y: 0, scale: 1 } } }]);
    const shown = clipIn(projectOutput(standInApply(d, p.operations), { variantId: w.variantId }), w.clipId);
    for (const j of [0, 30, 90]) expect(transformAt(shown, f(j))).toMatchObject({ x: 0, y: 0, scale: 1 });
    expect(clipIn(d, w.clipId).keyframes?.x).toHaveLength(2); // the master is untouched
  });
  it('a clip with format keys already and nothing to move: one set_variant_keyframes of one key per axis (the fixed override would hide under the keys)', () => {
    const w = world({ track: false });
    const d = standInApply(w.doc, [{ op: 'set_variant_keyframes', args: { variantId: w.variantId, clipId: w.clipId, keys: { x: [{ time: f(0), value: 0.3, easing: 'linear' }, { time: f(50), value: -0.3, easing: 'linear' }] } } }]);
    const p = planFormatReframe(d, w.variantId, { framing: 1 });
    expect(p.operations).toEqual([{ op: 'set_variant_keyframes', args: { variantId: w.variantId, clipId: w.clipId, keys: { x: [{ time: f(0), value: 0, easing: 'linear' }], y: [{ time: f(0), value: 0, easing: 'linear' }] } } }]);
    expect(p.warnings.map((x) => x.code)).toEqual(['clip_centred']); // the format's own keys are not the master's animation
  });
  it('rotated, follow and backdrop clips are skipped with warnings and keep what they have; stills are centred; contain at 1 warns', () => {
    const w = world({ track: false });
    let r = tx(w.doc, [{ op: 'import_asset', args: { asset: imageAsset } }]);
    const img = Object.keys(r.doc.assets).find((id) => id !== w.assetId)!;
    r = tx(r.doc, [{ op: 'add_clip', args: { sequenceId: r.doc.mainSequenceId, assetId: img, trackId: 'trk_video', start: f(120), duration: f(30) } }]);
    const still = (r.results[0]!.output as { clipId: string }).clipId;
    // three more copies of the video clip, each made unplannable in one way (written directly: the planner reads, it does not validate)
    const d = structuredClone(r.doc);
    const track = d.sequences[d.mainSequenceId]!.tracks.find((t) => t.id === 'trk_video')!;
    const base = track.clips.find((c) => c.id === w.clipId)! as MediaClip;
    const mk = (id: string, at: number, change: (c: MediaClip) => void) => { const c = structuredClone(base); c.id = id; c.start = f(at); change(c); track.clips.push(c); };
    mk('clp_rot', 150, (c) => { c.transform.rotation = 10; });
    mk('clp_fol', 270, (c) => { c.follow = { motionTrackId: 'mtk_x', targetTrackId: 'trk_video', scale: false, smooth: 0 }; });
    mk('clp_bdp', 390, (c) => { c.effects = [{ id: 'eff_b', type: 'blur.gaussian', enabled: true, params: { radius: 0.035 } } as never]; });
    const p = planFormatReframe(d, w.variantId, { framing: 1 });
    expect(p.operations.map((o) => (o.args as { clipId: string }).clipId)).toEqual([w.clipId, still]);
    expect(p.warnings.map((x) => [x.code, x.clipId])).toEqual([['clip_centred', w.clipId], ['still_centred', still], ['rotated_skipped', 'clp_rot'], ['follow_skipped', 'clp_fol'], ['backdrop_skipped', 'clp_bdp']]);
    // contain at framing 1: the centre is still written, with format_contain
    const wide = tx(w.doc, [{ op: 'add_variant', args: { profileId: 'landscape-16x9' } }]);
    const wid = (wide.results[0]!.output as { variantId: string }).variantId;
    const q = planFormatReframe(wide.doc, wid, { framing: 1 });
    expect(q.warnings.map((x) => x.code)).toEqual(['clip_centred', 'format_contain']);
    expect(q.operations[0]!.op).toBe('set_variant_override');
  });
  it('clipIds plans only those clips; a hidden-in-format clip is not planned', () => {
    const w = world({ track: false });
    expect(planFormatReframe(w.doc, w.variantId, { framing: 1, clipIds: ['clp_other'] }).operations).toEqual([]);
    const hid = tx(w.doc, [{ op: 'set_variant_override', args: { variantId: w.variantId, clipId: w.clipId, hidden: true } }]).doc;
    expect(planFormatReframe(hid, w.variantId, { framing: 1 }).operations).toEqual([]);
  });
});

describe.runIf(SUBJECT_OPS_BUILT)('with W1\'s op body: the plan applies for real as ONE transaction, equal to the stand-in', () => {
  it('a keyed plan and a fixed plan commit in one transaction; the document equals the stand-in\'s; one undo restores', () => {
    for (const w of [world({ track: true }), world({ track: false })]) {
      const plan = planFormatReframe(w.doc, w.variantId, { framing: 1.2 });
      const real = tx(w.doc, plan.operations);
      expect(real.doc.variants).toEqual(standInApply(w.doc, plan.operations).variants);
      expect(undone(w.doc, real.doc)).toEqual(w.doc);
    }
  });
});

describe('planFormatReframe: sequence, refusals and limits', () => {
  it('plans through projectOutput with a sequence id; an unknown sequence or format throws OutputTargetError', () => {
    const w = world({ track: false });
    const s = tx(w.doc, [{ op: 'add_sequence', args: { name: 'S2' } }]);
    const seq = (s.results[0]!.output as { sequenceId: string; videoTrackId: string });
    const r = tx(s.doc, [{ op: 'add_clip', args: { sequenceId: seq.sequenceId, assetId: w.assetId, trackId: seq.videoTrackId, start: f(0), sourceIn: f(0), duration: f(30) } }]);
    const other = (r.results[0]!.output as { clipId: string }).clipId;
    expect(planFormatReframe(r.doc, w.variantId, { framing: 1, sequenceId: seq.sequenceId }).shots.map((x) => x.clipId)).toEqual([other]);
    expect(planFormatReframe(r.doc, w.variantId, { framing: 1 }).shots.map((x) => x.clipId)).toEqual([w.clipId]);
    expect(() => planFormatReframe(r.doc, w.variantId, { framing: 1, sequenceId: 'seq_none' })).toThrow(OutputTargetError);
    expect(() => planFormatReframe(r.doc, 'var_none', { framing: 1 })).toThrow(OutputTargetError);
  });
  it(`planTooLarge above ${MAX_FORMAT_PLAN_OPS} operations (one per clip: exactly ${MAX_FORMAT_PLAN_OPS} clips fit)`, () => {
    const w = world({ track: false });
    const d = structuredClone(w.doc);
    const track = d.sequences[d.mainSequenceId]!.tracks.find((t) => t.id === 'trk_video')!;
    const base = track.clips[0]! as MediaClip;
    track.clips = Array.from({ length: MAX_FORMAT_PLAN_OPS }, (_, i) => ({ ...structuredClone(base), id: `clp_${i}`, start: f(i * 120) }));
    expect(planFormatReframe(d, w.variantId, { framing: 1 }).operations).toHaveLength(MAX_FORMAT_PLAN_OPS);
    track.clips.push({ ...structuredClone(base), id: 'clp_last', start: f(MAX_FORMAT_PLAN_OPS * 120) });
    const e = err(() => planFormatReframe(d, w.variantId, { framing: 1 }));
    expect([e.key, e.code, e.details]).toEqual(['planTooLarge', 'plan_too_large', { operations: MAX_FORMAT_PLAN_OPS + 1, max: MAX_FORMAT_PLAN_OPS }]);
    expect(e.message).toBe(SUBJECT_ROUTE_REFUSALS.planTooLarge.message(MAX_FORMAT_PLAN_OPS + 1, MAX_FORMAT_PLAN_OPS));
    // in parts with clipIds it fits
    expect(planFormatReframe(d, w.variantId, { framing: 1, clipIds: ['clp_last'] }).operations).toHaveLength(1);
  });
  it('cap: formatKeyCount after the plan above MAX_FORMAT_KEYS_TOTAL is refused; replaced keys are not counted twice', () => {
    const w = world();
    // another format holding keys up to exactly the cap (written directly; the planner counts, it does not validate)
    let d = tx(w.doc, [{ op: 'add_variant', args: { profileId: 'square-1x1' } }]).doc;
    const sq = Object.keys(d.variants).find((id) => id !== w.variantId)!;
    const many = (n: number): Keyframe[] => Array.from({ length: n }, (_, i) => ({ time: f(i), value: 0, easing: 'linear' }));
    d = standInApply(d, [{ op: 'set_variant_keyframes', args: { variantId: sq, clipId: w.clipId, keys: { x: many(MAX_FORMAT_KEYS_TOTAL) } } }]);
    expect(formatKeyCount(d)).toBe(MAX_FORMAT_KEYS_TOTAL);
    const e = err(() => planFormatReframe(d, w.variantId, { framing: 1 }));
    expect([e.key, e.code]).toEqual(['cap', 'format_keys_cap']);
    expect(e.details.max).toBe(MAX_FORMAT_KEYS_TOTAL);
    // replanning the square format itself replaces its own keys: under the cap
    const p = planFormatReframe(d, sq, { framing: 1 });
    expect(p.operations[0]!.op).toBe('set_variant_keyframes');
  });
});
