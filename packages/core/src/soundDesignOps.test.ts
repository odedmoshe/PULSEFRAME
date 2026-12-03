/**
 * The body of apply_sound_suggestions (wave 8 sounddesign, W1): verify C2 (own track id always passed to add_clip; dedupe by content
 * hash, the asset affected only when new — D5a, D5b, D5c), C10 (one run per sequence, updated by runId; cues record every key placed;
 * fingerprints and ranges as templates record them) and every refusal of SOUND_DESIGN_REFUSALS provoked through the op (notBuilt can
 * no longer be provoked: the body is built). Undo here is the generic entity restore the store uses (diffEntities → restoreEntities).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, creativeProjection, diffEntities, fingerprint, OpError, restoreEntities, SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_REFUSALS, soundDesignRunOf,
  soundDesignRuns, soundGainCap, validateProject, type ProjectDocument,
} from './index.ts';

const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
const HASH = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
const PROV = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const made = (sfxId: string, k: number, secs = T.rt(4, 10)) => ({ kind: 'audio' as const, name: `${sfxId}.wav`, contentHash: HASH(k), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: secs, audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id: sfxId, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } });
const sound = (sfxId: string, k: number, peakDbfs: number | null = -3) => ({ sfxId, asset: made(sfxId, k), peakDbfs });
const place = (key: string, anchorClipId: string, at: number, sfxId = 'sfx.thud', gain = 0.2, kind = 'title') => ({ key, kind, anchorClipId, cueAt: f(at), sfxId, start: f(at), gain });

function film() {
  let doc = createProject({ id: 'prj_sdo', name: 'SDO', width: 640, height: 360, frameRate: R });
  doc.assets.ast_v = { id: 'ast_v', kind: 'video', name: 'v.mp4', contentHash: HASH(1), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(30, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 900 }, provenance: PROV } as never;
  doc.assets.ast_n = { id: 'ast_n', kind: 'audio', name: 'n.wav', contentHash: HASH(2), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(30, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: PROV } as never;
  let n = 0;
  const step = (op: string, args: Record<string, unknown>) => { const r = applyTransaction(doc, [{ op, args }], { idSeed: `f${n++}_`, actor: 'test' }); doc = r.doc; return (r.results[0]!.output ?? {}) as Record<string, unknown>; };
  const v = step('add_clip', { assetId: 'ast_v', start: f(0), duration: f(600), withLinkedAudio: false }).clipId as string;
  const t1 = step('add_text', { text: 'א', start: f(0), duration: f(30) }).clipId as string;
  const t2 = step('add_text', { text: 'ב', start: f(300), duration: f(30) }).clipId as string;
  // the owner's own narration track, empty from 0 to 10 s: add_clip without a track id would pick it ("the first free sound track")
  const own = step('add_track', { kind: 'audio', name: 'קריינות' }).trackId as string;
  step('add_clip', { assetId: 'ast_n', trackId: own, start: f(450), duration: f(30) });
  return { doc, v, t1, t2, own };
}
const apply = (doc: ProjectDocument, args: Record<string, unknown>, seed = 'sd_') => applyTransaction(doc, [{ op: 'apply_sound_suggestions', args: { duck: null, steps: ['test'], ...args } }], { idSeed: seed, actor: 'user:local', allowInternal: true });
const undo = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
const redo = (before: ProjectDocument, after: ProjectDocument, undone: ProjectDocument) => { const fwd = structuredClone(undone); restoreEntities(fwd, diffEntities(before, after).map((c) => ({ id: c.id, state: c.after }))); return fwd; };
const reason = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof OpError) return { code: e.code, reason: e.details.reason, message: e.message }; throw e; } return null; };
const clipsOf = (doc: ProjectDocument, trackId: string) => doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.id === trackId)!.clips;

describe('apply_sound_suggestions is built', () => {
  it('SOUND_DESIGN_OPS_BUILT', () => { expect(SOUND_DESIGN_OPS_BUILT).toBe(true); });
});

describe('C2: the track, the library and exact undo', () => {
  it('creates its own track and passes its id to every add_clip: nothing lands on the owner\'s free sound track; ducking set from the args', () => {
    const fm = film();
    const r = apply(fm.doc, { assets: [sound('sfx.thud', 50)], track: { create: true, name: 'אפקטים קוליים' }, duck: { sourceTrackIds: [fm.own] }, placements: [place(`title:${fm.t1}`, fm.t1, 0), place(`title:${fm.t2}`, fm.t2, 300)] });
    expect(validateProject(r.doc)).toEqual([]);
    const out = r.results[0]!.output as { trackId: string; clipIds: Record<string, string>; runId: string };
    expect(clipsOf(r.doc, fm.own)).toHaveLength(1); // only the narration clip
    const fx = r.doc.sequences[r.doc.mainSequenceId]!.tracks.find((t) => t.id === out.trackId)!;
    expect(fx).toMatchObject({ kind: 'audio', name: 'אפקטים קוליים', audio: { duck: { sourceTrackIds: [fm.own], reductionDb: 10, attackMs: 50, releaseMs: 300 } } });
    expect(fx.clips.map((c) => c.id).sort()).toEqual(Object.values(out.clipIds).sort());
    expect(fx.clips.map((c) => (c as { gain: number }).gain)).toEqual([0.2, 0.2]);
    // the run's track: the second apply goes to it although the owner's track is free there too
    const r2 = apply(r.doc, { runId: out.runId, assets: [sound('sfx.thud', 50)], track: { trackId: out.trackId }, placements: [place(`element:${fm.v}`, fm.v, 150, 'sfx.thud', 0.2, 'element')] }, 'sd2_');
    expect(clipsOf(r2.doc, fm.own)).toHaveLength(1);
    expect(clipsOf(r2.doc, out.trackId)).toHaveLength(3);
  });
  it('D5a: the same sound already in the project (same contentHash) is reused, not affected, and stays after undo; the document is restored exactly', () => {
    const fm = film();
    const doc = structuredClone(fm.doc);
    doc.assets.ast_have = { id: 'ast_have', ...made('sfx.thud', 50) };
    const r = apply(doc, { assets: [sound('sfx.thud', 50)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    const out = r.results[0]!.output as { assetIds: Record<string, string>; deduplicated: string[] };
    expect(out.assetIds['sfx.thud']).toBe('ast_have');
    expect(out.deduplicated).toEqual(['sfx.thud']);
    expect(r.affectedIds).not.toContain('ast_have');
    expect(Object.keys(r.doc.assets).length).toBe(Object.keys(doc.assets).length);
    const back = undo(doc, r.doc);
    expect(back.assets.ast_have).toBeDefined();
    expect(creativeProjection(back)).toEqual(creativeProjection(doc));
  });
  it('D5b: a new sound is added (affected), removed by undo and back on redo', () => {
    const fm = film();
    const r = apply(fm.doc, { assets: [sound('sfx.thud', 51)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    const id = (r.results[0]!.output as { assetIds: Record<string, string> }).assetIds['sfx.thud']!;
    expect(r.affectedIds).toContain(id);
    const back = undo(fm.doc, r.doc);
    expect(back.assets[id]).toBeUndefined();
    expect(creativeProjection(back)).toEqual(creativeProjection(fm.doc));
    const fwd = redo(fm.doc, r.doc, back);
    expect(fwd.assets[id]).toEqual(r.doc.assets[id]);
    expect(creativeProjection(fwd)).toEqual(creativeProjection(r.doc));
  });
  it('D5c: two applies with the same sound → one asset', () => {
    const fm = film();
    const r1 = apply(fm.doc, { assets: [sound('sfx.thud', 52)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    const o1 = r1.results[0]!.output as { runId: string; trackId: string };
    const r2 = apply(r1.doc, { runId: o1.runId, assets: [sound('sfx.thud', 52)], track: { trackId: o1.trackId }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'sd2_');
    expect(Object.values(r2.doc.assets).filter((a) => a.contentHash === HASH(52))).toHaveLength(1);
    expect((r2.results[0]!.output as { deduplicated: string[] }).deduplicated).toEqual(['sfx.thud']);
  });
  it('only the sounds a placement uses enter the library', () => {
    const fm = film();
    const r = apply(fm.doc, { assets: [sound('sfx.thud', 53), sound('sfx.pop', 54)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    expect(Object.values(r.doc.assets).some((a) => a.contentHash === HASH(54))).toBe(false);
  });
});

describe('C10: one run per sequence, updated by each apply', () => {
  it('the run records every key placed, with its clip, kind, anchor, cue, start and sound; fingerprints and ranges as placed; a hand-deleted key stays recorded', () => {
    const fm = film();
    const r1 = apply(fm.doc, { assets: [sound('sfx.thud', 60)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    const o1 = r1.results[0]!.output as { runId: string; trackId: string; clipIds: Record<string, string> };
    const run1 = soundDesignRunOf(r1.doc)!;
    expect(run1.run.id).toBe(o1.runId);
    const c1 = o1.clipIds[`title:${fm.t1}`]!;
    expect(run1.params).toEqual({ version: 1, sequenceId: r1.doc.mainSequenceId, trackId: o1.trackId, cues: { [`title:${fm.t1}`]: { clipId: c1, kind: 'title', anchorClipId: fm.t1, cueAt: f(0), start: f(0), sfxId: 'sfx.thud' } } });
    const clip1 = clipsOf(r1.doc, o1.trackId).find((c) => c.id === c1)!;
    expect(run1.run.createdIds.sort()).toEqual([o1.trackId, c1].sort());
    expect(run1.run.fingerprints).toEqual({ [c1]: fingerprint(clip1) });
    expect(run1.run.ranges).toEqual({ [c1]: { start: f(0), end: T.add(f(0), clip1.duration), trackId: o1.trackId } });
    // the owner deletes the first sound and changes nothing else; the next apply updates the same run
    const del = applyTransaction(r1.doc, [{ op: 'delete_clip', args: { clipId: c1 } }], { idSeed: 'del_', actor: 'user:local' }).doc;
    const r2 = apply(del, { runId: o1.runId, assets: [sound('sfx.pop', 61)], track: { trackId: o1.trackId }, placements: [place(`element:${fm.v}`, fm.v, 150, 'sfx.pop', 0.1, 'element'), place(`title:${fm.t2}`, fm.t2, 300, 'sfx.pop', 0.1)] }, 'sd2_');
    expect(validateProject(r2.doc)).toEqual([]);
    expect(soundDesignRuns(r2.doc)).toHaveLength(1);
    const run2 = soundDesignRunOf(r2.doc)!;
    expect(run2.run.id).toBe(o1.runId);
    expect(Object.keys(run2.params.cues).sort()).toEqual([`element:${fm.v}`, `title:${fm.t1}`, `title:${fm.t2}`].sort());
    expect(run2.run.createdIds).not.toContain(c1);
    expect(run2.run.steps).toEqual(['test', 'test']);
  });
  it('«הציעו שוב» (args.again): a key whose recorded clip is gone is placed again on the same run; without again, or with its clip live, it stays served', () => {
    const fm = film();
    const key = `title:${fm.t1}`;
    const r1 = apply(fm.doc, { assets: [sound('sfx.thud', 63)], track: { create: true, name: 'FX' }, placements: [place(key, fm.t1, 0)] });
    const o1 = r1.results[0]!.output as { runId: string; trackId: string; clipIds: Record<string, string> };
    const args = { runId: o1.runId, assets: [sound('sfx.thud', 63)], track: { trackId: o1.trackId }, placements: [place(key, fm.t1, 0)] };
    expect(reason(() => apply(r1.doc, { ...args, again: [key] }, 'live_'))?.reason).toBe('sound_already_served');
    const del = applyTransaction(r1.doc, [{ op: 'delete_clip', args: { clipId: o1.clipIds[key]! } }], { idSeed: 'del_', actor: 'user:local' }).doc;
    expect(reason(() => apply(del, args, 'no_'))?.reason).toBe('sound_already_served');
    const r2 = apply(del, { ...args, again: [key] }, 'again_');
    const o2 = r2.results[0]!.output as { runId: string; clipIds: Record<string, string> };
    expect(o2.runId).toBe(o1.runId);
    expect(soundDesignRunOf(r2.doc)!.params.cues[key]!.clipId).toBe(o2.clipIds[key]);
    expect(validateProject(r2.doc)).toEqual([]);
  });
  it('a kept clip keeps its first fingerprint and range, so an edit by hand stays recognisable', () => {
    const fm = film();
    const r1 = apply(fm.doc, { assets: [sound('sfx.thud', 62)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] });
    const o1 = r1.results[0]!.output as { runId: string; trackId: string; clipIds: Record<string, string> };
    const c1 = o1.clipIds[`title:${fm.t1}`]!;
    const first = soundDesignRunOf(r1.doc)!.run;
    const edited = applyTransaction(r1.doc, [{ op: 'set_clip_gain', args: { clipId: c1, gain: 0.05 } }], { idSeed: 'e_', actor: 'user:local' }).doc;
    const r2 = apply(edited, { runId: o1.runId, assets: [sound('sfx.thud', 62)], track: { trackId: o1.trackId }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'sd2_');
    const run2 = soundDesignRunOf(r2.doc)!.run;
    expect(run2.fingerprints[c1]).toBe(first.fingerprints[c1]);
    expect(run2.ranges![c1]).toEqual(first.ranges![c1]);
  });
});

describe('every refusal of SOUND_DESIGN_REFUSALS, provoked through the op (changes nothing: the transaction throws)', () => {
  const ok = () => { const fm = film(); const r = apply(fm.doc, { assets: [sound('sfx.thud', 70)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] }); return { fm, doc: r.doc, out: r.results[0]!.output as { runId: string; trackId: string } }; };
  const cases: [keyof typeof SOUND_DESIGN_REFUSALS, () => unknown][] = [
    ['notBuiltin', () => { const fm = film(); return apply(fm.doc, { assets: [{ ...sound('sfx.thud', 71), asset: made('sfx.boom', 71) }], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0)] }); }],
    ['assetMissing', () => { const fm = film(); return apply(fm.doc, { assets: [sound('sfx.thud', 72)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0, 'sfx.pop')] }); }],
    ['tooLoud', () => { const fm = film(); return apply(fm.doc, { assets: [sound('sfx.thud', 73, -1)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0, 'sfx.thud', soundGainCap(-1) + 0.0001)] }); }],
    ['duplicateKey', () => { const fm = film(); return apply(fm.doc, { assets: [sound('sfx.thud', 74)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0), place(`title:${fm.t1}`, fm.t2, 300)] }); }],
    ['served', () => { const { fm, doc, out } = ok(); return apply(doc, { runId: out.runId, assets: [sound('sfx.thud', 70)], track: { trackId: out.trackId }, placements: [place(`title:${fm.t1}`, fm.t1, 60)] }, 'x_'); }],
    ['trackNotOurs', () => { const { fm, doc, out } = ok(); return apply(doc, { runId: out.runId, assets: [sound('sfx.thud', 70)], track: { trackId: fm.own }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'x_'); }],
    ['runNotOurs', () => { const { fm, doc, out } = ok(); return apply(doc, { runId: 'run_other', assets: [sound('sfx.thud', 70)], track: { trackId: out.trackId }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'x_'); }],
    ['anchorMissing', () => { const fm = film(); return apply(fm.doc, { assets: [sound('sfx.thud', 75)], track: { create: true, name: 'FX' }, placements: [place('title:clp_gone', 'clp_gone', 0)] }); }],
  ];
  for (const [key, fn] of cases) {
    it(key, () => {
      const r = reason(fn);
      const row = SOUND_DESIGN_REFUSALS[key];
      expect(r, key).not.toBeNull();
      expect(r!.code).toBe(row.code);
      expect(r!.reason).toBe(row.reason);
    });
  }
  it('every row but notBuilt is provoked above', () => {
    expect(cases.map(([k]) => k).sort()).toEqual(Object.keys(SOUND_DESIGN_REFUSALS).filter((k) => k !== 'notBuilt').sort());
  });
  it('a second run cannot be started beside the first (runId absent while one exists) or for a track without a run', () => {
    const { fm, doc, out } = ok();
    expect(reason(() => apply(doc, { assets: [sound('sfx.thud', 70)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'x_'))?.reason).toBe('sound_run_not_ours');
    expect(reason(() => apply(fm.doc, { assets: [sound('sfx.thud', 70)], track: { trackId: out.trackId }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'x_'))?.reason).toBe('sound_track_not_ours');
  });
  it('add_clip\'s own refusals pass through with the placement index: a start off the frame grid, a locked track', () => {
    const fm = film();
    const off = reason(() => apply(fm.doc, { assets: [sound('sfx.thud', 76)], track: { create: true, name: 'FX' }, placements: [place(`title:${fm.t1}`, fm.t1, 0), { ...place(`title:${fm.t2}`, fm.t2, 300), start: T.rt(1, 1000) }] }));
    expect(off?.code).toBe('invalid_args');
    const { doc, out } = ok();
    const locked = applyTransaction(doc, [{ op: 'update_track', args: { trackId: out.trackId, locked: true } }], { idSeed: 'l_', actor: 'user:local' }).doc;
    let err: OpError | null = null;
    try { apply(locked, { runId: out.runId, assets: [sound('sfx.thud', 70)], track: { trackId: out.trackId }, placements: [place(`title:${fm.t2}`, fm.t2, 300)] }, 'x_'); } catch (e) { err = e as OpError; }
    expect(err?.code).toBe('track_locked');
    expect(err?.details.step).toBe(0);
  });
  it('without allowInternal the op is refused (internal)', () => {
    const fm = film();
    expect(reason(() => applyTransaction(fm.doc, [{ op: 'apply_sound_suggestions', args: { assets: [sound('sfx.thud', 77)], track: { create: true, name: 'FX' }, duck: null, placements: [place(`title:${fm.t1}`, fm.t1, 0)], steps: [] } }], { idSeed: 'x_', actor: 'agent:x' }))?.code).toBe('forbidden_op');
  });
});
