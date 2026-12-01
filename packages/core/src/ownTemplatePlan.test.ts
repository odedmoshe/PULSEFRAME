/**
 * The planner's own branch (wave 8 owntemplate, builder W1; verifier C3, C4, C11, C12) and Grid.timeAt. Synthetic, labelled test
 * data: nothing here is a measurement, nobody has listened to the music or looked at a film made from these plans. Plans are applied
 * through the one internal op apply_template and the result is validated.
 */
import { describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';

vi.mock('./ownTemplatePlan.ts', async (importOriginal) => {
  const m = await importOriginal<typeof import('./ownTemplatePlan.ts')>();
  return { ...m, placeOwnSlots: vi.fn(m.placeOwnSlots) };
});
import { placeOwnSlots } from './ownTemplatePlan.ts';
import {
  applyTransaction, BUILTIN_TEMPLATES, captureOwnTemplate, createProject, listGrid, ownSlotEffectSteps, ownTemplateOpCount, planTemplate, steadyGrid, summarizeTemplate, TEMPLATES, validateProject,
  type Asset, type MediaClip, type OwnTemplateDef, type ProjectDocument, type TemplateDef, type TemplatePlan, type TextClip,
} from './index.ts';

type Rate = { num: number; den: number };
const R30 = { num: 30, den: 1 };
const hash = (n: number) => `sha256:${n.toString(16).padStart(64, '0')}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' };
const origin = { method: 'test grid (synthetic)', params: {}, createdAt: '2026-11-26T00:00:00.000Z', createdBy: 'test', edited: false };
let seq = 1;
const image = (id: string): Asset => ({ id, kind: 'image', name: `${id}.png`, contentHash: hash(seq++), byteSize: 100, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 1920, height: 1080, codec: 'png', hasAlpha: false }, provenance: prov });
const sound = (id: string, seconds: number): Asset => ({ id, kind: 'audio', name: `${id}.wav`, contentHash: hash(seq++), byteSize: 100, container: 'wav', mimeType: 'audio/wav', duration: T.rt(seconds, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: prov });
const IMAGES = ['img_a', 'img_b', 'img_c', 'img_d', 'img_e'];
/** 80 BPM from 0.5 s, a bar every four beats from beat 0. */
const BEATS80 = (count = 76) => Array.from({ length: count }, (_, k) => T.rt(500 + 750 * k, 1000));

function project(rate: Rate, beats: T.RationalTime[] | null, bpm: number | null = 80, id = 'prj_p'): ProjectDocument {
  const doc = createProject({ id, name: 'p', width: 1920, height: 1080, frameRate: rate });
  for (const k of IMAGES) doc.assets[k] = image(k);
  if (beats) {
    doc.assets.mus = sound('mus', 60);
    doc.analyses.mus = { assetId: 'mus', beats: { origin, bpm, confidence: 0.9, beats, downbeats: beats.filter((_, i) => i % 4 === 0), meter: 4 } } as never;
  }
  return doc;
}
let n = 0;
const run = (doc: ProjectDocument, op: string, args: Record<string, unknown>) => {
  const r = applyTransaction(doc, [{ op, args }], { idSeed: `p${n++}_`, actor: 'test' });
  return { doc: r.doc, out: (r.results[0] as { output?: Record<string, unknown> }).output ?? {} };
};
/** A film of stills cut at `cuts` (frames), with the music from 0 when the project has it. */
function film(rate: Rate, cuts: number[], beats: T.RationalTime[] | null, bpm: number | null = 80): ProjectDocument {
  let doc = project(rate, beats, bpm, 'prj_film');
  for (let i = 0; i + 1 < cuts.length; i++) doc = run(doc, 'add_clip', { assetId: IMAGES[i % 5], trackId: 'trk_video', start: T.frameTime(cuts[i]!, rate), duration: T.frameTime(cuts[i + 1]! - cuts[i]!, rate) }).doc;
  if (beats) doc = run(doc, 'add_clip', { assetId: 'mus', trackId: 'trk_audio', start: T.ZERO }).doc;
  return doc;
}
const capture = (doc: ProjectDocument, keepWords = false) => captureOwnTemplate(doc, { name: 'mine', genre: 'montage', lang: 'he', keepWords }).def;
const apply = (doc: ProjectDocument, plan: TemplatePlan) => applyTransaction(doc, [{ op: 'apply_template', args: { templateId: plan.templateId, templateVersion: plan.version, params: plan.params, steps: plan.steps, assets: [], ops: plan.ops, slots: plan.slots } }], { idSeed: 'own', actor: 'test', allowInternal: true });
const pictures = (doc: ProjectDocument) => doc.sequences[doc.mainSequenceId]!.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips) as MediaClip[];
/** Cuts at the fixture's beats: first cut at beat 2 (2.0 s), then 2, 3½, 4, 6⅔ and 8 beats later at 80 BPM, each on its nearest frame. */
const CUTS = [60, 105, 139, 150, 210, 240];
const fr = (f: number) => T.frameTime(f, R30);

describe('Grid.timeAt is exact (C12)', () => {
  it('listGrid: a fraction of the way between the two measured beats around it; null before beat 0 and past the last beat', () => {
    const beats = [T.rt(1, 2), T.rt(1, 1), T.rt(17, 10), T.rt(12, 5)]; // 0.5, 1.0, 1.7, 2.4: uneven
    const g = listGrid(beats, null, 4);
    expect(g.timeAt(0n, 1n)).toEqual(beats[0]);
    expect(T.eq(g.timeAt(3n, 2n)!, T.rt(27, 20))).toBe(true); // halfway between 1.0 and 1.7
    expect(T.eq(g.timeAt(5n, 3n)!, T.add(T.rt(1, 1), T.rt(7, 15)))).toBe(true); // two thirds of 0.7 after 1.0
    expect(g.timeAt(3n, 1n)).toEqual(beats[3]); // exactly the last beat
    expect(g.timeAt(7n, 2n)).toBeNull(); // past the last beat
    expect(g.timeAt(-1n, 2n)).toBeNull();
  });
  it('listGrid on 48000-timescale beats placed at a 30000/1001 frame time takes the exact path (BigInt where it must)', () => {
    const at = T.frameTime(1234567, { num: 30000, den: 1001 });
    const beats = [0, 29_917, 59_999, 90_011].map((s) => T.add(at, T.rt(s, 48000)));
    const g = listGrid(beats, null, 4);
    // position 2 + 37/192: beats[2] + (37/192)·(beats[3] − beats[2]) = at + (59999 + 37·30012/192)/48000
    const want = T.add(at, T.rt(59_999n * 192n + 37n * 30_012n, 48000 * 192));
    expect(T.eq(g.timeAt(2n * 192n + 37n, 192n)!, want)).toBe(true);
  });
  it('steadyGrid: at + (n/d)·60/bpm with the 6-decimal bpm, for any n', () => {
    const at = T.frameTime(1001, { num: 30000, den: 1001 });
    const g = steadyGrid(at, 97.123456);
    // one beat = 60/97.123456 s = 60 000 000/97 123 456 s
    const want = (num: bigint, den: bigint) => T.add(at, T.rt(num * 60_000_000n, Number(den * 97_123_456n)));
    for (const [a, b] of [[0n, 1n], [1n, 1n], [673n, 192n], [-5n, 3n], [1_000_001n, 96n]] as const) expect(T.eq(g.timeAt(a, b)!, want(a, b)), `${a}/${b}`).toBe(true);
  });
});

describe('the own branch places the film\'s cuts (C3, C4, C12)', () => {
  it('same music, another project: the first picture starts EXACTLY at `at` and every cut is on the original film\'s frame; the music enters at its first bar start + time(lead) (K2)', () => {
    const def = capture(film(R30, CUTS, BEATS80()));
    const doc = project(R30, BEATS80(), 80, 'prj_new');
    const at = fr(45);
    const plan = planTemplate(doc, def, { media: IMAGES, musicAssetId: 'mus', at, lang: 'he' });
    expect(plan.predicted.boundaries).toEqual(CUTS.map((c) => c - 60 + 45));
    const music = plan.ops.find((o) => o.op === 'add_clip' && (o.args as { assetId: string }).assetId === 'mus')!.args as { start: T.RationalTime; sourceIn: T.RationalTime };
    expect(music.start).toEqual(at);
    expect(T.eq(music.sourceIn, T.rt(2, 1))).toBe(true); // first bar start 0.5 s + lead 2 beats of 0.75 s
    const r = apply(doc, plan);
    expect(validateProject(r.doc)).toEqual([]);
    const starts = pictures(r.doc).map((c) => c.start).sort(T.cmp);
    expect(T.eq(starts[0]!, at)).toBe(true);
    starts.forEach((s, i) => expect(T.eq(s, fr(CUTS[i]! - 60 + 45))).toBe(true));
    expect(plan.basis.join('\n')).toMatch(/a definition, not a measurement/);
  });
  it('tempo half and double scale position − lead, not the lead (C12)', () => {
    const def = capture(film(R30, CUTS, BEATS80()));
    const rel = [0, 384, 672, 768, 1280, 1536];
    for (const [tempo, k] of [['half', 2], ['double', 0.5]] as const) {
      const plan = planTemplate(project(R30, BEATS80(), 80, 'prj_t'), def, { media: IMAGES, musicAssetId: 'mus', at: T.ZERO, tempo });
      // a beat is 22.5 frames; the music enters at 0.5 + 2·0.75 s, so position p after the lead is at p·k/192·0.75 s after `at`
      const want = rel.map((p) => T.nearestFrameIndex(T.rt(Math.round(p * k * 750), 192 * 1000), R30));
      // cuts closer than the flash gap are merged by the shared code (double tempo): compare the cuts that stay
      for (const b of plan.predicted.boundaries) expect(want, `${tempo} ${b}`).toContain(b);
      expect(plan.predicted.boundaries[0]).toBe(0);
      expect(plan.predicted.boundaries[plan.predicted.boundaries.length - 1]).toBe(want[want.length - 1]);
    }
  });
  it('without music: a steady grid at the original tempo, the film\'s seconds reproduced; the basis line says so (C11)', () => {
    const def = capture(film(R30, CUTS, BEATS80()));
    const plan = planTemplate(project(R30, null, null, 'prj_nm'), def, { media: IMAGES, musicAssetId: null, at: fr(30) });
    expect(plan.predicted.boundaries).toEqual(CUTS.map((c) => c - 30));
    expect(plan.basis.join('\n')).toMatch(/no music: a steady grid at the tempo of the film it was saved from, 80 beats a minute/);
  });
  it('without music, a 200 BPM film keeps its seconds and says it counts as 100 when folded; with no measured bpm the median interval folded by octaves is used', () => {
    const fast = Array.from({ length: 200 }, (_, k) => T.rt(300 * k, 1000)); // 200 BPM from 0
    const cuts = [0, 36, 54, 90]; // beats 0, 4, 6, 10 at 9 frames a beat
    const withBpm = capture(film(R30, cuts, fast, 200));
    expect(withBpm.tempo.fallbackBpm).toBe(100);
    const p1 = planTemplate(project(R30, null, null, 'prj_a'), withBpm, { media: IMAGES, musicAssetId: null });
    expect(p1.predicted.boundaries).toEqual(cuts);
    expect(p1.basis.join('\n')).toMatch(/200 beats a minute \(counted as 100 beats a minute when folded by octaves into 60–180; the cuts keep their seconds\)/);
    const noBpm = capture(film(R30, cuts, fast, null));
    expect(noBpm.own?.origin.bpm).toBeNull();
    expect(noBpm.tempo.fallbackBpm).toBe(100);
    const p2 = planTemplate(project(R30, null, null, 'prj_b'), noBpm, { media: IMAGES, musicAssetId: null });
    expect(p2.basis.join('\n')).toMatch(/median measured beat interval, folded by octaves into 60–180/);
    expect(p2.predicted.boundaries).toEqual(cuts.map((c) => c * 2)); // beats of 0.6 s: the folded tempo is what it plays at
  });
  it('built-in music: cuts at nearestFrame(at + (ticks − lead)/192 · 60/bpm); the track is entered at the phase within one beat (K3, C3)', () => {
    // first cut at beat 2½ (lead 480 = 2 beats + 96 ticks), then 2, 4 and 6 beats later
    const frames = [2.5, 4.5, 6.5, 8.5].map((b) => Math.round((0.5 + 0.75 * b) * 30)); // 71.25, 116.25, 161.25, 206.25 -> nearest frames
    const def = capture(film(R30, frames, BEATS80()));
    expect(def.own?.lead).toBe(480);
    const plan = planTemplate(project(R30, null, null, 'prj_bi'), def, { media: IMAGES, musicAssetId: null, builtinMusic: { styleId: 'music.cinematic', seed: 3 }, at: fr(15) });
    let p = 480;
    const ticks = [480, ...def.slots.map((s) => (p += (s.span as { ticks: number }).ticks))];
    const want = ticks.map((t) => T.nearestFrameIndex(T.add(fr(15), T.rt((t - 480) * 60, 192 * 72)), R30));
    expect(plan.predicted.boundaries).toEqual(want);
    const music = plan.ops.find((o) => o.op === 'add_clip' && typeof (o.args as { assetId: unknown }).assetId === 'object')!.args as { sourceIn?: T.RationalTime; start: T.RationalTime };
    expect(music.start).toEqual(fr(15));
    expect(T.eq(music.sourceIn!, T.rt(96 * 60, 192 * 72))).toBe(true); // half a beat of 72 BPM
    expect(plan.basis.join('\n')).toMatch(/phase within one beat/);
  });
  it('frames axis: cuts reproduce exactly at 30 fps; in a 25 fps project each cut is nearestFrame(frames/30) (K6)', () => {
    const cuts = [0, 37, 52, 100, 131];
    const def = capture(film(R30, cuts, null));
    expect(def.own?.axis).toBe('frames');
    const p30 = planTemplate(project(R30, null, null, 'prj_30'), def, { media: IMAGES, musicAssetId: null });
    expect(p30.predicted.boundaries).toEqual(cuts);
    const r25 = { num: 25, den: 1 };
    const p25 = planTemplate(project(r25, null, null, 'prj_25'), def, { media: IMAGES, musicAssetId: null });
    expect(p25.predicted.boundaries).toEqual(cuts.map((f) => T.nearestFrameIndex(T.rt(f, 30), r25)));
  });
  it('an item whose slot was dropped (shorter music) gives items_dropped; the slots after the music\'s last beat give slots_dropped', () => {
    let doc = film(R30, CUTS, BEATS80());
    doc = run(doc, 'add_text', { trackId: 'trk_text', text: 'late', start: fr(215), duration: fr(20) }).doc;
    const def = capture(doc);
    expect(def.texts[0]!.on?.slot).toBe('shot5');
    const short = project(R30, BEATS80(10), 80, 'prj_short'); // ten beats: the last ones lie before shot 5 ends
    const plan = planTemplate(short, def, { media: IMAGES, musicAssetId: 'mus' });
    expect(plan.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['slots_dropped', 'items_dropped']));
    expect(plan.warnings.find((w) => w.code === 'items_dropped')!.details).toEqual({ keys: ['title1'] });
    expect(plan.ops.some((o) => o.op === 'add_text')).toBe(false);
  });
});

describe('the own steps (C7, C8)', () => {
  function styledFilm() {
    let doc = film(R30, CUTS, BEATS80());
    const shots = doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips.map((c) => c.id);
    doc = run(doc, 'add_effect', { clipId: shots[0], type: 'color.grade', params: { exposure: 0.5 } }).doc;
    doc = run(doc, 'set_transition', { clipId: shots[1], type: 'dip-black', frames: 6 }).doc;
    doc = run(doc, 'set_transition_options', { clipId: shots[1], sync: 'beat' }).doc;
    const t = run(doc, 'add_text', { trackId: 'trk_text', text: 'Hello there', start: fr(75), duration: fr(50), presetId: 'neon-pink', style: { color: '#123456', tracking: 0.1 }, animation: { by: 'word', in: 'pop', out: null, loop: null, inFrames: 12, outFrames: 15 } });
    doc = t.doc;
    const a = run(doc, 'add_adjustment', { span: { start: fr(105), duration: fr(60) }, effects: [{ type: 'color.grayscale', params: { amount: 0.5 } }] });
    return { doc: a.doc, titleId: t.out.clipId as string, shots };
  }
  it('add_effect after the clip, set_transition_options after set_transition, update_text {style} after apply_text_preset; applied, the title has the film\'s style', () => {
    const { doc, titleId } = styledFilm();
    const def = capture(doc, true);
    const plan = planTemplate(project(R30, BEATS80(), 80, 'prj_s'), def, { media: IMAGES, musicAssetId: 'mus' });
    const ops = plan.ops.map((o) => o.op);
    expect(ops[ops.indexOf('add_effect') - 1]).toBe('add_clip');
    expect(ops[ops.indexOf('set_transition_options') - 1]).toBe('set_transition');
    expect(plan.ops[ops.indexOf('set_transition_options')]!.args).toMatchObject({ sync: 'beat' });
    expect(ops[ops.indexOf('update_text') - 1]).toBe('apply_text_preset');
    const r = apply(project(R30, BEATS80(), 80, 'prj_s'), plan);
    expect(validateProject(r.doc)).toEqual([]);
    const made = r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text') as TextClip;
    const original = doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === titleId) as TextClip;
    expect(made.style).toEqual(original.style);
    expect(made.text).toBe('Hello there');
    // the shared planner writes 1 for the length of an exit that is off (out: null); every other field is the film's own
    expect(made.animation).toEqual({ ...original.animation, outFrames: 1 });
    expect(T.eq(made.start, original.start)).toBe(false); // another anchor: placed on the new grid
    // the title keeps its own from/to: 75..125 in the film = 15..65 frames after the first cut
    expect(T.eq(made.start, fr(15))).toBe(true);
    expect(T.eq(made.duration, fr(50))).toBe(true);
    // the preset's shadow is not on the title: title effects are not carried
    expect(made.effects ?? []).toEqual(original.effects?.filter((e) => e.type !== 'stylize.shadow') ?? []);
  });
  it('a velocity that the planned pictures cannot take is left out with a basis line, never sent to fail at apply', () => {
    const { doc, shots } = styledFilm();
    (doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips.find((c) => c.id === shots[1]) as MediaClip).transition!.velocity = 2;
    const plan = planTemplate(project(R30, BEATS80(), 80, 'prj_v'), capture(doc), { media: IMAGES, musicAssetId: 'mus' });
    expect(plan.ops.find((o) => o.op === 'set_transition_options')!.args).not.toHaveProperty('velocity');
    expect(plan.basis.join('\n')).toMatch(/without its velocity ×2/);
    expect(validateProject(apply(project(R30, BEATS80(), 80, 'prj_v'), plan).doc)).toEqual([]);
  });
  it('ownTemplateOpCount is at least the plan\'s ops and at most three more (a picture track, the music steps)', () => {
    const def = capture(styledFilm().doc) as OwnTemplateDef;
    const count = ownTemplateOpCount(def);
    // the count takes one add_effect per shot effect: what the planner's builder makes
    for (const s of def.slots) expect(ownSlotEffectSteps(s, 'x')).toHaveLength(s.effects?.length ?? 0);
    for (const music of ['mus', null] as const) {
      const plan = planTemplate(project(R30, BEATS80(), 80, 'prj_c'), def, { media: IMAGES, musicAssetId: music });
      expect(count).toBeGreaterThanOrEqual(plan.ops.length);
      expect(count - plan.ops.length).toBeLessThanOrEqual(3);
    }
  });
  it('summarizeTemplate counts slot effects in needs.gpu (C4) and sets `own`; built-in summaries have no `own`', () => {
    const def = capture(styledFilm().doc);
    const s = summarizeTemplate(def, { elementsAvailable: true }) as ReturnType<typeof summarizeTemplate> & { own?: unknown };
    expect(s.needs.gpu).toBe(true); // color.grade on shot 1
    expect(s.own).toEqual({ madeFrom: 'own-film', axis: 'beats', bpm: 80, schematic: expect.objectContaining({ unit: 'ticks', lead: 384 }), keptWords: false });
    expect(s.seconds).toBe(6); // 8 beats of 0.75 s
    for (const t of TEMPLATES) expect(summarizeTemplate(t, { elementsAvailable: true })).not.toHaveProperty('own');
  });
});

describe('the branch split (C4)', () => {
  it('a ticks definition plans without reaching scaleSpan (which refuses a ticks span); a built-in never calls placeOwnSlots', () => {
    const spy = vi.mocked(placeOwnSlots);
    spy.mockClear();
    for (const t of BUILTIN_TEMPLATES) {
      try { planTemplate(project(R30, BEATS80(), 80, 'prj_b'), t, { media: IMAGES, musicAssetId: 'mus' }); } catch { /* a built-in may refuse this media; it still never reaches the own branch */ }
    }
    expect(spy).not.toHaveBeenCalled();
    const def: TemplateDef = capture(film(R30, CUTS, BEATS80()));
    expect(def.slots.every((s) => 'ticks' in s.span)).toBe(true);
    expect(() => planTemplate(project(R30, BEATS80(), 80, 'prj_o'), def, { media: IMAGES, musicAssetId: 'mus' })).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('clip kinds and fields newer than the builders\' branch (integration)', () => {
  const madeVideo = (id: string): Asset => ({
    id, kind: 'video', name: `${id}.webm`, contentHash: hash(seq++), byteSize: 1000, container: 'webm', mimeType: 'video/webm', duration: T.rt(4, 1),
    video: { width: 1920, height: 1080, frameRate: R30, codec: 'vp9', rotation: 0, frameCount: 120, hasAlpha: true },
    provenance: { origin: 'generated', importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test', made: { v: 1, pageSha256: `sha256:${'c'.repeat(64)}`, pageBytes: 900, templateId: 'rising-title', templateVersion: 1, fields: [{ key: 'title', kind: 'text', label: { he: 'כותרת', en: 'Title' }, default: 'שלום' }], values: { title: 'טיול לגליל 2026' }, frames: 120, width: 1920, height: 1080, browser: '153.0', sandbox: 'chromium-dropped-uid', checks: { determinism: { frames: [0, 60, 119] }, flash: { black: { general: 0, red: 0 }, white: { general: 0, red: 0 } }, alpha: true } } } as never,
  });
  const sourced = (id: string): Asset => { const base = image(id); return {
    ...base, provenance: { origin: 'upload', importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test', source: {
      provider: 'commons', itemId: 'File:Lighthouse.jpg', kind: 'image', title: 'Lighthouse at dusk', author: 'A. Photographer', fetchedAt: '2026-11-26T00:00:00Z', sha256: base.contentHash.slice('sha256:'.length), byteSize: base.byteSize,
      licence: { id: 'CC-BY-4.0', name: 'CC BY 4.0', from: 'item' }, credit: { text: 'Lighthouse at dusk by A. Photographer, CC BY 4.0', placement: 'description', due: true },
      flags: { nonCommercial: false, noDerivatives: false, shareAlike: false, licenceUnconfirmed: false, notShareable: false, people: false, aiGenerated: false, siteTerms: false },
    } } as never,
  }; };

  it('a living picture (depth and depth.living) is kept as a picture slot; the depth and the effect are listed once as depth, never copied', () => {
    const doc = film(R30, CUTS, BEATS80());
    const shot = doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips[0] as MediaClip;
    shot.depth = { v: 1, base: { kind: 'flat' } } as never;
    shot.effects = [{ id: 'fx_live', type: 'depth.living', enabled: true, params: {} }];
    const { def, report } = captureOwnTemplate(doc, { name: 'mine', genre: 'montage', lang: 'he', keepWords: false });
    expect(def.slots[0]).toMatchObject({ accept: 'image' });
    expect(def.slots[0]!.effects).toBeUndefined();
    expect(JSON.stringify(def)).not.toMatch(/depth|living|horizon/);
    expect(report.notKept.filter((r) => r.code === 'depth')).toEqual([{ code: 'depth', count: 1, atFrames: [60] }]);
  });

  it('ink and trip-map drawings are not kept (drawn) with their times, whatever their kind; the slots are unchanged', () => {
    const doc = film(R30, CUTS, BEATS80());
    const text = doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.kind === 'text')!;
    const tf = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    text.clips.push({ id: 'ink_1', type: 'drawn', start: fr(90), duration: fr(30), transform: tf, drawn: { kind: 'ink' } } as never, { id: 'map_1', type: 'drawn', start: fr(150), duration: fr(30), transform: tf, drawn: { kind: 'map' } } as never);
    const before = captureOwnTemplate(film(R30, CUTS, BEATS80()), { name: 'mine', genre: 'montage', lang: 'he', keepWords: false }).def;
    const { def, report } = captureOwnTemplate(doc, { name: 'mine', genre: 'montage', lang: 'he', keepWords: false });
    expect(report.notKept.find((r) => r.code === 'drawn')).toEqual({ code: 'drawn', count: 2, atFrames: [90, 150] });
    expect(report.clips.filter((c) => !c.kept && c.code === 'drawn').map((c) => c.clipId).sort()).toEqual(['ink_1', 'map_1']);
    expect(def.slots).toEqual(before.slots);
    expect(def.texts).toEqual([]);
  });

  it('a made clip (provenance.made) with transparency becomes a video slot; as new material in a slot it is placed like any video and keeps its own alpha (the template adds none and removes none)', () => {
    let doc = project(R30, BEATS80(), 80, 'prj_made');
    doc.assets.made_a = madeVideo('made_a');
    doc = run(doc, 'add_clip', { assetId: 'made_a', trackId: 'trk_video', start: fr(60), duration: fr(45), withLinkedAudio: false }).doc;
    for (let i = 1; i + 1 < CUTS.length; i++) doc = run(doc, 'add_clip', { assetId: IMAGES[i], trackId: 'trk_video', start: fr(CUTS[i]!), duration: fr(CUTS[i + 1]! - CUTS[i]!) }).doc;
    doc = run(doc, 'add_clip', { assetId: 'mus', trackId: 'trk_audio', start: T.ZERO }).doc;
    const { def } = captureOwnTemplate(doc, { name: 'mine', genre: 'montage', lang: 'he', keepWords: false });
    expect(def.slots[0]).toMatchObject({ accept: 'video' });
    expect(JSON.stringify(def)).not.toMatch(/made_a|pageSha256|webm|rising-title|טיול/);
    // applied with another transparent made clip as the first picture
    const target = project(R30, BEATS80(), 80, 'prj_made_t');
    target.assets.made_b = madeVideo('made_b');
    const plan = planTemplate(target, def, { media: ['made_b', ...IMAGES.slice(1)], musicAssetId: 'mus' });
    expect(plan.blocking).toEqual([]);
    const r = apply(target, plan);
    expect(validateProject(r.doc)).toEqual([]);
    const first = pictures(r.doc).sort((x, y) => T.cmp(x.start, y.start))[0]!;
    expect(first.assetId).toBe('made_b');
    expect(r.doc.assets.made_b!.video!.hasAlpha).toBe(true);
    expect(first.blend ?? 'normal').toBe('normal');
  });

  it('a source file (provenance.source) is never copied into a template; the credit duty follows the material the template is applied with', () => {
    const doc = film(R30, CUTS, BEATS80());
    doc.assets.src_a = sourced('src_a');
    doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips[0] = { ...(doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips[0] as MediaClip), assetId: 'src_a' };
    const { def } = captureOwnTemplate(doc, { name: 'mine', genre: 'montage', lang: 'he', keepWords: true });
    expect(JSON.stringify(def)).not.toMatch(/Lighthouse|Photographer|commons|CC-BY|src_a|credit/);
    // applied with plain pictures: the new film holds no source record, so no credit is due from the template
    const plain = apply(project(R30, BEATS80(), 80, 'prj_plain'), planTemplate(project(R30, BEATS80(), 80, 'prj_plain'), def, { media: IMAGES, musicAssetId: 'mus' })).doc;
    expect(Object.values(plain.assets).some((a) => a.provenance.source)).toBe(false);
    // applied with a sourced picture: the duty is that picture's own (its record is on its asset, in the new film)
    const t = project(R30, BEATS80(), 80, 'prj_src');
    t.assets.src_b = sourced('src_b');
    const withSource = apply(t, planTemplate(t, def, { media: ['src_b', ...IMAGES.slice(1)], musicAssetId: 'mus' })).doc;
    expect(pictures(withSource).some((c) => c.assetId === 'src_b')).toBe(true);
    expect(withSource.assets.src_b!.provenance.source!.credit!.due).toBe(true);
  });
});
