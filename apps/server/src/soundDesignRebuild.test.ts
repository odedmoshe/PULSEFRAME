/**
 * «הצעות סאונד» × rebuilds (verify C10, D10's rebuild half): after a family-film or story rebuild the sounds that sound suggestions
 * placed are NOT counted as the rebuild's own edits. The server's own regeneration code runs here (familyFilm.ts filmRegeneration,
 * storyRegeneration.ts storyRegeneration), applied through the real apply_template exactly as the server commits it; the sounds are
 * placed through the real apply_sound_suggestions op from the real planner's plan. Media and the ten sounds' asset records are LABELLED
 * synthetic test data (core familyFilm.testDouble.ts; fake content hashes): nothing is rendered and nothing is listened to.
 *
 * What "not its own edits" means, checked on both rebuilds:
 *  - no sound clip and not the effects track is among the rebuild's replaceable clips, its kept-by-hand clips, its keep list or the
 *    new run's createdIds / slots / fingerprints; the rebuild's kept_by_hand warning does not count them;
 *  - every sound clip is still in the document exactly as placed (start, gain, track), and the sounddesign run is unchanged;
 *  - the sound plan afterwards lists the sounds whose anchor the rebuild replaced as `cue-gone`, and offers nothing within minGap of a
 *    sound that is still there.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, canonical, filmRunParams, findClip, planFamilyFilm, planStory, SOUND_DESIGN_LIMITS, SOUND_DESIGN_SFX_IDS, soundDesignRunOf, soundLevel,
  storyRunParams, storyRunRecordParams, STORY_TEMPLATE_ID, STORY_VERSION, validateProject,
  type ProjectDocument, type RecipeRun, type SoundDesignSfxId, type StoryPlanContext,
} from '@pulseframe/core';
import { applyFilm, project, R30, song, still, video } from '../../../packages/core/src/familyFilm.testDouble.ts';
import { filmContext, filmRegeneration } from './familyFilm.ts';
import { storyRegeneration, storyRegenRecordParams } from './storyRegeneration.ts';

const HEARD = Object.fromEntries(SOUND_DESIGN_SFX_IDS.map((id) => [id, 'ok'])) as Record<SoundDesignSfxId, 'ok'>;
const PEAKS = Object.fromEntries(SOUND_DESIGN_SFX_IDS.map((id) => [id, -6])) as Record<SoundDesignSfxId, number>;
/** LABELLED synthetic asset record of one of the ten (as makeSfx makes it, with a fake content hash). */
const sfxAsset = (sfxId: SoundDesignSfxId, i: number) => ({
  kind: 'audio' as const, name: `${sfxId}.wav`, contentHash: `sha256:${(0xabc000 + i).toString(16).padStart(64, '0')}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav',
  duration: T.rt(3, 2), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' },
  provenance: { origin: 'generated' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id: sfxId, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } },
});

/** Accept every suggestion of the real plan through the real op; returns the document and the placed sound clips. */
function acceptAll(doc: ProjectDocument) {
  const plan = planSoundSuggestions(doc);
  expect(plan.suggestions.length, 'the fixture must give the planner something to suggest').toBeGreaterThan(0);
  const used = [...new Set(plan.suggestions.map((s) => s.sfxId))];
  const out = applyTransaction(doc, [{ op: 'apply_sound_suggestions', args: {
    sequenceId: plan.sequenceId, assets: used.map((id, i) => ({ sfxId: id, asset: sfxAsset(id, i), peakDbfs: -6 })), track: { create: true, name: 'אפקטים קוליים' }, duck: null,
    placements: plan.suggestions.map((s) => ({ key: s.key, kind: s.kind, anchorClipId: s.anchorClipId, cueAt: s.cueAt, sfxId: s.sfxId, start: s.start, gain: soundLevel(s.sfxId, -6).gain })),
    steps: ['test'],
  } }], { idSeed: 'sd_', actor: 'user:local', allowInternal: true });
  expect(validateProject(out.doc)).toEqual([]);
  const o = out.results[0]!.output as { trackId: string; clipIds: Record<string, string> };
  return { doc: out.doc, trackId: o.trackId, clipIds: Object.values(o.clipIds), anchors: plan.suggestions.map((s) => ({ key: s.key, anchor: s.anchorClipId, clipId: o.clipIds[s.key]! })) };
}
const planSoundSuggestions = (doc: ProjectDocument) => planSoundSuggestionsCore(doc, { heard: HEARD, peaks: PEAKS, unheardAllowed: false, ownerView: true });
import { planSoundSuggestions as planSoundSuggestionsCore } from '@pulseframe/core';

/** Sound clips as placed (id → start, duration, gain, track), for "still exactly as placed". */
function soundFacts(doc: ProjectDocument, ids: readonly string[]) {
  return Object.fromEntries(ids.map((id) => { const f = findClip(doc, id); return [id, f ? canonical({ track: f.track.id, start: f.clip.start, duration: f.clip.duration, gain: f.clip.type === 'media' ? f.clip.gain : null }) : null]; }));
}

/** The assertions both rebuilds owe (see the header). */
function notItsOwn(before: ProjectDocument, after: ProjectDocument, runId: string, g: { removable: string[]; protectedIds: string[]; keepIds: string[] }, sd: ReturnType<typeof acceptAll>, warnings: { code: string; details?: Record<string, unknown> }[]) {
  const ours = new Set([...sd.clipIds, sd.trackId]);
  expect(g.removable.filter((id) => ours.has(id)), 'replaceable').toEqual([]);
  expect(g.protectedIds.filter((id) => ours.has(id)), 'kept by hand').toEqual([]);
  expect(g.keepIds.filter((id) => ours.has(id)), 'keep list').toEqual([]);
  const run: RecipeRun = after.recipeRuns[runId]!;
  expect(run.createdIds.filter((id) => ours.has(id)), 'new run createdIds').toEqual([]);
  expect((run.slots ?? []).filter((s) => ours.has(s.clipId)), 'new run slots').toEqual([]);
  expect(Object.keys(run.fingerprints).filter((id) => ours.has(id)), 'new run fingerprints').toEqual([]);
  const kept = warnings.find((w) => w.code === 'kept_by_hand');
  expect(((kept?.details?.clipIds as string[] | undefined) ?? []).filter((id) => ours.has(id)), 'kept_by_hand warning').toEqual([]);
  // the sounds stay exactly as placed, and the sounddesign run is unchanged
  expect(soundFacts(after, sd.clipIds)).toEqual(soundFacts(before, sd.clipIds));
  expect(canonical(soundDesignRunOf(after))).toBe(canonical(soundDesignRunOf(before)));
  // the sound plan after the rebuild: anchors the rebuild replaced are cue-gone; nothing new within minGap of a sound still there
  const p = planSoundSuggestions(after);
  const gone = sd.anchors.filter((a) => !findClip(after, a.anchor));
  expect(gone.length, 'the rebuild replaced at least one anchor').toBeGreaterThan(0);
  for (const a of gone) expect(p.kept, a.key).toContainEqual({ clipId: a.clipId, key: a.key, why: 'cue-gone' });
  const starts = sd.clipIds.map((id) => findClip(after, id)!.clip.start);
  const near = p.suggestions.filter((s) => starts.some((x) => T.lt(T.lt(x, s.start) ? T.sub(s.start, x) : T.sub(x, s.start), SOUND_DESIGN_LIMITS.minGap)));
  expect(near.map((s) => s.key), 'no new sound within minGap of an old one').toEqual([]);
  return p;
}

describe('a family-film rebuild does not count the sounds of sound suggestions as its own edits (C10, D10)', () => {
  it('server filmRegeneration + the real apply_template', () => {
    let doc = project(R30);
    for (const id of ['v0', 'v1', 'v2']) doc.assets[id] = video(id, 10);
    const params = { assetIds: ['v0', 'v1', 'v2'], targetSeconds: 30, openingText: 'יום כיף' };
    const film = applyFilm(doc, planFamilyFilm(doc, params, filmContext(doc, params)));
    doc = film.doc;
    const runId = film.results[0]!.output!.runId as string;
    const sd = acceptAll(doc);
    const before = sd.doc;
    const run = before.recipeRuns[runId]!;
    const p2 = { ...filmRunParams(run.params), targetSeconds: 60 };
    const g = filmRegeneration(before, run, p2);
    const plan = planFamilyFilm(g.without, p2, g.ctx);
    const after = applyFilm(before, plan, { runId, removeClipIds: g.removable, keepIds: g.keepIds, keepSlots: g.keepSlots }, 'regen_', g.removedPicks).doc;
    expect(validateProject(after)).toEqual([]);
    notItsOwn(before, after, runId, g, sd, plan.warnings);
    // and nothing of the film was kept because of the sounds: no clip of the film is protected at all
    expect(g.protectedIds).toEqual([]);
  });
});

describe('a story rebuild does not count the sounds of sound suggestions as its own edits (C10, D10)', () => {
  it('server storyRegeneration + the real apply_template', () => {
    const doc0 = project(R30);
    doc0.assets.nar = song('nar', 24);
    doc0.assets.mus = song('mus', 60);
    const PICS = ['s0', 's1', 's2', 's3', 's4', 's5'];
    for (const id of PICS) doc0.assets[id] = still(id);
    const base: StoryPlanContext = { voice: null, voiceState: 'pending', capture: {}, title: { text: 'הסיפור שלנו', resolved: 'הסיפור שלנו', live: false } };
    const params = { narrationAssetId: 'nar', assetIds: PICS, cutsMs: [4000, 8000, 12_000, 16_000, 20_000], musicAssetId: 'mus' };
    const plan = planStory(doc0, params, base);
    const applyArgs = (pl: typeof plan, extra: Record<string, unknown>) => ({ op: 'apply_template', args: { templateId: STORY_TEMPLATE_ID, templateVersion: STORY_VERSION, params: storyRunRecordParams(pl, []), steps: pl.steps, ops: pl.ops, slots: pl.slots, recordRanges: true, ...extra } });
    const built = applyTransaction(doc0, [applyArgs(plan, {})], { idSeed: 'st_', actor: 'test', allowInternal: true }).doc;
    const runId = Object.keys(built.recipeRuns)[0]!;
    const sd = acceptAll(built);
    const before = sd.doc;
    const run = before.recipeRuns[runId]!;
    const p2 = { ...storyRunParams(run.params), cutsMs: [3000, 7000, 11_000, 15_000, 19_000] };
    const g = storyRegeneration(before, run, p2);
    const plan2 = planStory(g.without, p2, { ...base, ...g.ctx });
    expect(plan2.blocking).toEqual([]);
    const after = applyTransaction(before, [applyArgs(plan2, { runId, removeClipIds: g.removable, keepIds: g.keepIds, keepSlots: g.keepSlots, params: storyRegenRecordParams(plan2, g) })], { idSeed: 'rg_', actor: 'test', allowInternal: true }).doc;
    expect(validateProject(after)).toEqual([]);
    notItsOwn(before, after, runId, g, sd, plan2.warnings);
    expect(g.protectedIds).toEqual([]);
  });
});
